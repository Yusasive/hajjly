import type { Prisma } from '@prisma/client';
import type { Tx } from '../../platform/prisma/prisma.service';

/** On a full trip's waiting list: accepted, and waiting only for a seat. */
export const inLine = { status: 'PENDING_APPROVAL', waitingSince: { not: null } } satisfies Prisma.BookingWhereInput;

/** Is anyone ahead of this booking (or of a newcomer) for the next seat? */
export const someoneAhead = async (tx: Tx, cohortId: string, since?: Date | null): Promise<boolean> =>
  (await tx.booking.count({ where: { cohortId, status: 'PENDING_APPROVAL', waitingSince: since ? { lt: since } : { not: null } } })) > 0;
