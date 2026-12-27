import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Booking } from '@prisma/client';
import type { BookingView, WaitingCount } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { ApplicationStateMachine } from './application.state-machine';
import { BookingStateMachine } from './booking.state-machine';
import { BookingsService, snapshotOf } from './bookings.service';
import { PausesService } from './pauses.service';
import { inLine } from './waiting';

/**
 * A full trip keeps a list of people who are already welcome on it. A seat that comes free is
 * held for whoever has waited longest, like any other hold; if they let it go, it passes on.
 */
@Injectable()
export class WaitingListService {
  private readonly logger = new Logger(WaitingListService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly states: BookingStateMachine,
    private readonly applications: ApplicationStateMachine,
    private readonly pauses: PausesService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async count(cohortId: string): Promise<WaitingCount> {
    return { waiting: await this.prisma.booking.count({ where: { cohortId, ...inLine } }) };
  }

  /** For trips open to everyone. Community trips are applied to first; an accepted application joins by itself when the trip is full. */
  async join(userId: string, cohortId: string, now = new Date()): Promise<BookingView> {
    await this.bookings.assertReadyToBook(userId);
    const cohort = await this.prisma.cohort.findUnique({ where: { id: cohortId }, include: { package: true } });
    if (!cohort || cohort.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    if (cohort.access !== 'OPEN') throw new ApiError('CONFLICT', 'This cohort takes a short application first.', HttpStatus.CONFLICT);
    if (!['OPEN', 'FULL'].includes(cohort.status) || cohort.paymentDeadline <= now) throw new ApiError('COHORT_CLOSED', 'This cohort is no longer taking bookings.', HttpStatus.CONFLICT);
    if (cohort.status === 'OPEN' && !(await this.count(cohortId)).waiting) throw new ApiError('CONFLICT', 'There’s a seat free right now. Reserve it instead.', HttpStatus.CONFLICT);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const b = await tx.booking.create({ data: { reference: await this.bookings.nextReference(tx, now), userId, cohortId, status: 'PENDING_APPROVAL', waitingSince: now, ...snapshotOf(cohort.package) } });
        await this.audit.record(tx, { action: 'WAITING_LIST_JOINED', entityType: 'Booking', entityId: b.id, after: { cohortId } });
        await this.outbox.write(tx, { eventType: 'waitlist.joined', aggregateType: 'Booking', aggregateId: b.id, payload: { bookingId: b.id, userId } });
        return b.id;
      });
      return await this.bookings.getForUser(userId, id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw await this.bookings.alreadyBooked(userId, cohortId);
      throw err;
    }
  }

  // ------------------------------------------------------------ Worker

  /** Holds each free seat for the next person, and lets people go from trips that have closed. Safe to repeat. */
  async sweep(now = new Date()): Promise<{ offered: number; closed: number }> {
    if (await this.pauses.paused()) return { offered: 0, closed: 0 };
    const waiting = await this.prisma.booking.findMany({
      where: inLine,
      select: { id: true, cohortId: true, cohort: { select: { status: true, paymentDeadline: true, seatsTaken: true, capacity: true } } },
      orderBy: [{ waitingSince: 'asc' }, { id: 'asc' }],
      take: 1000,
    });
    let offered = 0;
    let closed = 0;
    const full = new Set<string>();
    for (const w of waiting) {
      const c = w.cohort;
      try {
        if (!['OPEN', 'FULL'].includes(c.status) || c.paymentDeadline <= now) {
          if (await this.act(w.id, (tx, b) => this.letGo(tx, b))) closed++;
        } else if (c.status === 'OPEN' && c.seatsTaken < c.capacity && !full.has(w.cohortId)) {
          if (await this.act(w.id, (tx, b) => this.offer(tx, b, now))) offered++;
        }
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'COHORT_FULL' || err.code === 'COHORT_CLOSED')) full.add(w.cohortId);
        else this.logger.error({ err: String(err), bookingId: w.id }, 'Waiting list step failed for one booking');
      }
    }
    return { offered, closed };
  }

  private act(id: string, step: (tx: Tx, b: Booking) => Promise<void>): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const b = await this.states.lock(tx, id);
      if (b.status !== 'PENDING_APPROVAL' || !b.waitingSince) return false; // left the list meanwhile
      await step(tx, b);
      return true;
    });
  }

  /** Price and terms are copied again: they pay what the trip costs now. */
  private async offer(tx: Tx, b: Booking, now: Date): Promise<void> {
    const { package: pkg } = await tx.cohort.findUniqueOrThrow({ where: { id: b.cohortId }, include: { package: true } });
    await tx.booking.update({ where: { id: b.id }, data: snapshotOf(pkg) });
    await this.states.transition(tx, b.id, 'HELD', { now });
    if (b.applicationId) await this.applications.transition(tx, b.applicationId, 'APPROVED', { note: 'A seat came up on the waiting list' });
    else await this.outbox.write(tx, { eventType: 'waitlist.seat_offered', aggregateType: 'Booking', aggregateId: b.id, payload: { bookingId: b.id, userId: b.userId } });
  }

  private async letGo(tx: Tx, b: Booking): Promise<void> {
    if (b.applicationId) await this.applications.transition(tx, b.applicationId, 'DECLINED', { note: 'The trip closed before a seat came up.' });
    await this.states.transition(tx, b.id, 'CANCELLED', { reason: 'WAITLIST_CLOSED' });
  }
}
