import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { Payment, Prisma } from '@prisma/client';
import {
  calculateRefund,
  LIVE_REFUND_STATUSES,
  toMoney,
  type InitiateRefund,
  type RefundCalculation,
  type RefundCause,
  type RefundQuote,
  type RefundRule,
  type RefundStatus,
  type RefundView,
  type TravellerRefundView,
} from '@hajjly/shared';
import { PAYMENT_PROVIDER, ProviderError, type PaymentProvider, type ProviderRefund, type WebhookEvent } from '../../integrations/payments/payment.provider';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { REDIS } from '../../platform/redis/redis.module';
import type Redis from 'ioredis';
import { BookingsService, isRefundable, mayAct, type BookingFileContext } from '../booking';
import type { AuthUser } from '../identity';
import { RefundStateMachine } from './refund.state-machine';

/** Our refund ID travels with the provider refund, so a crash after the call cannot cause a second refund. */
export const refundNote = (refundId: string) => `hajjly-refund:${refundId}`;
const NOTE_PATTERN = /^hajjly-refund:([0-9a-f-]{36})$/;
/** PROCESSING refunds older than this are checked with the provider. */
export const STALE_REFUND_MS = 30 * 60_000;

/** A payment and how much of it has already been refunded (or is on its way). */
type PaidPart = { payment: Payment; refundedMinor: bigint };
type RefundRow = Prisma.RefundGetPayload<object> & { payment: { method: string }; booking: { reference: string; userId: string; user: { firstName: string | null; lastName: string | null }; cohort: { title: string } } };
const viewInclude = { payment: { select: { method: true } }, booking: { select: { reference: true, userId: true, user: { select: { firstName: true, lastName: true } }, cohort: { select: { title: true } } } } } satisfies Prisma.RefundInclude;

/** Why this traveller's money goes back when they are the one asking. */
const causeFor = (b: Pick<BookingFileContext, 'operatorDecision' | 'cancelReason' | 'status' | 'currentStage'>): RefundCause =>
  b.operatorDecision === 'REJECTED' ? 'OPERATOR_REJECTED' : b.status === 'TRANSFERRED' && b.cancelReason === 'COHORT_CANCELLED' ? 'COHORT_CANCELLED' : b.currentStage === 'VISA_REFUSED' ? 'VISA_REFUSED' : 'TRAVELLER';

/**
 * How much of a refund goes back to each payment. The latest payment first, unless family or
 * friends paid part of the seat: then everyone gets their share, in proportion to what they paid.
 */
export function allocate(paid: PaidPart[], total: bigint): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const room = (p: PaidPart) => p.payment.amountMinor - p.refundedMinor - (out.get(p.payment.id) ?? 0n);
  const all = paid.reduce((a, p) => a + room(p), 0n);
  if (all > 0n && paid.some((p) => p.payment.linkId)) for (const p of paid) out.set(p.payment.id, (room(p) * (total < all ? total : all)) / all);
  let left = total - [...out.values()].reduce((a, v) => a + v, 0n);
  for (const p of paid) {
    const more = room(p) < left ? room(p) : left;
    if (more <= 0n) continue;
    out.set(p.payment.id, (out.get(p.payment.id) ?? 0n) + more);
    left -= more;
  }
  return out;
}

/**
 * P-06, A-07, TRD 7.6: quote, cancel and refund, four-eyes approval, execution
 * at Paystack, and status from webhooks and the stale check.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly states: RefundStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // ------------------------------------------------------------ Quotes

  async quote(bookingId: string, cause: RefundCause, operatorCostsMinor?: bigint, at = new Date()): Promise<RefundQuote> {
    const booking = await this.bookings.fileContext(bookingId);
    if (!booking) throw ApiError.notFound('Booking not found.');
    const paid = await this.paidFor(this.prisma, bookingId);
    const calculation = this.calculate(booking, paid, cause, operatorCostsMinor, at);
    const sum = (f: (p: PaidPart) => bigint) => toMoney(paid.reduce((a, p) => a + f(p), 0n), booking.currency);
    return { bookingId, paid: sum((p) => p.payment.amountMinor - p.refundedMinor), calculation, needsSecondApproval: this.fourEyes(calculation), charges: sum((p) => p.payment.chargeMinor) };
  }

  /** T-12 (P1): what the traveller would get back if they cancelled now. */
  async quoteForTraveller(userId: string, bookingId: string): Promise<RefundQuote> {
    const booking = await this.bookings.fileContext(bookingId);
    if (!booking || !mayAct(booking, userId)) throw ApiError.notFound('Booking not found.');
    if (!isRefundable(booking)) throw new ApiError('CONFLICT', 'Refund quotes are for paid bookings.', HttpStatus.CONFLICT);
    return this.quote(bookingId, causeFor(booking), booking.visaCostMinor);
  }

  /**
   * T-12: the traveller cancels their own seat after seeing the refund. If the figure has changed
   * since (a day passed a boundary in the schedule), they are asked again. An admin still approves the refund.
   */
  async cancelForTraveller(userId: string, bookingId: string, expectedRefundMinor: bigint): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const locked = await this.bookings.lockForPayment(tx, bookingId);
      if (!mayAct(locked, userId)) throw ApiError.notFound('Booking not found.');
      if (!isRefundable(locked)) throw new ApiError('CONFLICT', 'This seat is not active, so it can’t be cancelled.', HttpStatus.CONFLICT, { status: locked.status });
      const booking = (await this.bookings.fileContext(bookingId, tx))!;
      const paid = await this.paidFor(tx, bookingId);
      const calc = this.calculate(booking, paid, causeFor(booking), booking.visaCostMinor);
      if (BigInt(calc.amountMinor) !== expectedRefundMinor) {
        throw new ApiError('CONFLICT', 'Your refund has changed since you opened this page. Please check the new amount.', HttpStatus.CONFLICT, { amountMinor: calc.amountMinor });
      }
      await this.bookings.cancelPaidForRefund(tx, bookingId, calc.cause === 'COHORT_CANCELLED' ? 'COHORT_CANCELLED' : calc.cause === 'VISA_REFUSED' ? 'VISA_REFUSED' : 'TRAVELLER_CANCELLED');
      await this.createAll(tx, { bookingId, paid, calc, reason: calc.cause === 'COHORT_CANCELLED' ? 'Cohort cancelled: the traveller chose a refund' : calc.cause === 'VISA_REFUSED' ? 'Visa refused: the traveller chose a refund' : 'Cancelled by the traveller', initiator: null });
    });
  }

  /** After a confirmed move to a cheaper trip: the difference goes back. Safe to repeat. */
  async refundDifference(bookingId: string): Promise<string[]> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await this.bookings.lockForPayment(tx, bookingId);
      if (locked.status !== 'PAID' || !locked.moveConfirmedAt) return [];
      const booking = (await this.bookings.fileContext(bookingId, tx))!;
      const paid = await this.paidFor(tx, bookingId);
      return this.createAll(tx, { bookingId, paid, calc: this.calculate(booking, paid, 'PRICE_DIFFERENCE'), reason: 'The new trip costs less', initiator: null });
    });
  }

  // ------------------------------------------------------------ Staff (A-07, P-06)

  /**
   * Cancels a paid booking and creates its refund from the booking's own
   * schedule snapshot. Admins below the threshold approve in the same step;
   * agents only request. A zero refund still cancels the booking.
   */
  async cancelAndRefund(actor: AuthUser, bookingId: string, input: InitiateRefund): Promise<{ bookingStatus: string; refund: RefundView | null }> {
    const [refundId] = await this.prisma.$transaction(async (tx) => {
      const locked = await this.bookings.lockForPayment(tx, bookingId);
      if (!isRefundable(locked)) throw new ApiError('CONFLICT', 'Only a paid booking can be cancelled with a refund.', HttpStatus.CONFLICT, { status: locked.status });
      if (input.cause === 'OPERATOR_REJECTED' && locked.operatorDecision !== 'REJECTED') {
        throw new ApiError('CONFLICT', 'The operator has not rejected this booking.', HttpStatus.CONFLICT);
      }
      if (input.operatorCostsMinor && input.cause !== 'VISA_REFUSED') {
        throw new ApiError('VALIDATION_FAILED', 'Operator costs apply to visa refusals only.', HttpStatus.BAD_REQUEST, { fields: { operatorCostsMinor: ['Only for a refused visa'] } });
      }
      const booking = (await this.bookings.fileContext(bookingId, tx))!;
      const paid = await this.paidFor(tx, bookingId);
      const calc = this.calculate(booking, paid, input.cause, input.operatorCostsMinor ? BigInt(input.operatorCostsMinor) : undefined);
      await this.bookings.cancelPaidForRefund(tx, bookingId, `${input.cause}: ${input.note}`);
      return this.createAll(tx, { bookingId, paid, calc, reason: input.note, initiator: actor });
    });
    const booking = await this.bookings.fileContext(bookingId);
    return { bookingStatus: booking!.status, refund: refundId ? await this.view(refundId) : null };
  }

  /** Four-eyes (TRD 7.6): above the threshold, or with an operator-cost deduction, the initiator cannot approve. */
  async approve(admin: AuthUser, refundId: string, note?: string): Promise<RefundView> {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.states.lock(tx, refundId);
      if (r.status !== 'REQUESTED') throw new ApiError('CONFLICT', 'Only a requested refund can be approved.', HttpStatus.CONFLICT, { status: r.status });
      if (r.initiatedById === admin.id && this.fourEyes(r.calculation as unknown as RefundCalculation)) {
        throw new ApiError('FORBIDDEN', 'A second admin must approve this refund.', HttpStatus.FORBIDDEN);
      }
      await this.states.transition(tx, refundId, 'APPROVED', { approvedById: admin.id }, note);
    });
    return this.view(refundId);
  }

  async reject(admin: AuthUser, refundId: string, note: string): Promise<RefundView> {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.states.lock(tx, refundId);
      if (r.status !== 'REQUESTED') throw new ApiError('CONFLICT', 'Only a requested refund can be rejected.', HttpStatus.CONFLICT, { status: r.status });
      await this.states.transition(tx, refundId, 'REJECTED', { approvedById: admin.id }, note);
    });
    return this.view(refundId);
  }

  /** A failed refund goes back to APPROVED, which sends it to the provider again. */
  async retry(admin: AuthUser, refundId: string): Promise<RefundView> {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.states.lock(tx, refundId);
      if (r.status !== 'FAILED') throw new ApiError('CONFLICT', 'Only a failed refund can be retried.', HttpStatus.CONFLICT, { status: r.status });
      await this.states.transition(tx, refundId, 'APPROVED', { approvedById: admin.id }, 'Retry');
    });
    return this.view(refundId);
  }

  /** Offline payments went to the operator's bank, so their refunds are paid by transfer and recorded here. */
  async completeManually(admin: AuthUser, refundId: string, bankReference: string): Promise<RefundView> {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.states.lock(tx, refundId);
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
      if (payment.method === 'PAYSTACK') throw new ApiError('CONFLICT', 'Paystack refunds complete through Paystack.', HttpStatus.CONFLICT);
      if (r.status !== 'APPROVED') throw new ApiError('CONFLICT', 'Approve the refund first.', HttpStatus.CONFLICT, { status: r.status });
      await this.states.transition(tx, refundId, 'COMPLETED', { providerReference: bankReference }, `Paid by bank transfer ${bankReference}`);
    });
    return this.view(refundId);
  }

  /** Approves every waiting refund of a cancelled cohort that this admin may approve. */
  async approveForCohort(admin: AuthUser, cohortId: string): Promise<{ approved: number; skipped: number }> {
    const ids = await this.bookings.idsForCohort(cohortId);
    const waiting = await this.prisma.refund.findMany({ where: { bookingId: { in: ids }, status: 'REQUESTED' }, select: { id: true } });
    let approved = 0;
    for (const { id } of waiting) {
      try {
        await this.approve(admin, id, 'Approved with the cohort');
        approved++;
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'FORBIDDEN')) throw err;
      }
    }
    return { approved, skipped: waiting.length - approved };
  }

  async list(filter: { status?: RefundStatus; bookingId?: string }): Promise<RefundView[]> {
    const rows = await this.prisma.refund.findMany({
      where: { ...(filter.status ? { status: filter.status } : {}), ...(filter.bookingId ? { bookingId: filter.bookingId } : {}) },
      include: viewInclude,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return this.views(rows);
  }

  async listForTraveller(userId: string, bookingId: string): Promise<TravellerRefundView[]> {
    const booking = await this.bookings.fileContext(bookingId);
    if (!booking || !mayAct(booking, userId)) throw ApiError.notFound('Booking not found.');
    const rows = await this.prisma.refund.findMany({ where: { bookingId, status: { not: 'REJECTED' } }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({
      id: r.id,
      amount: toMoney(r.amountMinor, 'NGN'),
      status: r.status as RefundStatus,
      explanation: (r.calculation as unknown as RefundCalculation).explanation ?? r.reason,
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt?.toISOString() ?? null,
    }));
  }

  // ------------------------------------------------------------ Worker

  /**
   * TRD 5.2: cohort.cancelled. Cancels every active booking. Travellers who have paid choose
   * another trip or a full refund (see refundUnanswered). Idempotent: bookings already cancelled and refunds
   * already created are skipped, so a redelivered event changes nothing.
   */
  async handleCohortCancelled(cohortId: string, actorId: string | null): Promise<{ cancelled: number; refunds: number }> {
    const initiator = actorId ? await this.prisma.user.findUnique({ where: { id: actorId }, select: { id: true, role: true } }) : null;
    let cancelled = 0;
    let refunds = 0;
    for (const bookingId of await this.bookings.idsForCohort(cohortId)) {
      await this.prisma.$transaction(async (tx) => {
        const paid = await this.paidFor(tx, bookingId, false);
        const before = await this.bookings.cancelForCohort(tx, bookingId, paid.length > 0);
        const after = await this.bookings.lockForPayment(tx, bookingId);
        if (before === 'PENDING_APPROVAL' || before === 'HELD' || before === 'PAID') cancelled++;
        if (after.status === 'TRANSFERRED') return; // waiting for their choice, or the seat and everything paid for it is in another cohort
        if (!paid.length) return;
        const existing = await tx.refund.findMany({ where: { bookingId, status: { in: [...LIVE_REFUND_STATUSES] } } });
        if (existing.some((r) => (r.calculation as unknown as RefundCalculation).cause === 'COHORT_CANCELLED')) return;
        const booking = (await this.bookings.fileContext(bookingId, tx))!;
        const calc = this.calculate(booking, paid, 'COHORT_CANCELLED');
        if (calc.amountMinor === '0') return;
        await this.createAll(tx, { bookingId, paid, calc, reason: 'Cohort cancelled', initiator: initiator ? { id: initiator.id, role: initiator.role } : null });
        refunds++;
      });
    }
    if (refunds) this.logger.log({ cohortId, cancelled, refunds }, 'Cohort cancellation processed');
    return { cancelled, refunds };
  }

  /** Nobody waits forever for their money: a cancelled trip with no choice made in time is refunded in full. */
  async refundUnanswered(now = new Date()): Promise<number> {
    let refunded = 0;
    for (const bookingId of await this.bookings.choicesOverdue(now)) {
      await this.prisma.$transaction(async (tx) => {
        const locked = await this.bookings.lockForPayment(tx, bookingId);
        if (locked.status !== 'TRANSFERRED' || locked.transferredToId || !locked.choiceDueAt || locked.choiceDueAt >= now) return;
        const booking = (await this.bookings.fileContext(bookingId, tx))!;
        const paid = await this.paidFor(tx, bookingId);
        await this.bookings.cancelPaidForRefund(tx, bookingId, 'COHORT_CANCELLED');
        await this.createAll(tx, { bookingId, paid, calc: this.calculate(booking, paid, 'COHORT_CANCELLED'), reason: 'Cohort cancelled, no choice made in time', initiator: null });
        refunded++;
      });
    }
    return refunded;
  }

  /**
   * TRD 7.6 step 4. Before calling the provider, looks for a refund carrying our
   * note, so a crash after a successful call cannot refund twice.
   */
  async execute(refundId: string): Promise<'PROCESSING' | 'COMPLETED' | 'FAILED' | 'SKIPPED' | 'MANUAL'> {
    // Distributed lease prevents two concurrent worker executions from both calling Paystack.refund().
    const lockKey = `refund:exec:${refundId}`;
    const leased = await this.redis.set(lockKey, '1', 'EX', 120, 'NX');
    if (leased !== 'OK') return 'SKIPPED';

    try {
      const r = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true, booking: { select: { reference: true } } } });
      if (!r || r.status !== 'APPROVED') return 'SKIPPED';
      if (r.payment.method !== 'PAYSTACK' || !r.payment.providerReference) return 'MANUAL';

      let pr: ProviderRefund;
      try {
        const note = refundNote(r.id);
        pr =
          (await this.provider.listRefunds(r.payment.providerReference)).find((x) => x.merchantNote === note) ??
          (await this.provider.refund({ transactionReference: r.payment.providerReference, amountMinor: r.amountMinor, merchantNote: note, customerNote: `Hajjly refund for booking ${r.booking.reference}` }));
      } catch (err) {
        // A 4xx will not succeed on retry (already reversed, amount too high): fail now. Anything else is retried.
        if (err instanceof ProviderError && err.status && err.status >= 400 && err.status < 500) {
          await this.fail(refundId, err.message);
          return 'FAILED';
        }
        throw err;
      }

      return this.prisma.$transaction(async (tx) => {
        const locked = await this.states.lock(tx, refundId);
        if (locked.status !== 'APPROVED') return 'SKIPPED';
        await this.states.transition(tx, refundId, 'PROCESSING', { providerReference: pr.id });
        return this.apply(tx, refundId, pr);
      });
    } finally {
      await this.redis.del(lockKey).catch(() => undefined);
    }
  }

  /** Called when execution failed on every attempt, or the provider refused it. Alerts admin (AC8). */
  async fail(refundId: string, error: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const r = await this.states.lock(tx, refundId);
      if (r.status !== 'APPROVED' && r.status !== 'PROCESSING') return;
      await this.states.transition(tx, refundId, 'FAILED', {}, error.slice(0, 300));
    });
    this.logger.error({ alert: 'REFUND_FAILED', refundId, error }, 'Refund failed: admin action needed');
  }

  /** Refund webhooks are hints: find our refund, then ask the provider for its real status. */
  async applyWebhook(event: Extract<WebhookEvent, { type: 'REFUND' }>): Promise<string> {
    const byNote = event.merchantNote?.match(NOTE_PATTERN)?.[1];
    let refund = byNote ? await this.prisma.refund.findUnique({ where: { id: byNote } }) : null;
    refund ??= event.refundId ? await this.prisma.refund.findFirst({ where: { providerReference: event.refundId } }) : null;
    if (!refund && event.reference) {
      const candidates = await this.prisma.refund.findMany({ where: { status: 'PROCESSING', payment: { providerReference: event.reference } } });
      if (candidates.length === 1) refund = candidates[0]!;
    }
    if (!refund) {
      this.logger.warn({ alert: 'UNKNOWN_REFUND', reference: event.reference, refundId: event.refundId }, 'Refund webhook for a refund we do not know');
      return 'UNKNOWN';
    }
    return this.sync(refund.id);
  }

  /** Reads the provider's status for a PROCESSING refund and applies it. */
  async sync(refundId: string): Promise<string> {
    const r = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true } });
    if (!r || r.status !== 'PROCESSING') return r?.status ?? 'UNKNOWN';
    const pr = r.providerReference
      ? await this.provider.getRefund(r.providerReference)
      : (await this.provider.listRefunds(r.payment.providerReference!)).find((x) => x.merchantNote === refundNote(r.id));
    if (!pr) return r.status;
    return this.prisma.$transaction((tx) => this.apply(tx, refundId, pr));
  }

  /** Every 15 minutes: PROCESSING refunds older than 30 minutes are checked, in case a webhook was missed. */
  async checkStaleRefunds(now = new Date()): Promise<{ checked: number; settled: number }> {
    const stale = await this.prisma.refund.findMany({ where: { status: 'PROCESSING', updatedAt: { lt: new Date(now.getTime() - STALE_REFUND_MS) } }, take: 200 });
    let settled = 0;
    for (const r of stale) {
      try {
        const status = await this.sync(r.id);
        if (status === 'COMPLETED' || status === 'FAILED') settled++;
      } catch (err) {
        this.logger.warn({ err: String(err), refundId: r.id }, 'Stale refund check failed for one refund');
      }
    }
    return { checked: stale.length, settled };
  }

  // ------------------------------------------------------------ Helpers

  private async apply(tx: Tx, refundId: string, pr: ProviderRefund): Promise<'PROCESSING' | 'COMPLETED' | 'FAILED'> {
    const r = await this.states.lock(tx, refundId);
    if (r.status !== 'PROCESSING') return r.status as 'COMPLETED' | 'FAILED';
    if (pr.amountMinor !== r.amountMinor) {
      this.logger.error({ alert: 'REFUND_AMOUNT_MISMATCH', refundId, expected: r.amountMinor.toString(), actual: pr.amountMinor.toString() }, 'Provider refund amount differs');
      return 'PROCESSING'; // a person and reconciliation look at it; never settled automatically
    }
    if (pr.status === 'processed') {
      await this.states.transition(tx, refundId, 'COMPLETED');
      return 'COMPLETED';
    }
    if (pr.status === 'failed') {
      await this.states.transition(tx, refundId, 'FAILED', {}, 'Provider reported the refund failed');
      this.logger.error({ alert: 'REFUND_FAILED', refundId }, 'Refund failed at the provider: admin action needed');
      return 'FAILED';
    }
    return 'PROCESSING';
  }

  /**
   * One refund per payment, because the provider refunds a payment, not a booking (see allocate).
   * Each carries the whole calculation, so the approval threshold looks at the full amount and cannot be split away.
   */
  private async createAll(tx: Tx, i: { bookingId: string; paid: PaidPart[]; calc: RefundCalculation; reason: string; initiator: Pick<AuthUser, 'id' | 'role'> | null }): Promise<string[]> {
    const total = BigInt(i.calc.amountMinor);
    if (total === 0n) {
      if (i.calc.cause !== 'PRICE_DIFFERENCE') await this.audit.record(tx, { action: 'REFUND_NOT_DUE', entityType: 'Booking', entityId: i.bookingId, after: { calculation: i.calc } });
      return [];
    }
    const ids: string[] = [];
    let left = total;
    const shares = allocate(i.paid, total);
    for (const { payment } of i.paid) {
      const amount = shares.get(payment.id) ?? 0n;
      if (amount <= 0n) continue;
      left -= amount;
      const refund = await tx.refund.create({
        data: { bookingId: i.bookingId, paymentId: payment.id, amountMinor: amount, reason: i.reason, calculation: i.calc as unknown as Prisma.InputJsonValue, initiatedById: i.initiator?.id ?? null },
      });
      ids.push(refund.id);
      await this.audit.record(tx, { action: 'REFUND_REQUESTED', entityType: 'Refund', entityId: refund.id, after: { bookingId: i.bookingId, amountMinor: amount, cause: i.calc.cause, reason: i.reason } });
      // Below the threshold an admin's own action counts as approval; agents and the system never self-approve.
      if (i.initiator?.role === 'ADMIN' && !this.fourEyes(i.calc)) {
        await this.states.transition(tx, refund.id, 'APPROVED', { approvedById: i.initiator.id }, 'Approved by the initiating admin (below the threshold)');
      }
    }
    if (left > 0n) throw new ApiError('CONFLICT', 'The payments do not cover this refund.', HttpStatus.CONFLICT);
    // One notice for the whole amount, however many payments it goes back to.
    await this.outbox.write(tx, { eventType: 'refund.requested', aggregateType: 'Refund', aggregateId: ids[0]!, payload: { refundId: ids[0], refundIds: ids, bookingId: i.bookingId, amountMinor: i.calc.amountMinor, cause: i.calc.cause } });
    return ids;
  }

  private fourEyes(calc: RefundCalculation): boolean {
    const deduction = calc.cause === 'VISA_REFUSED' && BigInt(calc.operatorCostsMinor ?? '0') > 0n;
    return BigInt(calc.amountMinor) > this.config.REFUND_APPROVAL_THRESHOLD_MINOR || deduction;
  }

  private calculate(b: BookingFileContext, paid: PaidPart[], cause: RefundCause, operatorCostsMinor?: bigint, at = new Date()): RefundCalculation {
    return calculateRefund({
      cause,
      schedule: b.refundScheduleSnapshot as unknown as RefundRule[],
      packagePriceMinor: b.packagePriceMinor,
      serviceFeeMinor: b.serviceFeeMinor,
      paidMinor: paid.reduce((a, p) => a + p.payment.amountMinor, 0n),
      alreadyRefundedMinor: paid.reduce((a, p) => a + p.refundedMinor, 0n),
      departureDate: b.cohort.departureDate.toISOString().slice(0, 10),
      at,
      operatorCostsMinor: cause === 'VISA_REFUSED' ? operatorCostsMinor : undefined,
      spentMinor: b.spentMinor,
    });
  }

  /** Every successful payment for this seat, including those made before a move, with what already went back. Latest first. */
  private async paidFor(db: Tx | PrismaService, bookingId: string, required = true): Promise<PaidPart[]> {
    const payments = await db.payment.findMany({
      where: { bookingId: { in: await this.bookings.chain(db, bookingId) }, status: 'SUCCESS' },
      include: { refunds: { where: { status: { in: [...LIVE_REFUND_STATUSES] } }, select: { amountMinor: true } } },
      orderBy: { paidAt: 'desc' },
    });
    if (required && !payments.length) throw new ApiError('CONFLICT', 'This booking has no successful payment to refund.', HttpStatus.CONFLICT);
    return payments.map(({ refunds, ...payment }) => ({ payment, refundedMinor: refunds.reduce((a, r) => a + r.amountMinor, 0n) }));
  }

  private async view(refundId: string): Promise<RefundView> {
    const row = await this.prisma.refund.findUniqueOrThrow({ where: { id: refundId }, include: viewInclude });
    return (await this.views([row]))[0]!;
  }

  private async views(rows: RefundRow[]): Promise<RefundView[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.initiatedById, r.approvedById]).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, role: true } }) : [];
    const name = (id: string | null) => {
      if (!id) return null;
      const u = users.find((x) => x.id === id);
      return u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.role : 'Unknown';
    };
    return rows.map((r) => {
      const calc = r.calculation as unknown as RefundCalculation;
      return {
        id: r.id,
        bookingId: r.bookingId,
        bookingReference: r.booking.reference,
        traveller: { id: r.booking.userId, name: [r.booking.user.firstName, r.booking.user.lastName].filter(Boolean).join(' ') || '(no name)' },
        cohortTitle: r.booking.cohort.title,
        amount: toMoney(r.amountMinor, 'NGN'),
        status: r.status as RefundStatus,
        cause: calc.cause ?? 'PAYMENT_ISSUE',
        reason: r.reason,
        calculation: calc,
        initiatedBy: r.initiatedById ? name(r.initiatedById) : 'Hajjly (automatic)',
        approvedBy: name(r.approvedById),
        needsSecondApproval: r.status === 'REQUESTED' && !!r.initiatedById && this.fourEyes(calc),
        providerReference: r.providerReference,
        paidOffline: r.payment.method !== 'PAYSTACK',
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
      };
    });
  }
}
