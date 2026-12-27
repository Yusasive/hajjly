import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CancellationTaskInput,
  CheckpointKind,
  CheckpointToggle,
  CreateBroadcast,
  CreateRoom,
  NeedsData,
  OperatorBroadcastView,
  OperatorCancelledView,
  OperatorCohortNeedRow,
  OperatorHomeView,
  OperatorReadinessView,
  OperatorReviewsView,
  OperatorRoomsView,
  OperatorTravellerRow,
  OperatorTripDayView,
  OperatorWaitingItem,
  RoomKind,
  Stage,
  TripInfo,
} from '@hajjly/shared';
import { formatMoney, SUPPORT_NEEDS, type ChecklistItem } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { FieldCipher } from '../../platform/crypto/field-cipher';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService } from '../booking';
import { CohortsService, scopeOf } from '../catalogue';
import type { AuthUser } from '../identity';
import { checklistOf, tally } from './checklist';
import { canSeeBooking } from './documents.service';

const DAY_MS = 86_400_000;
const SETTLEMENT_DAYS = 2;

const fullName = (u: { firstName: string | null; lastName: string | null; email?: string | null }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || 'Traveller';

function parseNeeds(cipher: FieldCipher, raw: string | null | undefined): NeedsData | null {
  if (!raw) return null;
  try {
    return JSON.parse(cipher.decrypt(raw)) as NeedsData;
  } catch {
    return null;
  }
}

const NEED_LABELS = new Map<string, string>(SUPPORT_NEEDS.map(([k, label]) => [k, label]));

function summarizeNeeds(n: NeedsData | null): string[] {
  if (!n) return [];
  const tags = (n.support ?? []).map((k) => NEED_LABELS.get(k) ?? k);
  if (n.about?.trim()) tags.push(n.about.trim());
  return tags;
}

function roomRequestText(n: NeedsData | null): string | null {
  if (!n) return null;
  const parts: string[] = [];
  if (n.shareWith?.trim()) parts.push(`Asked to share with ${n.shareWith.trim()}`);
  if (n.lowerFloor) parts.push('Lower floor');
  if (n.ownRoom) parts.push('Own room');
  return parts.length ? parts.join(' · ') : null;
}

/** Paid travellers on a trip people apply for. Before that Hajjly reads the application, and open trips need no confirming. */
const needsConfirming = (b: { status: string; operatorDecision: string | null; cohort: { access: string } }): boolean => b.status === 'PAID' && !b.operatorDecision && b.cohort.access === 'APPLICATION';

@Injectable()
export class OperatorPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cohorts: CohortsService,
    private readonly bookings: BookingsService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private operatorIdOf(user: AuthUser): string {
    if (!user.operatorId) throw ApiError.notFound('Operator workspace not found.');
    return user.operatorId;
  }

  // ------------------------------------------------------------ Home (Artboard 1 & 8)

  async home(user: AuthUser, now = new Date()): Promise<OperatorHomeView> {
    const operatorId = this.operatorIdOf(user);
    const [op, me, departures, packageCount, bookings, threads] = await Promise.all([
      this.prisma.operator.findUnique({ where: { id: operatorId } }),
      this.prisma.user.findUnique({ where: { id: user.id }, select: { mfaSecret: true } }),
      this.cohorts.listAdmin(scopeOf(user)),
      this.prisma.package.count({ where: { operatorId } }),
      this.prisma.booking.findMany({
        where: { cohort: { package: { operatorId } } },
        include: {
          user: true,
          cohort: true,
          needs: true,
          room: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.supportThread.findMany({
        where: { operatorId, status: 'PENDING_TRAVELLER' },
        select: { id: true, subject: true },
        take: 50,
      }),
    ]);

    if (!op) throw ApiError.notFound('Operator not found.');

    const fullyPaidByCohort = new Map<string, number>();
    let payoutOnItsWayMinor = 0n;
    let payoutOnItsWaySeats = 0;
    const settlementCutoff = new Date(now.getTime() - SETTLEMENT_DAYS * DAY_MS);

    let readyForVisa = 0;
    let needsConfirm = 0;
    let needsRoom: typeof bookings = [];
    let unplannedNeeds = 0;
    let confirmCohortId: string | null = null;
    let visaCohortId: string | null = null;
    let supportCohortId: string | null = null;

    for (const b of bookings) {
      if (b.status === 'PAID' && b.fullyPaidAt) {
        fullyPaidByCohort.set(b.cohortId, (fullyPaidByCohort.get(b.cohortId) ?? 0) + 1);
        if (b.fullyPaidAt >= settlementCutoff) {
          payoutOnItsWayMinor += b.packagePriceMinor;
          payoutOnItsWaySeats += 1;
        }
      }
      if (b.status === 'PAID' && b.currentStage === 'SENT_TO_OPERATOR') {
        readyForVisa += 1;
        visaCohortId ??= b.cohortId;
      }
      if (needsConfirming(b)) {
        needsConfirm += 1;
        confirmCohortId ??= b.cohortId;
      }
      if (b.status === 'PAID' && !b.roomId) {
        needsRoom.push(b);
      }
      if (b.status === 'PAID' && b.needs && !b.needs.arranged) {
        unplannedNeeds += 1;
        supportCohortId ??= b.cohortId;
      }
    }

    const waiting: OperatorWaitingItem[] = [];
    if (threads.length > 0) {
      waiting.push({
        id: 'messages',
        kind: 'MESSAGES',
        urgent: true,
        title: `${threads.length} ${threads.length === 1 ? 'question' : 'questions'} from Hajjly`,
        detail: threads[0]?.subject ? `Including "${threads[0].subject}".` : 'Waiting for your reply.',
        actionLabel: 'Answer them',
        href: '/operator/messages',
      });
    }
    if (readyForVisa > 0) {
      waiting.push({
        id: 'visas',
        kind: 'VISAS',
        urgent: true,
        title: `${readyForVisa} ${readyForVisa === 1 ? 'traveller is' : 'travellers are'} ready for their visa`,
        detail: 'We’ve approved every paper. You can apply now.',
        actionLabel: 'See them',
        href: visaCohortId ? `/operator/departures/${visaCohortId}/travellers?filter=ready` : '/operator/travellers?filter=ready',
      });
    }
    if (needsConfirm > 0) {
      waiting.push({
        id: 'confirmations',
        kind: 'CONFIRMATIONS',
        urgent: false,
        title: `${needsConfirm} new ${needsConfirm === 1 ? 'traveller' : 'travellers'} to confirm`,
        detail: 'They’ve paid. Tell us if you can take them.',
        actionLabel: 'Confirm',
        href: confirmCohortId ? `/operator/departures/${confirmCohortId}/travellers` : '/operator/travellers',
      });
    }
    if (unplannedNeeds > 0) {
      waiting.push({
        id: 'support',
        kind: 'SUPPORT_NEEDS',
        urgent: false,
        title: `${unplannedNeeds} support ${unplannedNeeds === 1 ? 'need' : 'needs'} to plan`,
        detail: 'Review traveller mobility, medical or dietary requests.',
        actionLabel: 'Plan them',
        href: supportCohortId ? `/operator/departures/${supportCohortId}/support` : '/operator/departures',
      });
    }
    if (needsRoom.length > 0) {
      const sampleNames = needsRoom
        .slice(0, 2)
        .map((b) => fullName(b.user))
        .join(' and ');
      waiting.push({
        id: 'rooms',
        kind: 'ROOMS',
        urgent: false,
        title: `${needsRoom.length} ${needsRoom.length === 1 ? 'traveller needs' : 'travellers need'} a room`,
        detail: `${sampleNames}${needsRoom.length > 2 ? ` and ${needsRoom.length - 2} more` : ''}.`,
        actionLabel: 'Finish rooms',
        href: `/operator/departures/${needsRoom[0]!.cohortId}/rooms`,
      });
    }

    const licenceChecked = !!op.licenceNumber && (!op.licenceExpiresAt || op.licenceExpiresAt > now);
    const bankConnected = !!op.paystackSubaccount;
    const mfaEnabled = !!me?.mfaSecret;
    const onboardingComplete = licenceChecked && bankConnected && mfaEnabled && !!op.agreementAcceptedAt;

    const year = now.getUTCFullYear();
    const seatsTakenThisYear = departures
      .filter((c) => Number(c.departureDate.slice(0, 4)) === year && c.status !== 'CANCELLED')
      .reduce((acc, c) => acc + c.seatsTaken, 0);

    return {
      operator: {
        id: op.id,
        name: op.name,
        status: op.status,
        onboardingComplete,
        licenceChecked,
        licenceExpiresAt: op.licenceExpiresAt?.toISOString().slice(0, 10) ?? null,
        bankConnected,
        bankName: op.bankName,
        bankAccountLast4: op.bankAccountLast4,
        mfaEnabled,
        agreementAcceptedAt: op.agreementAcceptedAt?.toISOString() ?? null,
      },
      seatsTakenThisYear,
      waiting,
      payoutOnItsWay: {
        amountMinor: payoutOnItsWayMinor.toString(),
        currency: 'NGN',
        seatsCount: payoutOnItsWaySeats,
      },
      departures: departures.map((d) => ({
        ...d,
        fullyPaidCount: fullyPaidByCohort.get(d.id) ?? 0,
      })),
      packageCount,
    };
  }

  // ------------------------------------------------------------ Travellers (Artboard 4)

  async travellers(user: AuthUser, cohortId?: string): Promise<OperatorTravellerRow[]> {
    const operatorId = this.operatorIdOf(user);
    if (cohortId) await this.cohorts.getAdmin(scopeOf(user), cohortId);

    const rows = await this.prisma.booking.findMany({
      where: {
        cohort: { package: { operatorId }, ...(cohortId ? { id: cohortId } : {}) },
        status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID', 'CANCELLED'] },
      },
      include: {
        user: true,
        cohort: { include: { package: true } },
        instalments: true,
        payments: { where: { status: 'SUCCESS' } },
        documents: true,
        room: true,
        needs: true,
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 300,
    });

    return rows.map((b) => {
      const checklist = b.cohort.package.documentChecklist as unknown as ChecklistItem[];
      const t = tally(checklistOf(checklist, b.documents));
      const paidMinor = b.carriedMinor + b.payments.reduce((acc, p) => acc + p.amountMinor, 0n);
      const paymentsTotal = Math.max(1, b.instalments.length);
      const paymentsPaid = b.instalments.length > 0 ? b.instalments.filter((i) => !!i.paidAt).length : b.fullyPaidAt ? 1 : 0;
      const needs = parseNeeds(this.cipher, b.needs?.data);

      return {
        bookingId: b.id,
        reference: b.reference,
        cohortId: b.cohortId,
        cohortTitle: b.cohort.title,
        status: b.status,
        traveller: {
          id: b.userId,
          name: fullName(b.user),
          email: b.user.email,
          phone: b.user.phone ?? b.user.whatsapp,
          profession: b.user.profession,
          city: b.user.city,
        },
        paymentsPaid,
        paymentsTotal,
        fullyPaid: !!b.fullyPaidAt,
        paidMinor: paidMinor.toString(),
        packagePriceMinor: b.packagePriceMinor.toString(),
        currency: b.currency,
        documentsApproved: t.approvedRequired,
        documentsRequired: t.required,
        stage: (b.currentStage as Stage | null) ?? null,
        operatorDecision: (b.operatorDecision as 'CONFIRMED' | 'REJECTED' | null) ?? null,
        needsConfirming: needsConfirming(b),
        cancelledAt: b.cancelledAt?.toISOString() ?? null,
        roomId: b.roomId,
        roomName: b.room?.name ?? null,
        supportTags: summarizeNeeds(needs),
      };
    });
  }

  // ------------------------------------------------------------ Readiness (Artboard 16)

  async readiness(user: AuthUser, cohortId: string, now = new Date()): Promise<OperatorReadinessView> {
    const cohort = await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const [rawCohort, bookings] = await Promise.all([
      this.prisma.cohort.findUniqueOrThrow({ where: { id: cohortId }, select: { tripInfo: true } }),
      this.prisma.booking.findMany({
        where: { cohortId, status: { in: ['HELD', 'PAID'] } },
        include: { documents: true, needs: true, cohort: { include: { package: true } } },
      }),
    ]);

    const paidBookings = bookings.filter((b) => b.status === 'PAID');
    const heldUnpaid = bookings.filter((b) => b.status === 'HELD').length;
    const fullyPaid = paidBookings.filter((b) => !!b.fullyPaidAt).length;
    const stillPaying = paidBookings.length - fullyPaid;

    const papersDone = paidBookings.filter((b) => {
      const c = b.cohort.package.documentChecklist as unknown as ChecklistItem[];
      return tally(checklistOf(c, b.documents)).allApproved;
    }).length;
    const visasReady = paidBookings.filter((b) => b.currentStage === 'SENT_TO_OPERATOR').length;
    const visasProcessing = paidBookings.filter((b) => b.currentStage === 'VISA_PROCESSING').length;
    const visasApproved = paidBookings.filter((b) => b.currentStage === 'VISA_APPROVED' || b.currentStage === 'READY_TO_TRAVEL').length;
    const roomsAssigned = paidBookings.filter((b) => !!b.roomId).length;
    const needsAll = paidBookings.filter((b) => !!b.needs);
    const needsArranged = needsAll.filter((b) => b.needs?.arranged).length;

    const tripInfo = rawCohort.tripInfo as TripInfo | null;
    const guidesCount = tripInfo?.guides?.length ?? 0;
    const guidesTarget = Math.max(2, guidesCount);

    const depMs = new Date(`${cohort.departureDate}T00:00:00Z`).getTime();
    const daysToGo = Math.max(0, Math.ceil((depMs - now.getTime()) / DAY_MS));
    const totalPaidGroup = Math.max(1, paidBookings.length);

    return {
      cohortId,
      cohortTitle: cohort.title,
      departureDate: cohort.departureDate,
      paymentDeadline: cohort.paymentDeadline,
      daysToGo,
      capacity: cohort.capacity,
      minimumSize: cohort.minimumSize,
      seatsTaken: cohort.seatsTaken,
      fullyPaid,
      stillPaying,
      heldUnpaid,
      dimensions: [
        {
          key: 'SEATS',
          label: 'Seats',
          done: cohort.seatsTaken,
          total: cohort.capacity,
          note: `${cohort.seatsTaken} of ${cohort.capacity} seats are taken.`,
          actionLabel: 'See travellers',
          href: `/operator/departures/${cohortId}/travellers`,
        },
        {
          key: 'PAYMENTS',
          label: 'Payments',
          done: fullyPaid,
          total: totalPaidGroup,
          note: `${fullyPaid} paid in full and ${stillPaying} still paying in instalments.`,
          actionLabel: 'See payouts',
          href: '/operator/payouts',
        },
        {
          key: 'PAPERS',
          label: 'Papers',
          done: papersDone,
          total: totalPaidGroup,
          note: `${papersDone} of ${paidBookings.length} paid travellers have all papers approved.`,
          actionLabel: 'See travellers',
          href: `/operator/departures/${cohortId}/travellers`,
        },
        {
          key: 'VISAS',
          label: 'Visas',
          done: visasApproved,
          total: totalPaidGroup,
          note: `${visasReady} ready to apply now, and ${visasProcessing} being processed.`,
          actionLabel: 'Start the visas',
          href: `/operator/departures/${cohortId}/travellers?filter=ready`,
        },
        {
          key: 'ROOMS',
          label: 'Rooms',
          done: roomsAssigned,
          total: totalPaidGroup,
          note: `${paidBookings.length - roomsAssigned} travellers still need a room.`,
          actionLabel: 'Finish rooms',
          href: `/operator/departures/${cohortId}/rooms`,
        },
        {
          key: 'SUPPORT',
          label: 'Support',
          done: needsArranged,
          total: Math.max(needsAll.length, 1),
          note: needsAll.length === 0 ? 'No special support needs requested yet.' : `${needsAll.length - needsArranged} of ${needsAll.length} support needs still to plan.`,
          actionLabel: 'Plan support',
          href: `/operator/departures/${cohortId}/support`,
        },
        {
          key: 'GUIDES',
          label: 'Guides',
          done: guidesCount,
          total: guidesTarget,
          note: guidesCount >= 2 ? 'Your guides are listed for this departure.' : 'Ask Hajjly to confirm your trip guides in trip info.',
          actionLabel: 'See rooms & guides',
          href: `/operator/departures/${cohortId}/rooms`,
        },
      ],
    };
  }

  // ------------------------------------------------------------ Rooms & Guides (Artboard 17)

  async rooms(user: AuthUser, cohortId: string): Promise<OperatorRoomsView> {
    const cohort = await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const [rawCohort, rooms, bookings] = await Promise.all([
      this.prisma.cohort.findUniqueOrThrow({ where: { id: cohortId }, select: { tripInfo: true } }),
      this.prisma.cohortRoom.findMany({
        where: { cohortId },
        include: { occupants: { where: { status: 'PAID' }, include: { user: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.booking.findMany({
        where: { cohortId, status: 'PAID' },
        include: { user: true, needs: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const requests: { bookingId: string; travellerName: string; text: string }[] = [];
    const unassigned = bookings
      .filter((b) => !b.roomId)
      .map((b) => {
        const parsed = parseNeeds(this.cipher, b.needs?.data);
        const roomNote = roomRequestText(parsed);
        return {
          bookingId: b.id,
          name: fullName(b.user),
          reference: b.reference,
          roomNote,
        };
      });

    for (const b of bookings) {
      const parsed = parseNeeds(this.cipher, b.needs?.data);
      const text = roomRequestText(parsed);
      if (text) requests.push({ bookingId: b.id, travellerName: fullName(b.user), text });
    }

    const tripInfo = rawCohort.tripInfo as TripInfo | null;
    const guides = (tripInfo?.guides ?? []).map((g) => ({
      name: g.name,
      role: g.role,
      phone: g.phone,
    }));

    return {
      cohortId,
      cohortTitle: cohort.title,
      unassigned,
      rooms: rooms.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind as RoomKind,
        floor: r.floor,
        capacity: r.capacity,
        occupants: r.occupants.map((o) => ({
          bookingId: o.id,
          name: fullName(o.user),
          reference: o.reference,
        })),
      })),
      guides,
      requests,
    };
  }

  async createRoom(user: AuthUser, cohortId: string, input: CreateRoom): Promise<OperatorRoomsView> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    await this.prisma.$transaction(async (tx) => {
      const room = await tx.cohortRoom.create({
        data: { cohortId, name: input.name, kind: input.kind, floor: input.floor || null, capacity: input.capacity },
      });
      await this.audit.record(tx, { action: 'COHORT_ROOM_CREATED', entityType: 'Cohort', entityId: cohortId, after: { roomId: room.id, name: room.name, kind: room.kind, capacity: room.capacity } });
    });
    return this.rooms(user, cohortId);
  }

  async assignRoom(user: AuthUser, cohortId: string, bookingId: string, roomId: string | null): Promise<OperatorRoomsView> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    await this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findFirst({ where: { id: bookingId, cohortId, status: 'PAID' } });
      if (!booking) throw ApiError.notFound('Traveller booking not found in this departure.');
      let roomName: string | null = null;
      if (roomId) {
        // Lock the room row to prevent concurrent assignments from overbooking capacity.
        const lockedRoom = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "CohortRoom" WHERE id = ${roomId}::uuid AND "cohortId" = ${cohortId}::uuid FOR UPDATE`;
        if (!lockedRoom[0]) throw ApiError.notFound('Room not found.');
        const room = await tx.cohortRoom.findFirst({ where: { id: roomId, cohortId }, include: { occupants: { where: { status: 'PAID' }, select: { id: true } } } });
        if (!room) throw ApiError.notFound('Room not found.');
        const alreadyIn = room.occupants.some((o) => o.id === bookingId);
        if (!alreadyIn && room.occupants.length >= room.capacity) {
          throw new ApiError('CONFLICT', `${room.name} is already full.`, HttpStatus.CONFLICT);
        }
        roomName = room.name;
      }
      await tx.booking.update({ where: { id: bookingId }, data: { roomId } });
      if (roomName) {
        await tx.travellerNeeds.updateMany({ where: { bookingId }, data: { room: roomName } });
      }
      await this.audit.record(tx, { action: 'ROOM_ASSIGNED', entityType: 'Booking', entityId: bookingId, after: { roomId, roomName } });
    });
    return this.rooms(user, cohortId);
  }

  // ------------------------------------------------------------ Support Needs (Artboard 18)

  async cohortNeeds(user: AuthUser, cohortId: string): Promise<OperatorCohortNeedRow[]> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const rows = await this.prisma.travellerNeeds.findMany({
      where: { booking: { cohortId, status: 'PAID' } },
      include: { booking: { include: { user: true } } },
      orderBy: [{ arranged: 'asc' }, { updatedAt: 'desc' }],
    });

    if (rows.length > 0) {
      await this.prisma.$transaction((tx) =>
        this.audit.record(tx, { action: 'NEEDS_VIEWED', entityType: 'Cohort', entityId: cohortId, after: { count: rows.length, viewerRole: user.role } }),
      );
    }

    return rows.map((r) => {
      const parsed = parseNeeds(this.cipher, r.data);
      const tags = summarizeNeeds(parsed);
      return {
        bookingId: r.bookingId,
        travellerName: fullName(r.booking.user),
        reference: r.booking.reference,
        summary: tags[0] ?? 'Support request',
        detail: tags.slice(1).join(' · ') || parsed?.about?.trim() || null,
        room: r.room,
        arranged: r.arranged,
        replyText: r.reply ? this.cipher.decrypt(r.reply) : null,
        repliedAt: r.repliedAt?.toISOString() ?? null,
        savedAt: r.updatedAt.toISOString(),
      };
    });
  }

  // ------------------------------------------------------------ Broadcasts (Artboard 3)

  async broadcasts(user: AuthUser, cohortId: string): Promise<OperatorBroadcastView[]> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const rows = await this.prisma.cohortBroadcast.findMany({ where: { cohortId }, orderBy: { createdAt: 'desc' }, take: 30 });
    const senderIds = [...new Set(rows.map((r) => r.senderId))];
    const users = senderIds.length ? await this.prisma.user.findMany({ where: { id: { in: senderIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, fullName(u)]));

    return rows.map((r) => ({
      id: r.id,
      subject: r.subject,
      body: r.body,
      translatePerLanguage: r.translatePerLanguage,
      voiceFileKey: r.voiceFileKey,
      recipientCount: r.recipientCount,
      senderName: byId.get(r.senderId) ?? 'Operator',
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async sendBroadcast(user: AuthUser, cohortId: string, input: CreateBroadcast): Promise<OperatorBroadcastView> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const recipientCount = await this.prisma.booking.count({ where: { cohortId, status: 'PAID' } });
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.cohortBroadcast.create({
        data: {
          cohortId,
          senderId: user.id,
          subject: input.subject,
          body: input.body,
          translatePerLanguage: input.translatePerLanguage ?? true,
          voiceFileKey: input.voiceFileKey ?? null,
          recipientCount,
        },
      });
      await this.audit.record(tx, {
        action: 'COHORT_BROADCAST_SENT',
        entityType: 'Cohort',
        entityId: cohortId,
        after: { broadcastId: created.id, subject: created.subject, recipientCount },
      });
      await this.outbox.write(tx, {
        eventType: 'cohort.broadcast_sent',
        aggregateType: 'Cohort',
        aggregateId: cohortId,
        payload: { cohortId, broadcastId: created.id, subject: created.subject, recipientCount },
      });
      return created;
    });

    const sender = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true, email: true } });
    return {
      id: row.id,
      subject: row.subject,
      body: row.body,
      translatePerLanguage: row.translatePerLanguage,
      voiceFileKey: row.voiceFileKey,
      recipientCount: row.recipientCount,
      senderName: sender ? fullName(sender) : 'Operator',
      createdAt: row.createdAt.toISOString(),
    };
  }

  // ------------------------------------------------------------ Trip Day (Artboard 19)

  async tripDay(user: AuthUser, cohortId: string): Promise<OperatorTripDayView> {
    const cohort = await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const [rawCohort, bookings, checkpoints] = await Promise.all([
      this.prisma.cohort.findUniqueOrThrow({ where: { id: cohortId }, select: { tripInfo: true } }),
      this.prisma.booking.findMany({
        where: { cohortId, status: 'PAID' },
        include: { user: true, needs: true },
        orderBy: [{ user: { firstName: 'asc' } }],
      }),
      this.prisma.tripCheckpoint.findMany({ where: { cohortId } }),
    ]);

    const byBooking = new Map<string, CheckpointKind[]>();
    for (const c of checkpoints) {
      byBooking.set(c.bookingId, [...(byBooking.get(c.bookingId) ?? []), c.checkpoint as CheckpointKind]);
    }

    const tripInfo = rawCohort.tripInfo as TripInfo | null;
    const planItems = tripInfo?.days?.[0]?.plan ?? [];
    const schedule =
      planItems.length > 0
        ? planItems.map((item) => ({
            time: item.time,
            label: item.title,
            detail: item.text || undefined,
          }))
        : [
            { time: '16:00', label: 'Meet at departure terminal' },
            { time: '17:30', label: 'Group check-in & boarding passes' },
            { time: '21:00', label: 'Flight departure' },
            { time: 'Arrival', label: 'Coach transfer to hotel' },
          ];

    const emergencyNumbers: { label: string; phone: string }[] = [];
    if (tripInfo?.hajjlyPhone) emergencyNumbers.push({ label: 'Hajjly, day or night', phone: tripInfo.hajjlyPhone });
    if (tripInfo?.missionPhone) emergencyNumbers.push({ label: 'Nigerian mission', phone: tripInfo.missionPhone });
    if (tripInfo?.insurancePhone) emergencyNumbers.push({ label: 'Travel insurance', phone: tripInfo.insurancePhone });
    if (tripInfo?.emergencyPhone) emergencyNumbers.push({ label: 'Emergency services', phone: tripInfo.emergencyPhone });
    if (emergencyNumbers.length === 0) {
      emergencyNumbers.push(
        { label: 'Hajjly 24/7 duty desk', phone: '+234 800 425 5590' },
        { label: 'Saudi emergency (ambulance / police)', phone: '997' },
      );
    }

    return {
      cohortId,
      cohortTitle: cohort.title,
      departureDate: cohort.departureDate,
      travellers: bookings.map((b) => {
        const parsed = parseNeeds(this.cipher, b.needs?.data);
        const tags = summarizeNeeds(parsed);
        return {
          bookingId: b.id,
          name: fullName(b.user),
          supportTag: tags[0] ?? null,
          checkpoints: byBooking.get(b.id) ?? [],
        };
      }),
      schedule,
      emergencyNumbers,
    };
  }

  async toggleCheckpoint(user: AuthUser, cohortId: string, input: CheckpointToggle): Promise<OperatorTripDayView> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const exists = await this.prisma.booking.count({ where: { id: input.bookingId, cohortId, status: 'PAID' } });
    if (!exists) throw ApiError.notFound('Traveller not found in this departure.');

    if (input.present) {
      await this.prisma.tripCheckpoint.upsert({
        where: { cohortId_checkpoint_bookingId: { cohortId, checkpoint: input.checkpoint, bookingId: input.bookingId } },
        create: { cohortId, checkpoint: input.checkpoint, bookingId: input.bookingId, checkedById: user.id },
        update: { checkedInAt: new Date(), checkedById: user.id },
      });
    } else {
      await this.prisma.tripCheckpoint.deleteMany({
        where: { cohortId, checkpoint: input.checkpoint, bookingId: input.bookingId },
      });
    }
    return this.tripDay(user, cohortId);
  }

  // ------------------------------------------------------------ Cancelled Trip (Artboard 24)

  async cancelled(user: AuthUser, cohortId: string): Promise<OperatorCancelledView> {
    const cohort = await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const [rawCohort, bookings] = await Promise.all([
      this.prisma.cohort.findUniqueOrThrow({ where: { id: cohortId }, select: { updatedAt: true, cancellationChecklist: true } }),
      this.prisma.booking.findMany({
        where: { cohortId, paidAt: { not: null } },
        select: { fullyPaidAt: true, packagePriceMinor: true, visaCostMinor: true },
      }),
    ]);

    const fullyPaid = bookings.filter((b) => !!b.fullyPaidAt);
    const paidToOperator = fullyPaid.reduce((acc, b) => acc + b.packagePriceMinor, 0n);
    const visaCosts = bookings.reduce((acc, b) => acc + b.visaCostMinor, 0n);
    const toSendBack = paidToOperator > visaCosts ? paidToOperator - visaCosts : 0n;
    const checklist = (rawCohort.cancellationChecklist ?? {}) as Record<string, string | null>;
    const returnBy = new Date(rawCohort.updatedAt.getTime() + 10 * DAY_MS).toISOString().slice(0, 10);

    return {
      cohortId,
      cohortTitle: cohort.title,
      cancelledAt: rawCohort.updatedAt.toISOString(),
      minimumSize: cohort.minimumSize,
      fullyPaidCount: fullyPaid.length,
      paidToOperatorMinor: paidToOperator.toString(),
      visaCostsMinor: visaCosts.toString(),
      toSendBackMinor: toSendBack.toString(),
      currency: cohort.price.packagePrice.currency,
      returnByDate: returnBy,
      checklist: {
        flightsCancelledAt: checklist.flightsCancelledAt ?? null,
        visaReceiptsSentAt: checklist.visaReceiptsSentAt ?? null,
        fundsReturnedAt: checklist.fundsReturnedAt ?? null,
      },
    };
  }

  async setCancellationTask(user: AuthUser, cohortId: string, input: CancellationTaskInput): Promise<OperatorCancelledView> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const keyMap = {
      flightsCancelled: 'flightsCancelledAt',
      visaReceiptsSent: 'visaReceiptsSentAt',
      fundsReturned: 'fundsReturnedAt',
    } as const;
    const field = keyMap[input.task];

    await this.prisma.$transaction(async (tx) => {
      const row = await tx.cohort.findUniqueOrThrow({ where: { id: cohortId }, select: { cancellationChecklist: true } });
      const current = (row.cancellationChecklist ?? {}) as Record<string, string | null>;
      const next = { ...current, [field]: input.done ? new Date().toISOString() : null };
      await tx.cohort.update({ where: { id: cohortId }, data: { cancellationChecklist: next as Prisma.InputJsonValue } });
      await this.audit.record(tx, {
        action: 'COHORT_CANCELLATION_TASK_UPDATED',
        entityType: 'Cohort',
        entityId: cohortId,
        after: { task: input.task, done: input.done },
      });
    });

    return this.cancelled(user, cohortId);
  }

  // ------------------------------------------------------------ Post-trip Reviews (Artboard 20)

  async reviews(user: AuthUser, cohortId: string): Promise<OperatorReviewsView> {
    const cohort = await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const [rawCohort, totalTravellers, rows] = await Promise.all([
      this.prisma.cohort.findUniqueOrThrow({ where: { id: cohortId }, select: { improvementNote: true } }),
      this.prisma.booking.count({ where: { cohortId, status: 'PAID' } }),
      this.prisma.tripFeedback.findMany({ where: { booking: { cohortId } }, orderBy: { createdAt: 'desc' } }),
    ]);

    const buildScore = (key: 'guide' | 'transport' | 'hotels', label: string) => {
      const vals = rows.map((r) => r[key]);
      const avg = vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : 0;
      const dist: [number, number, number, number] = [
        vals.filter((v) => v === 5).length,
        vals.filter((v) => v === 4).length,
        vals.filter((v) => v === 3).length,
        vals.filter((v) => v <= 2).length,
      ];
      return { key, label, average: avg, distribution: dist };
    };

    const topicOf = (text: string): 'GUIDES' | 'HOTELS' | 'TRAVEL' | 'GENERAL' => {
      const t = text.toLowerCase();
      if (t.includes('guide') || t.includes('ustadh') || t.includes('scholar')) return 'GUIDES';
      if (t.includes('hotel') || t.includes('room') || t.includes('haram') || t.includes('walk')) return 'HOTELS';
      if (t.includes('flight') || t.includes('coach') || t.includes('bus') || t.includes('airport')) return 'TRAVEL';
      return 'GENERAL';
    };

    return {
      cohortId,
      cohortTitle: cohort.title,
      respondedCount: rows.length,
      totalTravellers,
      scores: [
        buildScore('guide', 'Your guides'),
        buildScore('transport', 'Flights and coaches'),
        buildScore('hotels', 'The hotels'),
      ],
      improvementNote: rawCohort.improvementNote,
      quotes: rows
        .filter((r) => !!r.comment?.trim())
        .map((r) => ({
          id: r.id,
          topic: topicOf(r.comment!),
          text: r.comment!.trim(),
          createdAt: r.createdAt.toISOString(),
        })),
    };
  }

  async setImprovementNote(user: AuthUser, cohortId: string, note: string): Promise<OperatorReviewsView> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId);
    await this.prisma.$transaction(async (tx) => {
      await tx.cohort.update({ where: { id: cohortId }, data: { improvementNote: note || null } });
      await this.audit.record(tx, {
        action: 'COHORT_IMPROVEMENT_NOTE_SAVED',
        entityType: 'Cohort',
        entityId: cohortId,
        after: { length: note.length },
      });
    });
    return this.reviews(user, cohortId);
  }
}

export { formatMoney };
