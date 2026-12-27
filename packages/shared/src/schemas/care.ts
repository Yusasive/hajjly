import { z } from 'zod';
import type { Money } from '../money';
import { COMPLAINT_ABOUT, URGENT_KINDS, type ComplaintAbout, type UrgentKind } from '../care-labels';
import { uuid } from './common';

// Everything that helps a traveller when something isn't going to plan: notices and
// payment pauses, complaints, urgent help on the trip, what they agreed to, a new email.

// ------------------------------------------------------------------ Notices and pauses

export const NOTICE_KINDS = ['NOTICE', 'PAYMENT_PAUSE'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** After a pause, nobody has less than this long to pay. */
export const PAUSE_GRACE_DAYS = 2;

export const createSiteNoticeSchema = z.object({ kind: z.enum(NOTICE_KINDS), text: z.string().trim().min(5, 'Write what travellers should know.').max(240) });
export interface SiteNoticeView {
  id: string;
  kind: NoticeKind;
  text: string;
  startedAt: string;
  endedAt: string | null;
}
/** Staff also see how many people asked to hear when payments start again. */
export interface StaffSiteNoticeView extends SiteNoticeView {
  waiting: number;
  createdBy: string;
}
export interface SiteStatusView {
  notices: SiteNoticeView[];
  pause: (SiteNoticeView & { willTellMe: boolean }) | null;
}

// ------------------------------------------------------------------ Changing the sign-in email

export const changeEmailSchema = z.object({ email: z.email('Check the email address.').max(254).transform((v) => v.toLowerCase()) });
export const confirmEmailSchema = changeEmailSchema.extend({
  code: z.string().trim().regex(/^\d{6}$/, 'The code has 6 digits.'),
  /** From their app, or a recovery code, when two-step sign-in is on. */
  twoStepCode: z.string().trim().max(20).optional(),
});

// ------------------------------------------------------------------ Complaints

/** Agents never open these: money, and anything about being asked for it. */
export const ADMIN_ONLY_COMPLAINTS: readonly ComplaintAbout[] = ['PAYMENT', 'ASKED_FOR_MONEY'];
export const complaintSchema = z.object({
  about: z.enum(COMPLAINT_ABOUT, { message: 'Pick what it’s about.' }),
  body: z.string().trim().min(3, 'Tell us what happened.').max(4000),
  wanted: z.string().trim().max(1000).optional(),
  bookingId: uuid.optional(),
});
export const complaintReviewSchema = z.object({ reason: z.string().trim().max(2000).optional() });
export const complaintAnswerSchema = z.object({ answer: z.string().trim().min(3, 'Write an answer first.').max(4000) });

export type ComplaintState = 'OPEN' | 'ANSWERED' | 'REVIEW' | 'CLOSED';
export interface ComplaintView {
  id: string;
  /** HC-0147 */
  number: string;
  about: ComplaintAbout;
  body: string;
  wanted: string | null;
  /** REVIEW: an admin is looking again. CLOSED: they have. */
  state: ComplaintState;
  /** YYYY-MM-DD, for whichever answer is owed. */
  answerBy: string;
  answer: { text: string; by: string; at: string } | null;
  review: { reason: string | null; askedAt: string; answer: { text: string; by: string; at: string } | null } | null;
  createdAt: string;
}
export interface StaffComplaintView extends ComplaintView {
  traveller: { id: string; name: string; email: string | null };
  booking: { id: string; reference: string; cohortTitle: string; operatorName: string } | null;
  late: boolean;
}

// ------------------------------------------------------------------ Urgent help on the trip

export const urgentHelpSchema = z.object({
  /** Made on the phone, so a request sent twice after a lost connection is one case. */
  requestId: uuid,
  kind: z.enum(URGENT_KINDS),
  where: z.string().trim().max(500).default(''),
  wantsWoman: z.boolean().default(false),
  /** When they pressed the button, which can be well before it reached us. */
  askedAt: z.iso.datetime(),
});
export type UrgentHelpInput = z.input<typeof urgentHelpSchema>;
export interface UrgentHelpView {
  id: string;
  kind: UrgentKind;
  where: string;
  wantsWoman: boolean;
  askedAt: string;
  takenBy: string | null;
  closedAt: string | null;
}
export interface UrgentCaseView extends UrgentHelpView {
  receivedAt: string;
  bookingId: string;
  bookingReference: string;
  cohortTitle: string;
  room: string | null;
  traveller: { name: string; phone: string | null; whatsapp: string | null };
  closeNote: string | null;
}
export const closeUrgentSchema = z.object({ note: z.string().trim().min(2, 'Say how it ended.').max(1000) });

// ------------------------------------------------------------------ What they agreed to

export interface AgreedTrip {
  bookingId: string;
  reference: string;
  title: string;
  termsVersion: number;
  acceptedAt: string;
  terms: string;
  refundTerms: string[];
  plan: { amount: Money; dueDate: string }[];
  planChosenAt: string | null;
  /** Null when there is nothing to share, or nothing they could say yes to yet. */
  sharesNeeds: boolean | null;
  sharesNumber: boolean | null;
  reviewShared: boolean | null;
}
export interface AgreementsView {
  trips: AgreedTrip[];
  privacy: { version: string; acceptedAt: string } | null;
  newTripsByEmail: boolean;
  /** Set once they asked us to close the account. */
  closingAskedAt: string | null;
  hasSeat: boolean;
}
export const reviewSharingSchema = z.object({ mayShare: z.boolean() });

// ------------------------------------------------------------------ Waiting list

export interface WaitingCount {
  waiting: number;
}
