import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Application, type Booking, type Cohort, type Operator, type Package } from '@prisma/client';
import {
  CONSENT_VERSIONS,
  nextActionFor,
  toMoney,
  type ApplicationStatus,
  type BookingStatus,
  type BookingView,
  type CohortBookingRow,
  type CommunityApplication,
  type RefundRule,
  type Stage,
} from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { CohortSeats } from '../catalogue';
import { ApplicationStateMachine } from './application.state-machine';
import { BookingStateMachine, holdExpiry } from './booking.state-machine';

type CohortWithPackage = Cohort & { package: Package & { operator: Operator } };
type FullBooking = Booking & { cohort: CohortWithPackage; application: Application | null; payments: { status: string; receiptFileKey: string | null }[] };

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** Price, fee, refund schedule and terms version as they are now (TRD 6.1 step 2). */
export function snapshotOf(pkg: Package) {
  return {
    packagePriceMinor: pkg.priceMinor,
    serviceFeeMinor: pkg.serviceFeeMinor,
    totalMinor: pkg.priceMinor + pkg.serviceFeeMinor,
    currency: pkg.currency,
    refundScheduleSnapshot: pkg.refundSchedule as Prisma.InputJsonValue,
    termsMarkdownSnapshot: pkg.termsMarkdown,
    termsVersion: pkg.version,
  };
}

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly seats: CohortSeats,
    private readonly states: BookingStateMachine,
    private readonly applications: ApplicationStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Traveller

  /** T-05: reserve a seat in an Open cohort, creating a time-limited hold. */
  async reserve(userId: string, cohortId: string): Promise<BookingView> {
    await this.assertReadyToBook(userId);
    const cohort = await this.prisma.cohort.findUnique({ where: { id: cohortId }, select: { access: true, status: true } });
    if (!cohort || cohort.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    if (cohort.access !== 'OPEN') throw new ApiError('CONFLICT', 'This cohort takes a short application instead of direct reservations.', HttpStatus.CONFLICT);

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const seat = await this.seats.claim(tx, cohortId);
        const pkg = await this.packageOf(tx, cohortId);
        const now = new Date();
        const booking = await tx.booking.create({
          data: {
            reference: await this.nextReference(tx, now),
            userId,
            cohortId,
            status: 'HELD',
            ...snapshotOf(pkg),
            holdExpiresAt: holdExpiry(now, seat.holdHours, seat.paymentDeadline),
          },
        });
        await this.audit.record(tx, { action: 'BOOKING_HELD', entityType: 'Booking', entityId: booking.id, after: { cohortId, holdExpiresAt: booking.holdExpiresAt, totalMinor: booking.totalMinor, termsVersion: booking.termsVersion } });
        await this.outbox.write(tx, {
          eventType: 'booking.held',
          aggregateType: 'Booking',
          aggregateId: booking.id,
          payload: { bookingId: booking.id, userId, cohortId, from: null, to: 'HELD', holdExpiresAt: booking.holdExpiresAt!.toISOString() },
        });
        return booking.id;
      });
      return this.getForUser(userId, id);
    } catch (err) {
      if (isUniqueViolation(err)) throw await this.alreadyBooked(userId, cohortId);
      throw err;
    }
  }

  /** T-06: apply to a community cohort. Creates the application and a PENDING_APPROVAL booking. */
  async apply(userId: string, cohortId: string, answers: CommunityApplication): Promise<BookingView> {
    await this.assertReadyToBook(userId);
    const cohort = await this.prisma.cohort.findUnique({ where: { id: cohortId } });
    if (!cohort || cohort.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    if (cohort.access !== 'APPLICATION') throw new ApiError('CONFLICT', 'This cohort takes direct reservations, no application needed.', HttpStatus.CONFLICT);
    const now = new Date();
    const deadline = cohort.applicationDeadline ?? cohort.paymentDeadline;
    if (!['OPEN', 'FULL'].includes(cohort.status) || deadline <= now) {
      throw new ApiError('COHORT_CLOSED', 'Applications for this cohort have closed.', HttpStatus.CONFLICT);
    }

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const application = await tx.application.create({ data: { cohortId, userId, answers: answers as Prisma.InputJsonValue } });
        const pkg = await this.packageOf(tx, cohortId);
        const booking = await tx.booking.create({
          data: { reference: await this.nextReference(tx, now), userId, cohortId, applicationId: application.id, status: 'PENDING_APPROVAL', ...snapshotOf(pkg) },
        });
        await this.audit.record(tx, { action: 'APPLICATION_SUBMITTED', entityType: 'Application', entityId: application.id, after: { cohortId, bookingId: booking.id } });
        await this.outbox.write(tx, { eventType: 'application.submitted', aggregateType: 'Application', aggregateId: application.id, payload: { applicationId: application.id, bookingId: booking.id, userId, cohortId } });
        return booking.id;
      });
      return this.getForUser(userId, id);
    } catch (err) {
      if (isUniqueViolation(err)) throw await this.alreadyBooked(userId, cohortId);
      throw err;
    }
  }

  async listForUser(userId: string): Promise<BookingView[]> {
    const rows = await this.prisma.booking.findMany({ where: { userId }, include: fullInclude, orderBy: { createdAt: 'desc' } });
    return rows.map(toView);
  }

  /** Another traveller's booking is reported as not found (no ID probing). */
  async getForUser(userId: string, bookingId: string): Promise<BookingView> {
    const row = await this.prisma.booking.findFirst({ where: { id: bookingId, userId }, include: fullInclude });
    if (!row) throw ApiError.notFound('Booking not found.');
    return toView(row);
  }

  /** Traveller cancels a held seat or withdraws an application. Paid bookings go through support (T-12 is P1). */
  async cancelForUser(userId: string, bookingId: string, reason?: string): Promise<BookingView> {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.userId !== userId) throw ApiError.notFound('Booking not found.');
      if (booking.status === 'PAID') {
        throw new ApiError('CONFLICT', 'Paid bookings are cancelled by Hajjly so the right refund applies. Please contact support.', HttpStatus.CONFLICT);
      }
      if (booking.status === 'PENDING_APPROVAL' && booking.applicationId) {
        await this.applications.transition(tx, booking.applicationId, 'WITHDRAWN');
      }
      await this.states.transition(tx, bookingId, 'CANCELLED', { reason: reason ? `TRAVELLER: ${reason}` : 'TRAVELLER_CANCELLED' });
    });
    return this.getForUser(userId, bookingId);
  }

  /** Records acceptance of the exact terms version on the booking (PRD 7.1 rule 5). */
  async acceptTerms(userId: string, bookingId: string, termsVersion: number): Promise<BookingView> {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.userId !== userId) throw ApiError.notFound('Booking not found.');
      if (booking.status !== 'HELD') throw new ApiError('CONFLICT', 'Terms are accepted while your seat is held.', HttpStatus.CONFLICT);
      if (termsVersion !== booking.termsVersion) {
        throw new ApiError('TERMS_NOT_ACCEPTED', 'These terms have changed. Please read the current version.', HttpStatus.CONFLICT, { termsVersion: booking.termsVersion });
      }
      await tx.booking.update({ where: { id: bookingId }, data: { termsAcceptedAt: new Date() } });
      await this.audit.record(tx, { action: 'TERMS_ACCEPTED', entityType: 'Booking', entityId: bookingId, after: { termsVersion } });
    });
    return this.getForUser(userId, bookingId);
  }

  // ------------------------------------------------------------ Payments (called by the Money context)

  /** What the Money context needs to start a payment for this traveller's booking. */
  async forPayment(userId: string, bookingId: string) {
    const b = await this.prisma.booking.findFirst({ where: { id: bookingId, userId }, include: { user: true, cohort: { include: { package: { include: { operator: true } } } } } });
    if (!b) throw ApiError.notFound('Booking not found.');
    return b;
  }

  /**
   * Marks the booking paid inside the Money context's transaction (TRD 6.3).
   * PAID: the booking is now paid. NO_SEAT: it had expired and no seat is left
   * (cancelled; the caller refunds). ALREADY_PAID / INACTIVE: nothing to pay for (the caller refunds).
   */
  async markPaid(tx: Tx, bookingId: string, paidAt: Date): Promise<'PAID' | 'NO_SEAT' | 'ALREADY_PAID' | 'INACTIVE'> {
    const booking = await this.states.lock(tx, bookingId);
    if (booking.status === 'PAID') return 'ALREADY_PAID';
    if (booking.status === 'HELD') {
      await this.states.transition(tx, bookingId, 'PAID', { paidAt });
      return 'PAID';
    }
    if (booking.status === 'EXPIRED') {
      try {
        await this.states.transition(tx, bookingId, 'PAID', { paidAt, reason: 'PAID_AFTER_EXPIRY' });
        return 'PAID';
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'COHORT_FULL' || err.code === 'COHORT_CLOSED')) {
          await this.states.transition(tx, bookingId, 'CANCELLED', { reason: 'PAID_AFTER_EXPIRY_NO_SEAT' });
          return 'NO_SEAT';
        }
        throw err;
      }
    }
    return 'INACTIVE';
  }

  /** Locks a booking inside the caller's transaction (Money context). */
  lockForPayment(tx: Tx, bookingId: string) {
    return this.states.lock(tx, bookingId);
  }

  // ------------------------------------------------------------ Fulfilment (called by the Fulfilment context)

  /** Booking with traveller, cohort, package and operator: what document and stage rules need. */
  fileContext(bookingId: string, tx: Tx | PrismaService = this.prisma) {
    return tx.booking.findUnique({ where: { id: bookingId }, include: fileInclude });
  }

  /** The booking created for an application (notifications about the decision). */
  fileContextByApplication(applicationId: string) {
    return this.prisma.booking.findFirst({ where: { applicationId }, include: fileInclude });
  }

  /** Paid bookings of a cohort (cohort-wide notices). */
  async paidTravellerIds(cohortId: string): Promise<{ bookingId: string; userId: string }[]> {
    const rows = await this.prisma.booking.findMany({ where: { cohortId, status: 'PAID' }, select: { id: true, userId: true } });
    return rows.map((r) => ({ bookingId: r.id, userId: r.userId }));
  }

  /** Locks a booking inside the caller's transaction (Fulfilment context). */
  lockForFulfilment(tx: Tx, bookingId: string) {
    return this.states.lock(tx, bookingId);
  }

  /** Booking.currentStage mirrors the latest StageEvent (TRD 5.3). Only StageStateMachine calls this. */
  async recordStage(tx: Tx, bookingId: string, stage: Stage): Promise<void> {
    await tx.booking.update({ where: { id: bookingId }, data: { currentStage: stage } });
  }

  /**
   * O-05: the operator confirms or rejects a paid booking. A rejection is final
   * here and goes to admin for a refund decision (M6); the booking stays PAID until then.
   */
  async recordOperatorDecision(tx: Tx, bookingId: string, decision: 'CONFIRMED' | 'REJECTED', reason: string | null, operatorUserId: string): Promise<void> {
    const booking = await this.states.lock(tx, bookingId);
    if (booking.status !== 'PAID') throw new ApiError('CONFLICT', 'Only paid bookings can be confirmed or rejected.', HttpStatus.CONFLICT);
    if (booking.operatorDecision === 'REJECTED') throw new ApiError('CONFLICT', 'This booking was already rejected. Hajjly is handling the refund.', HttpStatus.CONFLICT);
    if (booking.operatorDecision === decision) return;
    const now = new Date();
    await tx.booking.update({ where: { id: bookingId }, data: { operatorDecision: decision, operatorDecisionReason: reason, operatorDecidedAt: now, operatorDecidedById: operatorUserId } });
    await this.audit.record(tx, { action: `BOOKING_OPERATOR_${decision}`, entityType: 'Booking', entityId: bookingId, before: { operatorDecision: booking.operatorDecision }, after: { operatorDecision: decision, reason } });
    await this.outbox.write(tx, {
      eventType: decision === 'REJECTED' ? 'booking.operator_rejected' : 'booking.operator_confirmed',
      aggregateType: 'Booking',
      aggregateId: bookingId,
      payload: { bookingId, userId: booking.userId, cohortId: booking.cohortId, reason },
    });
  }

  async assignAgent(bookingId: string, agentId: string | null, byUserId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (agentId) {
        const agent = await tx.user.findUnique({ where: { id: agentId }, select: { role: true, status: true } });
        if (!agent || !['AGENT', 'ADMIN'].includes(agent.role) || agent.status !== 'ACTIVE') {
          throw new ApiError('VALIDATION_FAILED', 'Choose an active agent or admin.', HttpStatus.BAD_REQUEST, { fields: { agentId: ['Not an active agent'] } });
        }
      }
      await tx.booking.update({ where: { id: bookingId }, data: { assignedAgentId: agentId } });
      await this.audit.record(tx, { action: 'BOOKING_AGENT_ASSIGNED', entityType: 'Booking', entityId: bookingId, actorId: byUserId, before: { assignedAgentId: booking.assignedAgentId }, after: { assignedAgentId: agentId } });
    });
  }

  /** Paid bookings for the staff queue and operator lists (A-04, O-04). */
  listPaid(filter: { cohortId?: string; operatorId?: string; stage?: Stage | 'NONE'; assignedAgentId?: string; limit?: number }) {
    return this.prisma.booking.findMany({
      where: {
        status: 'PAID',
        ...(filter.cohortId ? { cohortId: filter.cohortId } : {}),
        ...(filter.operatorId ? { cohort: { package: { operatorId: filter.operatorId } } } : {}),
        ...(filter.stage ? { currentStage: filter.stage === 'NONE' ? null : filter.stage } : {}),
        ...(filter.assignedAgentId ? { assignedAgentId: filter.assignedAgentId } : {}),
      },
      include: fileInclude,
      orderBy: { paidAt: 'asc' },
      take: filter.limit ?? 500,
    });
  }

  // ------------------------------------------------------------ Refunds (called by the Money context)

  /** A-07: admin cancels a paid booking as part of a refund. Releases the paid seat. */
  async cancelPaidForRefund(tx: Tx, bookingId: string, reason: string): Promise<Booking> {
    const booking = await this.states.lock(tx, bookingId);
    if (booking.status !== 'PAID') throw new ApiError('CONFLICT', 'Only a paid booking can be cancelled with a refund.', HttpStatus.CONFLICT, { status: booking.status });
    return this.states.transition(tx, bookingId, 'CANCELLED', { reason });
  }

  /**
   * TRD 5.2: a cancelled cohort cancels every active booking. Returns the status
   * the booking had, so the caller refunds the ones that were PAID. Safe to repeat.
   */
  async cancelForCohort(tx: Tx, bookingId: string): Promise<BookingStatus> {
    const booking = await this.states.lock(tx, bookingId);
    const before = booking.status as BookingStatus;
    if (before === 'PENDING_APPROVAL' && booking.applicationId) {
      const app = await tx.application.findUniqueOrThrow({ where: { id: booking.applicationId } });
      if (app.status === 'PENDING' || app.status === 'WAITLISTED') await this.applications.transition(tx, booking.applicationId, 'DECLINED', { note: 'The cohort was cancelled.' });
    }
    if (before === 'PENDING_APPROVAL' || before === 'HELD' || before === 'PAID') await this.states.transition(tx, bookingId, 'CANCELLED', { reason: 'COHORT_CANCELLED' });
    return before;
  }

  /** IDs of every booking in a cohort (retention). */
  async idsForCohort(cohortId: string): Promise<string[]> {
    const rows = await this.prisma.booking.findMany({ where: { cohortId }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  // ------------------------------------------------------------ System (P-03)

  /**
   * Expires a hold if it is still HELD and past its expiry. Safe to call any
   * number of times from the delayed job and the sweeper. Returns true if it expired.
   */
  async expireHold(bookingId: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.status !== 'HELD' || !booking.holdExpiresAt || booking.holdExpiresAt > now) return false;
      await this.states.transition(tx, bookingId, 'EXPIRED', { now });
      return true;
    });
  }

  /**
   * Records that a "payment due soon" reminder is due, if the hold it was
   * scheduled for is still the current one. Notifications (M6) send it.
   */
  async recordHoldReminder(bookingId: string, hoursLeft: number, scheduledFor: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.status !== 'HELD' || booking.holdExpiresAt?.toISOString() !== scheduledFor) return false;
      await this.outbox.write(tx, {
        eventType: 'booking.hold_reminder',
        aggregateType: 'Booking',
        aggregateId: bookingId,
        payload: { bookingId, userId: booking.userId, cohortId: booking.cohortId, hoursLeft, holdExpiresAt: scheduledFor },
      });
      return true;
    });
  }

  /** IDs of holds past expiry, oldest first. Used by the sweeper. */
  async overdueHolds(limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Booking" WHERE status = 'HELD' AND "holdExpiresAt" < now() ORDER BY "holdExpiresAt" LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  // ------------------------------------------------------------ Staff

  async listForCohort(cohortId: string): Promise<CohortBookingRow[]> {
    const rows = await this.prisma.booking.findMany({ where: { cohortId }, include: { user: true }, orderBy: { createdAt: 'asc' } });
    return rows.map((b) => ({
      id: b.id,
      reference: b.reference,
      status: b.status as BookingStatus,
      traveller: { id: b.userId, name: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || '(no name yet)', email: b.user.email, phone: b.user.phone },
      totalMinor: b.totalMinor.toString(),
      holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
      createdAt: b.createdAt.toISOString(),
    }));
  }

  // ------------------------------------------------------------ Helpers

  /** Travellers book only after completing their profile and accepting the privacy notice. */
  private async assertReadyToBook(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { consents: { where: { type: 'PRIVACY_NOTICE' }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const privacy = user.consents[0];
    if (!user.onboardedAt || !privacy?.granted || privacy.version !== CONSENT_VERSIONS.PRIVACY_NOTICE) {
      throw new ApiError('PRECONDITION_FAILED', 'Complete your profile and accept the privacy notice before booking.', HttpStatus.UNPROCESSABLE_ENTITY, { next: '/onboarding' });
    }
  }

  private async packageOf(tx: Tx, cohortId: string): Promise<Package> {
    const cohort = await tx.cohort.findUniqueOrThrow({ where: { id: cohortId }, include: { package: true } });
    return cohort.package;
  }

  /** HJL-2027-000123 */
  private async nextReference(tx: Tx, now: Date): Promise<string> {
    const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_reference_seq') AS n`;
    return `HJL-${now.getUTCFullYear()}-${row!.n.toString().padStart(6, '0')}`;
  }

  private async alreadyBooked(userId: string, cohortId: string): Promise<ApiError> {
    const existing = await this.prisma.booking.findFirst({ where: { userId, cohortId, status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID'] } }, select: { id: true } });
    return new ApiError('ALREADY_BOOKED', 'You already have a booking or application for this cohort.', HttpStatus.CONFLICT, { bookingId: existing?.id });
  }
}

export const fileInclude = {
  user: true,
  cohort: { include: { package: { include: { operator: true } } } },
} satisfies Prisma.BookingInclude;

export type BookingFileContext = Prisma.BookingGetPayload<{ include: typeof fileInclude }>;

export const fullInclude = {
  cohort: { include: { package: { include: { operator: true } } } },
  application: true,
  payments: { select: { status: true, receiptFileKey: true } },
} satisfies Prisma.BookingInclude;

export function toView(b: FullBooking): BookingView {
  const status = b.status as BookingStatus;
  const appStatus = b.application?.status as ApplicationStatus | undefined;
  return {
    id: b.id,
    reference: b.reference,
    status,
    cohort: {
      id: b.cohort.id,
      slug: b.cohort.slug,
      title: b.cohort.title,
      departureDate: b.cohort.departureDate.toISOString().slice(0, 10),
      returnDate: b.cohort.returnDate.toISOString().slice(0, 10),
      operatorName: b.cohort.package.operator.name,
      access: b.cohort.access,
    },
    price: { packagePrice: toMoney(b.packagePriceMinor, b.currency), serviceFee: toMoney(b.serviceFeeMinor, b.currency), total: toMoney(b.totalMinor, b.currency) },
    refundSchedule: b.refundScheduleSnapshot as unknown as RefundRule[],
    termsVersion: b.termsVersion,
    termsMarkdown: b.termsMarkdownSnapshot ?? b.cohort.package.termsMarkdown,
    termsAcceptedAt: b.termsAcceptedAt?.toISOString() ?? null,
    holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
    paidAt: b.paidAt?.toISOString() ?? null,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelReason: b.cancelReason,
    application: b.application ? { id: b.application.id, status: appStatus!, reviewNote: b.application.status === 'DECLINED' ? b.application.reviewNote : null } : null,
    createdAt: b.createdAt.toISOString(),
    receiptAvailable: b.payments.some((p) => p.status === 'SUCCESS' && !!p.receiptFileKey),
    stage: (b.currentStage as Stage | null) ?? null,
    nextAction: nextActionFor(status, b.holdExpiresAt?.toISOString() ?? null, appStatus, (b.currentStage as Stage | null) ?? null, b.operatorDecision === 'REJECTED'),
  };
}
