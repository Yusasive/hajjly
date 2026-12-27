import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CONSENT_VERSIONS, type tripFeedbackSchema, type TripFeedbackState, type TripFeedbackView } from '@hajjly/shared';
import type { z } from 'zod';
import { ApiError } from '../../platform/http/api-error';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, lagosDate, mayAct } from '../booking';
import { UsersService } from '../identity';

/** How the trip went: once per booking, from the day they get home. */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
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
    const { emailMe, ...answers } = input;
    try {
      await this.prisma.tripFeedback.create({ data: { bookingId, ...answers, comment: input.comment || null } });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      throw new ApiError('CONFLICT', 'You’ve already told us about this trip. Thank you.', HttpStatus.CONFLICT);
    }
    if (emailMe) await this.users.recordConsent(userId, { type: 'MARKETING', version: CONSENT_VERSIONS.MARKETING, granted: true });
    return { open, given: true };
  }

  /** Changing your mind about the review being on the website. */
  async share(userId: string, bookingId: string, mayShare: boolean): Promise<TripFeedbackState> {
    const state = await this.state(userId, bookingId);
    if (!state.given) throw new ApiError('CONFLICT', 'You haven’t told us about this trip yet.', HttpStatus.CONFLICT);
    await this.prisma.$transaction(async (tx) => {
      await tx.tripFeedback.update({ where: { bookingId }, data: { mayShare } });
      await this.audit.record(tx, { action: mayShare ? 'REVIEW_SHARED' : 'REVIEW_TAKEN_BACK', entityType: 'Booking', entityId: bookingId });
    });
    return state;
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
      contactMe: r.contactMe,
      email: r.contactMe ? r.booking.user.email : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
