import { HttpStatus, Injectable } from '@nestjs/common';
import type { Booking, Instalment, Prisma } from '@prisma/client';
import { planFor, toMoney, type PlanChoice, type TimeRequestView } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { PlatformRulesService } from '../../platform/rules/platform-rules.service';
import { mayAct } from './access';
import { BookingStateMachine } from './booking.state-machine';
import { PausesService } from './pauses.service';
import { addDays, endOfLagosDay, lagosDate, lagosDaysUntil } from './dates';

/** Reminders go out this many days before a payment. */
export const REMINDER_DAYS = [7, 3, 1] as const;
/** The most staff can stretch a date past the batch's final payment date. */
const MAX_GRACE_DAYS = 14;
/** Kobo amounts split into whole naira. */
const NAIRA = 100;

type PaidPart = Pick<Instalment, 'amountMinor' | 'hajjlyFeeMinor' | 'paidAt'>;

/** What has been paid towards a seat, with what moved over. Bookings from before instalments were paid in full. */
export function paidTowards(b: Pick<Booking, 'carriedMinor' | 'carriedFeeMinor' | 'totalMinor' | 'serviceFeeMinor' | 'paidAt'>, parts: PaidPart[]): { amount: bigint; fee: bigint } {
  if (!parts.length && b.paidAt && b.carriedMinor === 0n) return { amount: b.totalMinor, fee: b.serviceFeeMinor };
  const paid = parts.filter((p) => p.paidAt);
  return { amount: paid.reduce((a, p) => a + p.amountMinor, b.carriedMinor), fee: paid.reduce((a, p) => a + p.hajjlyFeeMinor, b.carriedFeeMinor) };
}

/** Payment dates for a booked seat: choosing them, paying them off, reminders and more time. */
@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly states: BookingStateMachine,
    private readonly pauses: PausesService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly platformRules: PlatformRulesService,
  ) {}

  /** Replaces the unpaid dates with a new choice for what is left. The first date can be a moment (a hold's end). */
  async set(tx: Tx, b: Booking, choice: PlanChoice, opts: { start: string; firstDueAt?: Date; deadline: Date }): Promise<Instalment[]> {
    const rules = await this.platformRules.get();
    if ('payments' in choice && choice.payments > rules.maxInstalments) {
      throw new ApiError('VALIDATION_FAILED', `You can split a seat into at most ${rules.maxInstalments} payments.`, HttpStatus.BAD_REQUEST, { fields: { plan: [`Maximum ${rules.maxInstalments} payments allowed.`] } });
    }
    const kept = await tx.instalment.findMany({ where: { bookingId: b.id, paidAt: { not: null } } });
    await tx.instalment.deleteMany({ where: { bookingId: b.id, paidAt: null } });
    const paid = paidTowards(b, kept);
    const left = b.totalMinor - paid.amount;
    if (left <= 0n) return [];
    const end = lagosDate(opts.deadline);
    const dates = planFor(Number(left), choice, opts.start > end ? end : opts.start, end, NAIRA);
    if (dates.some((d) => d.amount <= 0)) throw new ApiError('VALIDATION_FAILED', 'That is too many payments for what is left.', HttpStatus.BAD_REQUEST, { fields: { plan: ['Choose fewer payments.'] } });

    const feeLeft = b.serviceFeeMinor > paid.fee ? b.serviceFeeMinor - paid.fee : 0n;
    const fee = feeLeft > left ? left : feeLeft;
    let feeUsed = 0n;
    const from = kept.reduce((a, k) => Math.max(a, k.sequence), 0);
    const rows = dates.map((d, i) => {
      const last = i === dates.length - 1;
      const share = last ? fee - feeUsed : (fee * BigInt(d.amount)) / left;
      feeUsed += share;
      const due = i === 0 && opts.firstDueAt ? opts.firstDueAt : endOfLagosDay(d.date);
      return { bookingId: b.id, sequence: from + i + 1, dueAt: due > opts.deadline ? opts.deadline : due, amountMinor: BigInt(d.amount), hajjlyFeeMinor: share };
    });
    await tx.instalment.createMany({ data: rows });
    await this.audit.record(tx, { action: 'PLAN_CHOSEN', entityType: 'Booking', entityId: b.id, after: { payments: rows.length, lastDueAt: rows.at(-1)!.dueAt, leftMinor: left } });
    return this.of(tx, b.id);
  }

  of(db: Tx | PrismaService, bookingId: string): Promise<Instalment[]> {
    return db.instalment.findMany({ where: { bookingId }, orderBy: { sequence: 'asc' } });
  }

  /**
   * Puts a payment towards the unpaid dates, earliest first, and returns what does not fit
   * (the caller refunds it). An amount that no longer matches a date, because the plan changed
   * while the checkout was open, still counts: the difference moves to a later date.
   */
  async settle(tx: Tx, b: Booking, payment: { id: string; amountMinor: bigint; instalmentId?: string }, paidAt: Date): Promise<bigint> {
    let money = payment.amountMinor;
    const inOrder = (await this.of(tx, b.id)).filter((i) => !i.paidAt);
    // A payment link is for one date, which may not be the next one.
    const unpaid = [...inOrder.filter((i) => i.id === payment.instalmentId), ...inOrder.filter((i) => i.id !== payment.instalmentId)];
    let sequence = inOrder.at(-1)?.sequence ?? 0;
    for (let n = 0; n < unpaid.length && money > 0n; n++) {
      const i = unpaid[n]!;
      if (money >= i.amountMinor) {
        await tx.instalment.update({ where: { id: i.id }, data: { paidAt, paymentId: payment.id } });
        money -= i.amountMinor;
        continue;
      }
      const fee = (i.hajjlyFeeMinor * money) / i.amountMinor;
      const rest = { amountMinor: i.amountMinor - money, hajjlyFeeMinor: i.hajjlyFeeMinor - fee };
      await tx.instalment.update({ where: { id: i.id }, data: { amountMinor: money, hajjlyFeeMinor: fee, paidAt, paymentId: payment.id } });
      const next = unpaid[n + 1];
      if (next) {
        await tx.instalment.update({ where: { id: next.id }, data: { amountMinor: { increment: rest.amountMinor }, hajjlyFeeMinor: { increment: rest.hajjlyFeeMinor } } });
      } else {
        const { paymentDeadline } = await tx.cohort.findUniqueOrThrow({ where: { id: b.cohortId }, select: { paymentDeadline: true } });
        await tx.instalment.create({ data: { bookingId: b.id, sequence: ++sequence, dueAt: paymentDeadline > i.dueAt ? paymentDeadline : i.dueAt, ...rest } });
      }
      money = 0n;
    }
    if (money < payment.amountMinor && !(await tx.instalment.count({ where: { bookingId: b.id, paidAt: null } }))) {
      await tx.booking.update({ where: { id: b.id }, data: { fullyPaidAt: paidAt } });
    }
    return money;
  }

  // ------------------------------------------------------------ More time

  /** Before the date only, once per payment. The date stands until staff answer. */
  async requestTime(userId: string, bookingId: string, input: { reason: string; payBy: string }, now = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const b = await this.states.lock(tx, bookingId);
      if (!mayAct(b, userId)) throw ApiError.notFound('Booking not found.');
      const next = (await this.of(tx, bookingId)).find((i) => !i.paidAt);
      if (b.status !== 'PAID' || !next) throw new ApiError('CONFLICT', 'There is no payment to move.', HttpStatus.CONFLICT);
      if (next.dueAt <= now) throw new ApiError('CONFLICT', 'The payment date has passed, so we can’t change it now.', HttpStatus.CONFLICT);
      if (await tx.timeRequest.count({ where: { instalmentId: next.id } })) throw new ApiError('CONFLICT', 'You have already asked about this payment.', HttpStatus.CONFLICT);
      const { cohort } = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { cohort: { select: { paymentDeadline: true, departureDate: true } } } });
      const grace = addDays(lagosDate(cohort.paymentDeadline), MAX_GRACE_DAYS);
      const beforeTrip = addDays(cohort.departureDate.toISOString().slice(0, 10), -1);
      const latest = grace < beforeTrip ? grace : beforeTrip;
      if (input.payBy <= lagosDate(next.dueAt) || input.payBy > latest) {
        throw new ApiError('VALIDATION_FAILED', 'Choose a later date that still leaves time to plan the trip.', HttpStatus.BAD_REQUEST, { fields: { payBy: [`Choose a date after ${lagosDate(next.dueAt)} and no later than ${latest}.`] } });
      }
      const r = await tx.timeRequest.create({ data: { bookingId, instalmentId: next.id, reason: input.reason, dueAt: next.dueAt, payBy: endOfLagosDay(input.payBy) } });
      await this.audit.record(tx, { action: 'MORE_TIME_REQUESTED', entityType: 'Booking', entityId: bookingId, after: { requestId: r.id, payBy: input.payBy } });
      await this.outbox.write(tx, { eventType: 'time_request.created', aggregateType: 'TimeRequest', aggregateId: r.id, payload: { requestId: r.id, bookingId } });
    });
  }

  async decideTime(staffId: string, requestId: string, approve: boolean, note?: string, now = new Date()): Promise<TimeRequestView> {
    await this.prisma.$transaction(async (tx) => {
      const found = await tx.timeRequest.findUnique({ where: { id: requestId } });
      if (!found) throw ApiError.notFound('Request not found.');
      const b = await this.states.lock(tx, found.bookingId);
      const r = await tx.timeRequest.findUniqueOrThrow({ where: { id: requestId } });
      if (r.decidedAt) throw new ApiError('CONFLICT', 'This request was already answered.', HttpStatus.CONFLICT);
      const part = await tx.instalment.findUnique({ where: { id: r.instalmentId } });
      if (approve && (b.status !== 'PAID' || !part || part.paidAt || r.payBy <= now)) throw new ApiError('CONFLICT', 'This payment can no longer be moved.', HttpStatus.CONFLICT);
      await tx.timeRequest.update({ where: { id: requestId }, data: { approved: approve, note: note || null, decidedById: staffId, decidedAt: now } });
      if (approve) await tx.instalment.update({ where: { id: r.instalmentId }, data: { dueAt: r.payBy > part!.dueAt ? r.payBy : part!.dueAt, remindedDays: 99 } });
      await this.audit.record(tx, { action: approve ? 'MORE_TIME_APPROVED' : 'MORE_TIME_DECLINED', entityType: 'Booking', entityId: r.bookingId, before: { dueAt: r.dueAt }, after: { requestId, ...(approve ? { dueAt: r.payBy } : {}), note } });
      await this.outbox.write(tx, { eventType: approve ? 'time_request.approved' : 'time_request.declined', aggregateType: 'TimeRequest', aggregateId: requestId, payload: { requestId, bookingId: r.bookingId } });
    });
    return (await this.timeRequests({ id: requestId }))[0]!;
  }

  /** Unanswered first, soonest payment first. */
  async timeRequests(where: Prisma.TimeRequestWhereInput = {}): Promise<TimeRequestView[]> {
    const rows = await this.prisma.timeRequest.findMany({
      where,
      include: { booking: { include: { user: true, cohort: true, instalments: true } } },
      orderBy: [{ decidedAt: { sort: 'desc', nulls: 'first' } }, { dueAt: 'asc' }],
      take: 200,
    });
    return rows.map((r) => ({
      id: r.id,
      bookingId: r.bookingId,
      bookingReference: r.booking.reference,
      traveller: { id: r.booking.userId, name: [r.booking.user.firstName, r.booking.user.lastName].filter(Boolean).join(' ') || '(no name)' },
      cohortTitle: r.booking.cohort.title,
      amount: toMoney(r.booking.instalments.find((i) => i.id === r.instalmentId)?.amountMinor ?? 0n, r.booking.currency),
      dueDate: lagosDate(r.dueAt),
      payBy: lagosDate(r.payBy),
      finalPaymentDate: lagosDate(r.booking.cohort.paymentDeadline),
      reason: r.reason,
      status: r.decidedAt ? (r.approved ? 'APPROVED' : 'DECLINED') : 'PENDING',
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // ------------------------------------------------------------ Worker

  /** 7, 3 and 1 days before each payment. Each reminder is sent once; one that was missed is not sent late on top of the next. */
  async remind(now = new Date()): Promise<number> {
    if (await this.pauses.paused()) return 0;
    const soon = await this.prisma.instalment.findMany({
      where: { paidAt: null, dueAt: { gt: now, lt: new Date(now.getTime() + (REMINDER_DAYS[0] + 1) * 86_400_000) }, booking: { status: 'PAID' } },
      include: { booking: { select: { userId: true } } },
      orderBy: { dueAt: 'asc' },
      take: 1000,
    });
    let sent = 0;
    for (const i of soon) {
      const days = lagosDaysUntil(i.dueAt, now);
      const step = [...REMINDER_DAYS].reverse().find((d) => days <= d);
      if (!step || days < 1 || i.remindedDays <= step) continue;
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.instalment.updateMany({ where: { id: i.id, paidAt: null, dueAt: i.dueAt, remindedDays: i.remindedDays }, data: { remindedDays: step } });
        if (!claimed.count) return;
        await this.outbox.write(tx, { eventType: 'instalment.due_soon', aggregateType: 'Instalment', aggregateId: i.id, payload: { instalmentId: i.id, bookingId: i.bookingId, userId: i.booking.userId, daysLeft: days } });
        sent++;
      });
    }
    return sent;
  }
}
