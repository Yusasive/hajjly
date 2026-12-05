import { z } from 'zod';
import type { PriceBreakdown } from './cohort';
import type { RefundRule } from './package';

export const BOOKING_STATUSES = ['PENDING_APPROVAL', 'HELD', 'PAID', 'EXPIRED', 'CANCELLED', 'TRANSFERRED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Bookings that hold a place (TRD 4.3 partial unique index). */
export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = ['PENDING_APPROVAL', 'HELD', 'PAID'];

export const APPLICATION_STATUSES = ['PENDING', 'APPROVED', 'DECLINED', 'WAITLISTED', 'WITHDRAWN'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** T-06: the short application for community cohorts (PRD 4.2). */
export const communityApplicationSchema = z.object({
  profession: z.string().trim().min(2).max(120),
  organisation: z.string().trim().max(120).optional(),
  motivation: z.string().trim().min(20, 'Tell us a little more (at least 20 characters).').max(1000),
  linkedInUrl: z.union([z.url().startsWith('https://'), z.literal('')]).optional(),
});
export type CommunityApplication = z.input<typeof communityApplicationSchema>;

/** A-03: agent decision on an application. */
export const applicationDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'DECLINE', 'WAITLIST']),
  note: z.string().trim().max(500).optional(),
});
export type ApplicationDecision = z.input<typeof applicationDecisionSchema>;

export const cancelBookingSchema = z.object({ reason: z.string().trim().max(300).optional() });

export interface BookingView {
  id: string;
  reference: string;
  status: BookingStatus;
  cohort: { id: string; slug: string; title: string; departureDate: string; returnDate: string; operatorName: string; access: 'OPEN' | 'APPLICATION' };
  /** Copied when the booking was made: later package changes do not affect it. */
  price: PriceBreakdown;
  refundSchedule: RefundRule[];
  termsVersion: number;
  holdExpiresAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  application: { id: string; status: ApplicationStatus; reviewNote: string | null } | null;
  createdAt: string;
  /** What the traveller should do next, in plain words (TRD 12.3). */
  nextAction: string;
}

export interface ApplicationReviewView {
  id: string;
  status: ApplicationStatus;
  answers: CommunityApplication;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  traveller: { id: string; firstName: string | null; lastName: string | null; profession: string | null; city: string | null; communityTags: string[]; email: string | null; phone: string | null };
  cohort: { id: string; title: string; communityTag: string | null; seatsLeft: number; capacity: number };
  bookingId: string;
}

export interface DecisionResult {
  /** APPROVED with a held seat, or WAITLISTED when the cohort filled first. */
  outcome: 'APPROVED' | 'DECLINED' | 'WAITLISTED';
  application: ApplicationReviewView;
}

export interface CohortBookingRow {
  id: string;
  reference: string;
  status: BookingStatus;
  traveller: { id: string; name: string; email: string | null; phone: string | null };
  holdExpiresAt: string | null;
  createdAt: string;
}

/** Traveller-facing wording for each booking state (PRD 5.1). */
export function nextActionFor(status: BookingStatus, holdExpiresAt: string | null, applicationStatus?: ApplicationStatus): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      return applicationStatus === 'WAITLISTED'
        ? 'The cohort is full right now. You are on the waitlist and we will tell you if a seat opens.'
        : 'Your application is being reviewed. We will let you know the decision.';
    case 'HELD':
      return holdExpiresAt ? 'Your seat is held. Pay before the hold ends to keep it.' : 'Your seat is held. Pay to keep it.';
    case 'PAID':
      return 'Seat confirmed. Upload your documents.';
    case 'EXPIRED':
      return 'Your hold ran out and the seat was released. You can reserve again if seats are left.';
    case 'CANCELLED':
      return 'This booking is cancelled.';
    case 'TRANSFERRED':
      return 'You were moved to another cohort.';
  }
}
