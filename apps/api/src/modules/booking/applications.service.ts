import { HttpStatus, Injectable } from '@nestjs/common';
import type { Application, Booking, Cohort, User } from '@prisma/client';
import type { ApplicationReviewView, ApplicationStatus, CommunityApplication, DecisionResult } from '@hajjly/shared';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { ApplicationStateMachine } from './application.state-machine';
import { BookingStateMachine } from './booking.state-machine';
import { snapshotOf } from './bookings.service';
import { someoneAhead } from './waiting';

type Row = Application & { user: User; cohort: Cohort; booking: Booking | null };

/** A-03: agents review applications to community cohorts. */
@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly applications: ApplicationStateMachine,
    private readonly bookings: BookingStateMachine,
  ) {}

  async list(filter: { status?: ApplicationStatus; cohortId?: string }): Promise<ApplicationReviewView[]> {
    const rows = await this.prisma.application.findMany({
      where: { ...(filter.status ? { status: filter.status } : {}), ...(filter.cohortId ? { cohortId: filter.cohortId } : {}) },
      include: { user: true, cohort: true, booking: true },
      orderBy: { createdAt: 'asc' }, // oldest first: fair queue
    });
    return rows.map(toReview);
  }

  async decide(reviewerId: string, applicationId: string, decision: 'APPROVE' | 'DECLINE' | 'WAITLIST', note?: string): Promise<DecisionResult> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const app = await this.applications.lock(tx, applicationId);
      const booking = await tx.booking.findUnique({ where: { applicationId } });
      if (!booking || booking.status !== 'PENDING_APPROVAL') {
        throw new ApiError('CONFLICT', 'This application no longer has a pending booking.', HttpStatus.CONFLICT);
      }

      if (decision === 'DECLINE') {
        await this.applications.transition(tx, applicationId, 'DECLINED', { reviewerId, note });
        await this.bookings.transition(tx, booking.id, 'CANCELLED', { reason: 'APPLICATION_DECLINED' });
        return 'DECLINED' as const;
      }
      if (decision === 'WAITLIST') {
        if (app.status !== 'WAITLISTED') await this.applications.transition(tx, applicationId, 'WAITLISTED', { reviewerId, note });
        return 'WAITLISTED' as const;
      }

      // APPROVE: the booking takes a seat now. Price and terms are re-copied so the
      // traveller pays what is shown at approval time, not at application time.
      const pkg = (await tx.cohort.findUniqueOrThrow({ where: { id: booking.cohortId }, include: { package: true } })).package;
      await tx.booking.update({ where: { id: booking.id }, data: snapshotOf(pkg) });
      try {
        if (await someoneAhead(tx, booking.cohortId, booking.waitingSince)) throw new ApiError('COHORT_FULL', 'Others are ahead on the waiting list.', HttpStatus.CONFLICT);
        await this.bookings.transition(tx, booking.id, 'HELD');
      } catch (err) {
        // TRD 5.1: approval only succeeds if a seat is free; otherwise the application is waitlisted.
        if (err instanceof ApiError && err.code === 'COHORT_FULL') {
          if (app.status !== 'WAITLISTED') await this.applications.transition(tx, applicationId, 'WAITLISTED', { reviewerId, note: note ?? 'Cohort full at approval' });
          // Accepted: the next seat that comes up is theirs in turn, without another review.
          if (!booking.waitingSince) await tx.booking.update({ where: { id: booking.id }, data: { waitingSince: new Date() } });
          return 'WAITLISTED' as const;
        }
        throw err;
      }
      await this.applications.transition(tx, applicationId, 'APPROVED', { reviewerId, note });
      return 'APPROVED' as const;
    });

    const row = await this.prisma.application.findUniqueOrThrow({ where: { id: applicationId }, include: { user: true, cohort: true, booking: true } });
    return { outcome, application: toReview(row) };
  }
}

function toReview(a: Row): ApplicationReviewView {
  return {
    id: a.id,
    status: a.status as ApplicationStatus,
    answers: a.answers as unknown as CommunityApplication,
    reviewNote: a.reviewNote,
    reviewedAt: a.reviewedAt?.toISOString() ?? null,
    createdAt: a.createdAt.toISOString(),
    traveller: {
      id: a.user.id,
      firstName: a.user.firstName,
      lastName: a.user.lastName,
      profession: a.user.profession,
      city: a.user.city,
      communityTags: a.user.communityTags,
      email: a.user.email,
      phone: a.user.phone,
    },
    cohort: { id: a.cohort.id, title: a.cohort.title, communityTag: a.cohort.communityTag, seatsLeft: Math.max(0, a.cohort.capacity - a.cohort.seatsTaken), capacity: a.cohort.capacity },
    bookingId: a.booking?.id ?? '',
  };
}
