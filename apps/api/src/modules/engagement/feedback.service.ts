import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { tripFeedbackSchema, TripFeedbackState, TripFeedbackView } from '@hajjly/shared';
import type { z } from 'zod';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, lagosDate, mayAct } from '../booking';

/** How the trip went: once per booking, from the day they get home. */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
  ) {}

  async state(userId: string, bookingId: string, now = new Date()): Promise<TripFeedbackState> {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || !mayAct(b, userId)) throw ApiError.notFound('Booking not found.');
    const home = b.status === 'PAID' && b.cohort.status !== 'CANCELLED' && b.cohort.returnDate.toISOString().slice(0, 10) <= lagosDate(now);
    return { open: home, given: !!(await this.prisma.tripFeedback.findUnique({ where: { bookingId }, select: { id: true } })) };
  }

  async give(userId: string, bookingId: string, input: z.output<typeof tripFeedbackSchema>): Promise<TripFeedbackState> {
    const { open } = await this.state(userId, bookingId);
    if (!open) throw new ApiError('CONFLICT', 'You can tell us about your trip once you’re home.', HttpStatus.CONFLICT);
    try {
      await this.prisma.tripFeedback.create({ data: { bookingId, ...input, comment: input.comment || null } });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      throw new ApiError('CONFLICT', 'You’ve already told us about this trip. Thank you.', HttpStatus.CONFLICT);
    }
    return { open, given: true };
  }

  async list(): Promise<TripFeedbackView[]> {
    const rows = await this.prisma.tripFeedback.findMany({ include: { booking: { include: { user: true, cohort: true } } }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((r) => ({
      id: r.id,
      traveller: [r.booking.user.firstName, r.booking.user.lastName].filter(Boolean).join(' ') || '(no name)',
      cohortTitle: r.booking.cohort.title,
      guide: r.guide,
      hotels: r.hotels,
      transport: r.transport,
      hajjly: r.hajjly,
      comment: r.comment,
      mayShare: r.mayShare,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
