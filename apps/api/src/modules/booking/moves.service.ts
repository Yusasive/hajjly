import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { Booking, Prisma } from '@prisma/client';
import { toMoney, type BookingView, type MoveOption, type PlanChoice } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { CohortSeats } from '../catalogue';
import { BookingStateMachine } from './booking.state-machine';
import { actsFor, mayAct } from './access';
import { BookingsService, canMoveFreely, snapshotOf } from './bookings.service';
import { addDays, lagosDate } from './dates';
import { PausesService } from './pauses.service';
import { paidTowards, PlansService } from './plans.service';

/** Time to make the first payment after a move: long enough for every reminder. */
const FIRST_PAYMENT_DAYS = 14;
/** A checkout opened this recently may still be paid, so the seat waits for it. */
const CHECKOUT_GRACE_MS = 3_600_000;

const cohortInclude = { batch: true, package: { include: { operator: true } } } satisfies Prisma.CohortInclude;
type Target = Prisma.CohortGetPayload<{ include: typeof cohortInclude }>;

const firstDate = (c: { paymentDeadline: Date }, now: Date) => {
  const [first, end] = [addDays(lagosDate(now), FIRST_PAYMENT_DAYS), lagosDate(c.paymentDeadline)];
  return first < end ? first : end;
};
const justMoved = (b: Booking & { instalments: { paidAt: Date | null }[] }) => b.status === 'PAID' && !!b.movedFromId && !b.moveConfirmedAt && b.operatorDecision !== 'REJECTED' && !b.instalments.some((i) => i.paidAt);
const seatGone = (err: unknown) => err instanceof ApiError && (err.code === 'COHORT_FULL' || err.code === 'COHORT_CLOSED');

/**
 * A missed payment moves the seat to the same community's next batch. If that is full, the
 * traveller picks a trip. The old booking keeps its payments and becomes TRANSFERRED; the new
 * one records how much came with it, so no money is held anywhere in between.
 */
@Injectable()
export class MovesService {
  private readonly logger = new Logger(MovesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly plans: PlansService,
    private readonly states: BookingStateMachine,
    private readonly seats: CohortSeats,
    private readonly pauses: PausesService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Traveller

  /** Trips with a seat: their community's, and any that is open to everyone. The seat they already have comes first. */
  async options(userId: string, bookingId: string, now = new Date()): Promise<MoveOption[]> {
    const b = await this.prisma.booking.findFirst({ where: { id: bookingId, ...actsFor(userId) }, include: { cohort: { include: cohortInclude }, instalments: true } });
    if (!b) throw ApiError.notFound('Booking not found.');
    this.assertCanMove(b, b.cohort.paymentDeadline);
    const open = await this.openTo(this.prisma, b, now);
    const { communityTag } = b.cohort;
    const find = (which: Prisma.CohortWhereInput) => this.prisma.cohort.findMany({ where: { AND: [open, which] }, include: cohortInclude, orderBy: { departureDate: 'asc' }, take: 30 });
    // Two lists, so a long run of open trips never pushes their own community off the page.
    const [community, everyone] = await Promise.all([find({ communityTag }), find({ access: 'OPEN', OR: [{ communityTag: null }, { communityTag: { not: communityTag } }] })]);
    const withSeat = (communityTag === null ? everyone : [...community, ...everyone]).filter((c) => c.seatsTaken < c.capacity);
    const view = (c: Target, current: boolean): MoveOption => ({
      cohortId: c.id,
      slug: c.slug,
      title: c.title,
      communityTag: c.communityTag,
      batchName: c.batch?.name ?? null,
      departureDate: c.departureDate.toISOString().slice(0, 10),
      returnDate: c.returnDate.toISOString().slice(0, 10),
      operatorName: c.package.operator.name,
      capacity: c.capacity,
      seatsLeft: Math.max(0, c.capacity - c.seatsTaken),
      total: current ? toMoney(b.totalMinor, b.currency) : toMoney(c.package.priceMinor + c.package.serviceFeeMinor, c.package.currency),
      termsVersion: current ? b.termsVersion : c.package.version,
      firstPaymentDate: firstDate(c, now),
      finalPaymentDate: lagosDate(c.paymentDeadline),
      current,
    });
    return [...(justMoved(b) ? [view(b.cohort, true)] : []), ...withSeat.map((c) => view(c, false))];
  }

  /** Confirms the seat we moved them to, or takes another one. Accepts its price, terms and dates. */
  async choose(userId: string, bookingId: string, input: { cohortId: string; termsVersion: number; plan: PlanChoice }, now = new Date()): Promise<BookingView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const b = await this.states.lock(tx, bookingId);
      if (!mayAct(b, userId)) throw ApiError.notFound('Booking not found.');
      const from = await tx.cohort.findUniqueOrThrow({ where: { id: b.cohortId } });
      const current = { ...b, instalments: await this.plans.of(tx, bookingId) };
      this.assertCanMove(current, from.paymentDeadline);

      if (justMoved(current) && b.cohortId === input.cohortId) {
        this.assertTerms(b.termsVersion, input.termsVersion);
        await this.confirm(tx, b, input.plan, now);
        return b.id;
      }
      const target = await tx.cohort.findFirst({ where: { AND: [{ id: input.cohortId }, await this.openTo(tx, b, now)], OR: [{ communityTag: from.communityTag }, { access: 'OPEN' }] }, include: cohortInclude });
      if (!target) throw new ApiError('COHORT_CLOSED', 'That trip is no longer available. Please choose another.', HttpStatus.CONFLICT);
      this.assertTerms(target.package.version, input.termsVersion);
      const moved = await this.transfer(tx, b, target, { missed: false, now });
      await this.confirm(tx, moved, input.plan, now);
      return moved.id;
    });
    return this.bookings.getForUser(userId, id);
  }

  // ------------------------------------------------------------ Worker

  /** Moves every seat whose payment date has passed. Safe to repeat. Nobody moves while payments are paused. */
  async moveOverdue(now = new Date()): Promise<number> {
    if (await this.pauses.paused()) return 0;
    const late = await this.prisma.booking.findMany({
      where: { status: 'PAID', instalments: { some: { paidAt: null, dueAt: { lt: now } } }, cohort: { status: { in: ['OPEN', 'FULL', 'CONFIRMED'] } } },
      select: { id: true },
      take: 200,
    });
    let moved = 0;
    for (const { id } of late) {
      try {
        if (await this.missed(id, now)) moved++;
      } catch (err) {
        this.logger.error({ err: String(err), bookingId: id }, 'Could not move a booking after a missed payment');
      }
    }
    return moved;
  }

  /** Nothing left to pay after a move, and no answer: the seat stands, and any difference can go back. */
  async confirmSettled(now = new Date()): Promise<number> {
    const rows = await this.prisma.booking.findMany({
      where: { status: 'PAID', movedFromId: { not: null }, moveConfirmedAt: null, fullyPaidAt: { not: null }, createdAt: { lt: new Date(now.getTime() - FIRST_PAYMENT_DAYS * 86_400_000) } },
      select: { id: true },
      take: 200,
    });
    for (const { id } of rows) {
      await this.prisma.$transaction(async (tx) => {
        const b = await this.states.lock(tx, id);
        if (b.status === 'PAID' && !b.moveConfirmedAt) await this.markConfirmed(tx, b, now, false);
      });
    }
    return rows.length;
  }

  private async missed(bookingId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const b = await this.states.lock(tx, bookingId);
      const late = (await this.plans.of(tx, bookingId)).find((i) => !i.paidAt && i.dueAt < now);
      if (b.status !== 'PAID' || !late || b.operatorDecision === 'REJECTED') return false;
      // Someone who asked for more time waits for the answer; someone who is paying now gets the chance to finish.
      if (await tx.timeRequest.count({ where: { bookingId, decidedAt: null } })) return false;
      if (await tx.payment.count({ where: { bookingId, status: 'INITIATED', createdAt: { gt: new Date(now.getTime() - CHECKOUT_GRACE_MS) } } })) return false;

      await tx.booking.update({ where: { id: bookingId }, data: { missedDueAt: late.dueAt } });
      const missed = { ...b, missedDueAt: late.dueAt };
      const from = await tx.cohort.findUniqueOrThrow({ where: { id: b.cohortId } });
      const later = await tx.cohort.findMany({
        where: { ...(await this.openTo(tx, b, now)), status: { in: ['OPEN', 'FULL'] }, communityTag: from.communityTag, departureDate: { gt: from.departureDate } },
        include: cohortInclude,
        orderBy: { departureDate: 'asc' },
        take: 20,
      });
      // Only the next batch: past that, the choice is the traveller's.
      const next = later.filter((c) => (c.batchId ? c.batchId === later[0]!.batchId : c.id === later[0]!.id));
      for (const target of next) {
        try {
          const moved = await this.transfer(tx, missed, target, { missed: true, now });
          const parts = Math.max(1, (await this.plans.of(tx, bookingId)).filter((i) => !i.paidAt).length);
          await this.plans.set(tx, moved, { payments: Math.min(parts, 10) }, { start: firstDate(target, now), deadline: target.paymentDeadline });
          await this.settledByCarry(tx, moved, now);
          return true;
        } catch (err) {
          if (!seatGone(err)) throw err;
        }
      }
      await this.states.transition(tx, bookingId, 'TRANSFERRED', { reason: 'PAYMENT_MISSED' });
      await this.outbox.write(tx, { eventType: 'booking.choose_trip', aggregateType: 'Booking', aggregateId: bookingId, payload: { bookingId, userId: b.userId } });
      return true;
    });
  }

  // ------------------------------------------------------------ Helpers

  /** Claims a seat in the new cohort first, so nobody loses one seat without getting the other. */
  private async transfer(tx: Tx, b: Booking, target: Target, opts: { missed: boolean; now: Date }): Promise<Booking> {
    await this.seats.claim(tx, target.id); // throws COHORT_FULL / COHORT_CLOSED before anything else changes
    await this.seats.markPaid(tx, target.id);
    const paid = paidTowards(b, await this.plans.of(tx, b.id));
    // Money already spent on this visa stays spent, unless it is us who cancelled the trip.
    const spent = b.cancelReason === 'COHORT_CANCELLED' ? 0n : b.visaCostMinor < paid.amount ? b.visaCostMinor : paid.amount;
    const carried = paid.amount - spent;
    const moved = await tx.booking.create({
      data: {
        reference: await this.bookings.nextReference(tx, opts.now),
        userId: b.userId,
        cohortId: target.id,
        status: 'PAID',
        ...snapshotOf(target.package),
        paidAt: b.paidAt ?? opts.now,
        movedFromId: b.id,
        // A trip they simply chose is not a missed payment, even if an earlier move was.
        missedDueAt: opts.missed || b.status !== 'PAID' || !b.moveConfirmedAt ? b.missedDueAt : null,
        carriedMinor: carried,
        carriedFeeMinor: paid.fee < carried ? paid.fee : carried,
        spentMinor: b.spentMinor + spent,
        assignedAgentId: b.assignedAgentId,
        managerId: b.managerId,
        claimEmail: b.claimEmail,
        relation: b.relation,
        keepTogether: b.keepTogether,
      },
    });
    if (b.status === 'PAID') await this.states.transition(tx, b.id, 'TRANSFERRED', { reason: opts.missed ? 'PAYMENT_MISSED' : 'TRAVELLER_CHOSE_ANOTHER_TRIP' });
    await tx.booking.update({ where: { id: b.id }, data: { transferredToId: moved.id } });
    await this.audit.record(tx, { action: 'BOOKING_MOVED', entityType: 'Booking', entityId: moved.id, before: { bookingId: b.id, cohortId: b.cohortId, totalMinor: b.totalMinor }, after: { cohortId: target.id, totalMinor: moved.totalMinor, carriedMinor: carried, visaCostMinor: spent } });
    await this.outbox.write(tx, { eventType: 'booking.moved', aggregateType: 'Booking', aggregateId: moved.id, payload: { bookingId: moved.id, fromBookingId: b.id, userId: b.userId, cohortId: target.id, missed: opts.missed } });
    return moved;
  }

  private async confirm(tx: Tx, b: Booking, plan: PlanChoice, now: Date): Promise<void> {
    const { paymentDeadline } = await tx.cohort.findUniqueOrThrow({ where: { id: b.cohortId }, select: { paymentDeadline: true } });
    await this.plans.set(tx, b, plan, { start: firstDate({ paymentDeadline }, now), deadline: paymentDeadline });
    await this.settledByCarry(tx, b, now);
    await this.markConfirmed(tx, b, now, true);
  }

  private async settledByCarry(tx: Tx, b: Booking, now: Date): Promise<void> {
    if (b.carriedMinor >= b.totalMinor && !b.fullyPaidAt) await tx.booking.update({ where: { id: b.id }, data: { fullyPaidAt: now } });
  }

  private async markConfirmed(tx: Tx, b: Booking, now: Date, byTraveller: boolean): Promise<void> {
    await tx.booking.update({ where: { id: b.id }, data: { moveConfirmedAt: now, ...(byTraveller ? { termsAcceptedAt: now } : {}) } });
    await this.audit.record(tx, { action: 'BOOKING_MOVE_CONFIRMED', entityType: 'Booking', entityId: b.id, after: { termsVersion: b.termsVersion, byTraveller } });
    await this.outbox.write(tx, { eventType: 'booking.move_confirmed', aggregateType: 'Booking', aggregateId: b.id, payload: { bookingId: b.id, userId: b.userId } });
  }

  private assertCanMove(b: Booking & { instalments: { paidAt: Date | null }[] }, paymentDeadline: Date): void {
    const choosing = b.status === 'TRANSFERRED' && !b.transferredToId;
    if (!choosing && !justMoved(b) && !canMoveFreely(b, paymentDeadline)) throw new ApiError('CONFLICT', 'This seat can’t be moved now.', HttpStatus.CONFLICT, { status: b.status });
  }

  private assertTerms(actual: number, sent: number): void {
    if (actual !== sent) throw new ApiError('TERMS_NOT_ACCEPTED', 'The price or terms have changed. Please read them again.', HttpStatus.CONFLICT, { termsVersion: actual });
  }

  /** Cohorts still taking payments that this traveller has not already been in or booked. */
  private async openTo(db: Tx | PrismaService, b: Booking, now: Date): Promise<Prisma.CohortWhereInput> {
    const seen = [b.cohortId];
    for (let id = b.movedFromId; id; ) {
      const prev: { cohortId: string; movedFromId: string | null } = await db.booking.findUniqueOrThrow({ where: { id }, select: { cohortId: true, movedFromId: true } });
      seen.push(prev.cohortId);
      id = prev.movedFromId;
    }
    const active = await db.booking.findMany({ where: { userId: b.userId, status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID'] } }, select: { cohortId: true } });
    return { status: 'OPEN', paymentDeadline: { gt: new Date(now.getTime() + 86_400_000) }, id: { notIn: [...seen, ...active.map((a) => a.cohortId)] } };
  }
}
