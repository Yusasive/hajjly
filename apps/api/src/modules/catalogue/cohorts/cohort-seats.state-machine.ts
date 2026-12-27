import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../platform/http/api-error';
import type { Tx } from '../../../platform/prisma/prisma.service';
import { CohortStateMachine } from './cohort.state-machine';

export interface ClaimedSeat {
  cohortId: string;
  seatsTaken: number;
  capacity: number;
  holdHours: number;
  paymentDeadline: Date;
}

/**
 * The only writer of Cohort.seatsTaken and seatsPaid (Architecture 5.3).
 * Booking calls these inside its own transaction, so the seat change and the
 * booking change commit together or not at all (TRD 6.1).
 */
@Injectable()
export class CohortSeats {
  constructor(private readonly cohorts: CohortStateMachine) {}

  /**
   * Atomically claims one seat. The conditional UPDATE takes the row lock, so
   * racing requests for the last seat are serialised and only one gets a row.
   */
  async claim(tx: Tx, cohortId: string): Promise<ClaimedSeat> {
    const rows = await tx.$queryRaw<{ seatsTaken: number; capacity: number; holdHours: number; paymentDeadline: Date }[]>`
      UPDATE "Cohort"
      SET "seatsTaken" = "seatsTaken" + 1, "updatedAt" = now()
      WHERE id = ${cohortId}::uuid
        AND status = 'OPEN'
        AND "seatsTaken" < capacity
        AND "paymentDeadline" > now()
      RETURNING "seatsTaken", capacity, "holdHours", "paymentDeadline"`;

    const claimed = rows[0];
    if (!claimed) throw await this.whyNotClaimable(tx, cohortId);

    if (claimed.seatsTaken >= claimed.capacity) {
      await this.cohorts.transition(tx, cohortId, 'FULL', { reason: 'Last seat taken' });
    }
    return { cohortId, ...claimed };
  }

  /** A held seat becomes a paid seat (seatsPaid + 1). The seat must already be counted in seatsTaken. */
  async markPaid(tx: Tx, cohortId: string): Promise<void> {
    const rows = await tx.$executeRaw`
      UPDATE "Cohort" SET "seatsPaid" = "seatsPaid" + 1, "updatedAt" = now()
      WHERE id = ${cohortId}::uuid AND "seatsPaid" < "seatsTaken"`;
    if (rows !== 1) throw new ApiError('CONFLICT', 'Seat counts are inconsistent for this cohort.', HttpStatus.CONFLICT);
  }

  /** Gives a seat back (expired, cancelled or declined). Reopens a FULL cohort if it is still taking bookings. */
  async release(tx: Tx, cohortId: string, opts: { wasPaid: boolean }): Promise<void> {
    const rows = await tx.$queryRaw<{ status: string; seatsTaken: number; capacity: number; open: boolean }[]>`
      UPDATE "Cohort"
      SET "seatsTaken" = GREATEST(0, "seatsTaken" - 1),
          "seatsPaid" = GREATEST(0, "seatsPaid" - ${opts.wasPaid ? 1 : 0}::int),
          "updatedAt" = now()
      WHERE id = ${cohortId}::uuid
      RETURNING status, "seatsTaken", capacity, ("paymentDeadline" > now()) AS open`;
    const row = rows[0];
    if (!row) throw ApiError.notFound('Cohort not found.');
    if (row.status === 'FULL' && row.seatsTaken < row.capacity && row.open) {
      await this.cohorts.transition(tx, cohortId, 'OPEN', { reason: 'Seat released' });
    }
  }

  private async whyNotClaimable(tx: Tx, cohortId: string): Promise<ApiError> {
    const c = await tx.cohort.findUnique({ where: { id: cohortId }, select: { status: true, seatsTaken: true, capacity: true, paymentDeadline: true } });
    if (!c || c.status === 'DRAFT') return ApiError.notFound('Cohort not found.');
    if (c.status === 'FULL' || c.seatsTaken >= c.capacity) {
      return new ApiError('COHORT_FULL', 'This cohort has no seats left.', HttpStatus.CONFLICT);
    }
    return new ApiError('COHORT_CLOSED', 'This cohort is no longer taking bookings.', HttpStatus.CONFLICT, { status: c.status, paymentDeadline: c.paymentDeadline.toISOString() });
  }
}
