import type { Booking, Prisma } from '@prisma/client';

/** Family (PRD 5): a booking can be acted on by the person travelling and by whoever added them. */
export const mayAct = (b: Pick<Booking, 'userId' | 'managerId'>, userId: string): boolean => b.userId === userId || b.managerId === userId;
export const actsFor = (userId: string): Prisma.BookingWhereInput => ({ OR: [{ userId }, { managerId: userId }] });
