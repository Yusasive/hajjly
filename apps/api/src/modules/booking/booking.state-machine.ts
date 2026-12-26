import { HttpStatus, Injectable } from '@nestjs/common';
import type { Booking } from '@prisma/client';
import type { BookingStatus } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';
import { CohortSeats } from '../catalogue';

/** TRD 5.1. Creation (none -> HELD / PENDING_APPROVAL) happens in BookingsService. */
export const BOOKING_TRANSITIONS = new Transitions<BookingStatus>('Booking', {
  PENDING_APPROVAL: ['HELD', 'CANCELLED'],
  HELD: ['PAID', 'EXPIRED', 'CANCELLED'],
  PAID: ['CANCELLED', 'TRANSFERRED'],
  // TRD 6.3: a payment that lands just after expiry re-claims a seat if one is free; otherwise the booking is cancelled and refunded.
  EXPIRED: ['PAID', 'CANCELLED'],
  CANCELLED: [],
  // Only while the traveller has not picked a new trip (guarded in transition).
  TRANSFERRED: ['CANCELLED'],
});

/** Hold ends at holdHours from now, but never after the cohort's payment deadline (TRD 6.1). */
export function holdExpiry(now: Date, holdHours: number, paymentDeadline: Date): Date {
  const byHours = new Date(now.getTime() + holdHours * 3_600_000);
  return byHours < paymentDeadline ? byHours : paymentDeadline;
}

/**
 * The only place a booking's status changes. Seat effects (TRD 5.1 table) are
 * applied here, in the same transaction, through CohortSeats.
 */
@Injectable()
export class BookingStateMachine {
  constructor(
    private readonly seats: CohortSeats,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** Locks and returns the booking. Callers that branch on status must read it through this. */
  async lock(tx: Tx, bookingId: string): Promise<Booking> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Booking" WHERE id = ${bookingId}::uuid FOR UPDATE`;
    if (!rows.length) throw ApiError.notFound('Booking not found.');
    return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
  }

  async transition(tx: Tx, bookingId: string, to: BookingStatus, opts: { reason?: string; now?: Date; paidAt?: Date } = {}): Promise<Booking> {
    const booking = await this.lock(tx, bookingId);
    const from = booking.status as BookingStatus;
    BOOKING_TRANSITIONS.assert(from, to);
    if (from === 'TRANSFERRED' && booking.transferredToId) throw new ApiError('INVALID_TRANSITION', 'This booking was replaced by another one.', HttpStatus.CONFLICT, { from, to });
    const now = opts.now ?? new Date();

    let holdExpiresAt: Date | undefined;
    if (to === 'HELD') {
      const seat = await this.seats.claim(tx, booking.cohortId); // throws COHORT_FULL / COHORT_CLOSED
      holdExpiresAt = holdExpiry(now, seat.holdHours, seat.paymentDeadline);
    } else if (from === 'HELD' && (to === 'EXPIRED' || to === 'CANCELLED')) {
      await this.seats.release(tx, booking.cohortId, { wasPaid: false });
    } else if (to === 'PAID') {
      if (from === 'EXPIRED') await this.seats.claim(tx, booking.cohortId); // throws COHORT_FULL / COHORT_CLOSED
      await this.seats.markPaid(tx, booking.cohortId);
    } else if (from === 'PAID' && (to === 'CANCELLED' || to === 'TRANSFERRED')) {
      await this.seats.release(tx, booking.cohortId, { wasPaid: true });
    }

    const updated = await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: to,
        ...(holdExpiresAt ? { holdExpiresAt } : {}),
        ...(to === 'CANCELLED' ? { cancelledAt: now, cancelReason: opts.reason ?? null } : {}),
        ...(to === 'PAID' ? { paidAt: opts.paidAt ?? now } : {}),
      },
    });

    await this.audit.record(tx, { action: `BOOKING_${to}`, entityType: 'Booking', entityId: bookingId, before: { status: from }, after: { status: to, reason: opts.reason, holdExpiresAt } });
    await this.outbox.write(tx, {
      eventType: `booking.${to.toLowerCase()}`,
      aggregateType: 'Booking',
      aggregateId: bookingId,
      payload: { bookingId, userId: booking.userId, cohortId: booking.cohortId, from, to, reason: opts.reason, holdExpiresAt: updated.holdExpiresAt?.toISOString() ?? null },
    });
    return updated;
  }
}
