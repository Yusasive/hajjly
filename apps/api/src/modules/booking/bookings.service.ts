import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Booking, type Package } from '@prisma/client';
import {
  CHOICE_DAYS,
  CONSENT_VERSIONS,
  nextActionFor,
  toMoney,
  transactionCharge,
  type ApplicationStatus,
  type BookingStatus,
  type BookingView,
  type CohortBookingRow,
  type CommunityApplication,
  type PlanChoice,
  type RefundRule,
  type Stage,
} from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { CohortSeats } from '../catalogue';
import { ApplicationStateMachine } from './application.state-machine';
import { actsFor, mayAct } from './access';
import { BookingStateMachine, holdExpiry } from './booking.state-machine';
import { addDays, endOfLagosDay, lagosDate } from './dates';
import { PausesService } from './pauses.service';
import { paidTowards, PlansService } from './plans.service';
import { inLine, someoneAhead } from './waiting';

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

/** Paid, or waiting for the traveller to pick a new trip. */
export const isRefundable = (b: Pick<Booking, 'status' | 'transferredToId'>) => b.status === 'PAID' || (b.status === 'TRANSFERRED' && !b.transferredToId);

const VISA_STARTED: readonly string[] = ['VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL'];
/** A paid traveller may take another trip while plans still allow it: before the visa is applied for, or after it is refused. */
export const canMoveFreely = (b: Booking, paymentDeadline: Date, now = new Date()): boolean =>
  b.status === 'PAID' && b.operatorDecision !== 'REJECTED' && (b.currentStage === 'VISA_REFUSED' || (!VISA_STARTED.includes(b.currentStage ?? '') && paymentDeadline > now));

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly seats: CohortSeats,
    private readonly states: BookingStateMachine,
    private readonly applications: ApplicationStateMachine,
    private readonly plans: PlansService,
    private readonly pauses: PausesService,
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
        // Checked with the seat count locked: a freed seat belongs to whoever has waited longest.
        if (await someoneAhead(tx, cohortId)) throw new ApiError('COHORT_FULL', 'People are already waiting for this seat. You can join the waiting list.', HttpStatus.CONFLICT);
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

  /** Assisted application created by a Hajjly agent on a traveller's behalf: creates both Application and PENDING_APPROVAL Booking. */
  async createAssistedApplication(
    tx: Tx,
    input: { userId: string; cohortId: string; assistedById: string; answers: Prisma.InputJsonValue; now?: Date },
  ): Promise<{ applicationId: string; bookingId: string }> {
    const now = input.now ?? new Date();
    const existing = await tx.application.findUnique({ where: { cohortId_userId: { cohortId: input.cohortId, userId: input.userId } } });
    if (existing) throw new ApiError('CONFLICT', 'This person has already applied to this departure.', HttpStatus.CONFLICT);
    const application = await tx.application.create({
      data: { cohortId: input.cohortId, userId: input.userId, answers: input.answers },
    });
    const pkg = await this.packageOf(tx, input.cohortId);
    const booking = await tx.booking.create({
      data: {
        reference: await this.nextReference(tx, now),
        userId: input.userId,
        cohortId: input.cohortId,
        applicationId: application.id,
        status: 'PENDING_APPROVAL',
        ...snapshotOf(pkg),
      },
    });
    await this.audit.record(tx, { action: 'ASSISTED_APPLICATION_CREATED', entityType: 'Application', entityId: application.id, after: { assistedById: input.assistedById, cohortId: input.cohortId, bookingId: booking.id } });
    await this.outbox.write(tx, {
      eventType: 'application.submitted',
      aggregateType: 'Application',
      aggregateId: application.id,
      payload: { applicationId: application.id, bookingId: booking.id, userId: input.userId, cohortId: input.cohortId },
    });
    return { applicationId: application.id, bookingId: booking.id };
  }

  /** Their own bookings, and those of family they look after. */
  async listForUser(userId: string): Promise<BookingView[]> {
    await this.claimFamilySeats(userId);
    const rows = await this.prisma.booking.findMany({ where: actsFor(userId), include: fullInclude, orderBy: { createdAt: 'desc' } });
    return Promise.all(rows.map((r) => this.view(r, userId)));
  }

  /** Another traveller's booking is reported as not found (no ID probing). */
  async getForUser(userId: string, bookingId: string): Promise<BookingView> {
    const row = await this.prisma.booking.findFirst({ where: { id: bookingId, ...actsFor(userId) }, include: fullInclude });
    if (!row) throw ApiError.notFound('Booking not found.');
    return this.view(row, userId);
  }

  /** Adds what lives on earlier bookings of the same seat: the payments made before a move. */
  private async view(row: FullBooking, viewerId: string): Promise<BookingView> {
    const waiting = row.status === 'PENDING_APPROVAL' && row.waitingSince ? await this.placeInLine(row, row.waitingSince) : null;
    if (!row.movedFromId) return toView(row, viewerId, undefined, waiting);
    const chain = await this.chain(this.prisma, row.id);
    const [from, earlier] = await Promise.all([
      this.prisma.booking.findUniqueOrThrow({ where: { id: row.movedFromId }, select: { totalMinor: true, cancelReason: true, cohort: { select: { title: true } } } }),
      this.prisma.payment.findMany({ where: { bookingId: { in: chain.filter((id) => id !== row.id) } } }),
    ]);
    return toView({ ...row, payments: [...row.payments, ...earlier] }, viewerId, from);
  }

  private async placeInLine(b: Booking, since: Date): Promise<BookingView['waiting']> {
    const [ahead, of] = await Promise.all([
      this.prisma.booking.count({ where: { cohortId: b.cohortId, status: 'PENDING_APPROVAL', OR: [{ waitingSince: { lt: since } }, { waitingSince: since, id: { lt: b.id } }] } }),
      this.prisma.booking.count({ where: { cohortId: b.cohortId, ...inLine } }),
    ]);
    return { position: ahead + 1, of, since: since.toISOString() };
  }

  /** This booking and the ones it replaced, newest first. Their payments all count towards the seat. */
  async chain(db: Tx | PrismaService, bookingId: string): Promise<string[]> {
    const ids: string[] = [];
    for (let id: string | null = bookingId; id; ) {
      ids.push(id);
      const row: { movedFromId: string | null } | null = await db.booking.findUnique({ where: { id }, select: { movedFromId: true } });
      id = row?.movedFromId ?? null;
    }
    return ids;
  }

  /** Traveller cancels a held seat or withdraws an application. Paid seats go through Money, with a refund. */
  async cancelForUser(userId: string, bookingId: string, reason?: string): Promise<BookingView> {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (!mayAct(booking, userId)) throw ApiError.notFound('Booking not found.');
      if (booking.status === 'PAID') {
        throw new ApiError('CONFLICT', 'Your seat is paid for. Cancel it from My trip, where you can see your refund first.', HttpStatus.CONFLICT);
      }
      if (booking.status === 'PENDING_APPROVAL' && booking.applicationId) {
        await this.applications.transition(tx, booking.applicationId, 'WITHDRAWN');
      }
      await this.states.transition(tx, bookingId, 'CANCELLED', { reason: reason ? `TRAVELLER: ${reason}` : 'TRAVELLER_CANCELLED' });
    });
    return this.getForUser(userId, bookingId);
  }

  /** Records acceptance of the price, terms version and payment dates on the booking (PRD 7.1 rule 5). Can be changed until the first payment. */
  async acceptTerms(userId: string, bookingId: string, termsVersion: number, plan: PlanChoice = { payments: 1 }, now = new Date()): Promise<BookingView> {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (!mayAct(booking, userId)) throw ApiError.notFound('Booking not found.');
      if (booking.status !== 'HELD') throw new ApiError('CONFLICT', 'Terms are accepted while your seat is held.', HttpStatus.CONFLICT);
      if (termsVersion !== booking.termsVersion) {
        throw new ApiError('TERMS_NOT_ACCEPTED', 'These terms have changed. Please read the current version.', HttpStatus.CONFLICT, { termsVersion: booking.termsVersion });
      }
      await tx.booking.update({ where: { id: bookingId }, data: { termsAcceptedAt: now } });
      await this.planHeld(tx, booking, plan, now);
      await this.audit.record(tx, { action: 'TERMS_ACCEPTED', entityType: 'Booking', entityId: bookingId, after: { termsVersion } });
    });
    return this.getForUser(userId, bookingId);
  }

  // ------------------------------------------------------------ Payments (called by the Money context)

  /** What the Money context needs to start a payment for this traveller's booking. */
  async forPayment(userId: string, bookingId: string) {
    const b = await this.prisma.booking.findFirst({ where: { id: bookingId, ...actsFor(userId) }, include: { user: true, cohort: { include: { package: { include: { operator: true } } } } } });
    if (!b) throw ApiError.notFound('Booking not found.');
    const payer = b.userId === userId ? b.user : await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return { ...b, payerEmail: payer.email };
  }

  /** The seat behind a payment link: whoever holds the link may pay for it, and nothing else. */
  forPaymentLink(bookingId: string) {
    return this.prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { user: true, cohort: { include: { package: { include: { operator: true } } } } } });
  }

  /**
   * Puts a successful payment towards the seat, inside the Money context's transaction (TRD 6.3).
   * The first one confirms the seat. excessMinor is what the caller must refund: everything when
   * the seat expired and none is left (NO_SEAT), was already paid for, or the booking has ended (INACTIVE).
   */
  async takePayment(tx: Tx, bookingId: string, payment: { id: string; amountMinor: bigint; instalmentId?: string }, paidAt: Date): Promise<{ result: 'PAID' | 'NO_SEAT' | 'ALREADY_PAID' | 'INACTIVE'; excessMinor: bigint }> {
    const all = { excessMinor: payment.amountMinor };
    const booking = await this.states.lock(tx, bookingId);
    if (booking.status === 'HELD' || booking.status === 'EXPIRED') {
      if (!(await tx.instalment.count({ where: { bookingId } }))) await this.planHeld(tx, booking, { payments: 1 }, paidAt);
      try {
        await this.states.transition(tx, bookingId, 'PAID', { paidAt, ...(booking.status === 'EXPIRED' ? { reason: 'PAID_AFTER_EXPIRY' } : {}) });
      } catch (err) {
        if (booking.status === 'EXPIRED' && err instanceof ApiError && (err.code === 'COHORT_FULL' || err.code === 'COHORT_CLOSED')) {
          await this.states.transition(tx, bookingId, 'CANCELLED', { reason: 'PAID_AFTER_EXPIRY_NO_SEAT' });
          return { result: 'NO_SEAT', ...all };
        }
        throw err;
      }
    } else if (booking.status !== 'PAID') return { result: 'INACTIVE', ...all };

    const excessMinor = await this.plans.settle(tx, booking, payment, paidAt);
    if (excessMinor === payment.amountMinor) return { result: 'ALREADY_PAID', ...all };
    return { result: 'PAID', excessMinor };
  }

  /** What a payment made now would cover: the next date, one chosen date, or everything left. Null when nothing is left. */
  async amountDue(tx: Tx, booking: Booking, which: 'NEXT' | 'ALL' | { instalmentId: string }, now = new Date()): Promise<{ amountMinor: bigint; hajjlyFeeMinor: bigint } | null> {
    let parts = await this.plans.of(tx, booking.id);
    if (!parts.length && booking.status === 'HELD') parts = await this.planHeld(tx, booking, { payments: 1 }, now);
    const unpaid = parts.filter((p) => !p.paidAt);
    const covered = which === 'ALL' ? unpaid : which === 'NEXT' ? unpaid.slice(0, 1) : unpaid.filter((p) => p.id === which.instalmentId);
    if (!covered.length) return null;
    return { amountMinor: covered.reduce((a, p) => a + p.amountMinor, 0n), hajjlyFeeMinor: covered.reduce((a, p) => a + p.hajjlyFeeMinor, 0n) };
  }

  /** The first payment of a held seat is due when the hold ends; the rest run to the cohort's final date. */
  private async planHeld(tx: Tx, booking: Booking, plan: PlanChoice, now: Date) {
    const { paymentDeadline } = await tx.cohort.findUniqueOrThrow({ where: { id: booking.cohortId }, select: { paymentDeadline: true } });
    return this.plans.set(tx, booking, plan, { start: lagosDate(now), firstDueAt: booking.holdExpiresAt ?? now, deadline: paymentDeadline });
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

  /** A-07: cancels a paid booking as part of a refund and releases its seat. Also one whose traveller found no trip to move to. */
  async cancelPaidForRefund(tx: Tx, bookingId: string, reason: string): Promise<Booking> {
    const booking = await this.states.lock(tx, bookingId);
    if (!isRefundable(booking)) throw new ApiError('CONFLICT', 'Only a paid booking can be cancelled with a refund.', HttpStatus.CONFLICT, { status: booking.status });
    return this.states.transition(tx, bookingId, 'CANCELLED', { reason });
  }

  /**
   * TRD 5.2: a cancelled cohort cancels every active booking. Returns the status
   * the booking had, so the caller refunds the ones that were PAID. Safe to repeat.
   * A traveller who has paid chooses between another trip and a refund: with `offerChoice`
   * their seat is released, their payments stay, and the refund starts by itself after CHOICE_DAYS.
   */
  async cancelForCohort(tx: Tx, bookingId: string, offerChoice = false, now = new Date()): Promise<BookingStatus> {
    const booking = await this.states.lock(tx, bookingId);
    const before = booking.status as BookingStatus;
    if (before === 'PENDING_APPROVAL' && booking.applicationId) {
      const app = await tx.application.findUniqueOrThrow({ where: { id: booking.applicationId } });
      if (app.status === 'PENDING' || app.status === 'WAITLISTED') await this.applications.transition(tx, booking.applicationId, 'DECLINED', { note: 'The cohort was cancelled.' });
    }
    if (before === 'PAID' && offerChoice && booking.operatorDecision !== 'REJECTED') {
      await this.states.transition(tx, bookingId, 'TRANSFERRED', { reason: 'COHORT_CANCELLED' });
      await tx.booking.update({ where: { id: bookingId }, data: { cancelReason: 'COHORT_CANCELLED', choiceDueAt: endOfLagosDay(addDays(lagosDate(now), CHOICE_DAYS)) } });
      await this.outbox.write(tx, { eventType: 'booking.cohort_choice', aggregateType: 'Booking', aggregateId: bookingId, payload: { bookingId, userId: booking.userId } });
    } else if (before === 'PENDING_APPROVAL' || before === 'HELD' || before === 'PAID') await this.states.transition(tx, bookingId, 'CANCELLED', { reason: 'COHORT_CANCELLED' });
    return before;
  }

  /** Cancelled cohorts whose travellers never chose. */
  async choicesOverdue(now: Date, limit = 200): Promise<string[]> {
    const rows = await this.prisma.booking.findMany({ where: { status: 'TRANSFERRED', transferredToId: null, choiceDueAt: { lt: now } }, select: { id: true }, orderBy: { choiceDueAt: 'asc' }, take: limit });
    return rows.map((r) => r.id);
  }

  /** What the operator has spent on this visa so far. The newest figure replaces the last one. */
  async recordVisaCost(tx: Tx, bookingId: string, costMinor: bigint): Promise<void> {
    const b = await this.states.lock(tx, bookingId);
    if (costMinor > b.packagePriceMinor) throw new ApiError('VALIDATION_FAILED', 'The visa cost can’t be more than the package price.', HttpStatus.BAD_REQUEST, { fields: { visaCostMinor: ['More than the package price'] } });
    await tx.booking.update({ where: { id: bookingId }, data: { visaCostMinor: costMinor } });
    await this.audit.record(tx, { action: 'VISA_COST_RECORDED', entityType: 'Booking', entityId: bookingId, before: { visaCostMinor: b.visaCostMinor }, after: { visaCostMinor: costMinor } });
  }

  /** The traveller tries a refused visa again: papers approved before now can be replaced. */
  async allowVisaRetry(tx: Tx, bookingId: string, now: Date): Promise<void> {
    await tx.booking.update({ where: { id: bookingId }, data: { visaRetryAt: now } });
  }

  async setPacking(bookingId: string, items: string[]): Promise<void> {
    await this.prisma.booking.update({ where: { id: bookingId }, data: { packing: items } });
  }

  async setGroupChoice(tx: Tx, bookingId: string, choice: 'MAIN' | 'WOMEN' | null): Promise<void> {
    await tx.booking.update({ where: { id: bookingId }, data: { groupChoice: choice } });
  }

  /** Paid travellers of a cohort, with what the group page shows of them. */
  paidWithHellos(cohortId: string) {
    return this.prisma.booking.findMany({ where: { cohortId, status: 'PAID', hello: { isNot: null } }, include: { user: true, hello: true }, orderBy: { hello: { createdAt: 'desc' } }, take: 300 });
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
      if (await this.pauses.paused(tx)) return false; // nobody loses a seat while they can't pay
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
      if (booking.status !== 'HELD' || booking.holdExpiresAt?.toISOString() !== scheduledFor || (await this.pauses.paused(tx))) return false;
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

  /** Family added with an email address take their booking over once they have verified it by signing in. */
  private async claimFamilySeats(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.email || !user.emailVerified) return;
    const waiting = await this.prisma.booking.findMany({ where: { claimEmail: user.email, userId: { not: userId } }, include: { user: true }, take: 10 });
    for (const w of waiting) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const b = await this.states.lock(tx, w.id);
          if (b.claimEmail !== user.email) return;
          await tx.booking.update({ where: { id: b.id }, data: { userId, claimEmail: null } });
          if (b.applicationId) await tx.application.update({ where: { id: b.applicationId }, data: { userId } });
          if (!user.firstName) await tx.user.update({ where: { id: userId }, data: { firstName: w.user.firstName, lastName: w.user.lastName } });
          await this.audit.record(tx, { action: 'FAMILY_SEAT_CLAIMED', entityType: 'Booking', entityId: b.id, before: { userId: b.userId }, after: { userId } });
        });
      } catch (err) {
        // They already have their own booking in that cohort: the family one stays with whoever added them.
        if (!isUniqueViolation(err)) throw err;
      }
    }
  }

  /** Travellers book only after completing their profile and accepting the privacy notice. */
  async assertReadyToBook(userId: string): Promise<void> {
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
  async nextReference(tx: Tx, now: Date): Promise<string> {
    const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_reference_seq') AS n`;
    return `HJL-${now.getUTCFullYear()}-${row!.n.toString().padStart(6, '0')}`;
  }

  async alreadyBooked(userId: string, cohortId: string): Promise<ApiError> {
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
  user: true,
  cohort: { include: { batch: true, package: { include: { operator: true } } } },
  application: true,
  payments: true,
  instalments: { orderBy: { sequence: 'asc' } },
  timeRequests: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.BookingInclude;
type FullBooking = Prisma.BookingGetPayload<{ include: typeof fullInclude }>;

export function toView(b: FullBooking, viewerId: string, from?: { totalMinor: bigint; cancelReason: string | null; cohort: { title: string } }, waiting: BookingView['waiting'] = null): BookingView {
  const status = b.status as BookingStatus;
  const appStatus = b.application?.status as ApplicationStatus | undefined;
  const money = (v: bigint) => toMoney(v, b.currency);
  const paid = paidTowards(b, b.instalments).amount;
  const left = b.totalMinor > paid ? b.totalMinor - paid : 0n;
  const choosing = status === 'TRANSFERRED' && !b.transferredToId;
  const asked = b.timeRequests[0];
  const latest = b.payments.filter((p) => p.bookingId === b.id && p.method === 'PAYSTACK' && !p.linkId).sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())[0];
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
      communityTag: b.cohort.communityTag,
      batchName: b.cohort.batch?.name ?? null,
      finalPaymentDate: lagosDate(b.cohort.paymentDeadline),
    },
    price: { packagePrice: money(b.packagePriceMinor), serviceFee: money(b.serviceFeeMinor), total: money(b.totalMinor) },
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
    plan: {
      instalments: b.instalments.map((i, n) => ({ id: i.id, number: n + 1, dueDate: lagosDate(i.dueAt), amount: money(i.amountMinor), charge: money(transactionCharge(i.amountMinor)), paidAt: i.paidAt?.toISOString() ?? null, paymentId: i.paymentId })),
      paid: money(paid),
      left: money(left),
      chargeForAll: money(left ? transactionCharge(left) : 0n),
      carried: money(b.carriedMinor),
      timeRequest: asked ? { askedAt: asked.createdAt.toISOString(), reason: asked.reason, payBy: lagosDate(asked.payBy), dueDate: lagosDate(asked.dueAt), status: asked.decidedAt ? (asked.approved ? 'APPROVED' : 'DECLINED') : 'PENDING', note: asked.note } : null,
    },
    payments: b.payments
      .filter((p) => p.status === 'SUCCESS')
      .map((p) => ({ id: p.id, reference: p.providerReference, receiptNumber: p.receiptNumber, receiptReady: !!p.receiptFileKey, amount: money(p.amountMinor), charge: money(p.chargeMinor), paidAt: (p.paidAt ?? p.updatedAt).toISOString() }))
      .sort((x, y) => y.paidAt.localeCompare(x.paidAt)),
    fullyPaidAt: b.fullyPaidAt?.toISOString() ?? null,
    move:
      choosing || from
        ? {
            state: choosing ? 'CHOOSE' : b.moveConfirmedAt || status !== 'PAID' ? 'DONE' : 'CONFIRM',
            missedDate: b.missedDueAt ? lagosDate(b.missedDueAt) : null,
            fromTitle: from?.cohort.title ?? b.cohort.title,
            previousTotal: money(from?.totalMinor ?? b.totalMinor),
            reason: (choosing ? b.cancelReason : from?.cancelReason) === 'COHORT_CANCELLED' ? 'COHORT_CANCELLED' : b.missedDueAt ? 'MISSED' : 'CHOSEN',
            chooseBy: choosing && b.choiceDueAt ? lagosDate(b.choiceDueAt) : null,
          }
        : null,
    movedToId: b.transferredToId,
    visaCost: money(b.visaCostMinor),
    canMove: canMoveFreely(b, b.cohort.paymentDeadline),
    traveller: { name: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || 'Traveller', mine: b.userId === viewerId, relation: b.relation },
    keepTogether: b.keepTogether,
    waiting,
    fromWaitingList: status === 'HELD' && !!b.waitingSince,
    lastPayment: latest ? { reference: latest.providerReference, failed: latest.status === 'FAILED' || latest.status === 'ABANDONED', amount: money(latest.amountMinor), startedAt: latest.createdAt.toISOString() } : null,
    stage: (b.currentStage as Stage | null) ?? null,
    nextAction: choosing ? 'Choose your next trip.' : nextActionFor(status, b.holdExpiresAt?.toISOString() ?? null, appStatus, (b.currentStage as Stage | null) ?? null, b.operatorDecision === 'REJECTED'),
  };
}
