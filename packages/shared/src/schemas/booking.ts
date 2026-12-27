import { z } from 'zod';
import { MAX_PAYMENTS, PLAN_INTERVALS } from '../payment-plan';
import { travellerStageAction, type Stage } from '../fulfilment';
import type { RefundCalculation, RefundStatus } from '../refunds';
import type { Money } from '../money';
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

/** PRD 7.1 rule 5: terms are accepted, by version, before any payment is requested. */
export const planChoiceSchema = z.union([
  z.strictObject({ payments: z.number().int().min(1).max(MAX_PAYMENTS) }),
  z.strictObject({ everyDays: z.literal(PLAN_INTERVALS) }),
]);
/** Accepting the terms also fixes the payment dates. No plan means one payment. */
export const acceptTermsSchema = z.object({ termsVersion: z.number().int().min(1), plan: planChoiceSchema.default({ payments: 1 }) });

/** After a missed payment: confirm the new trip, or take another one. */
export const moveSchema = z.object({ cohortId: z.uuid(), termsVersion: z.number().int().min(1), plan: planChoiceSchema });

export interface InstalmentView {
  id: string;
  number: number;
  /** YYYY-MM-DD, in Lagos. */
  dueDate: string;
  amount: Money;
  /** The payment provider's charge if this is paid on its own (Hajjly adds nothing to it). */
  charge: Money;
  paidAt: string | null;
  /** The payment that covered it. One payment can cover several. */
  paymentId: string | null;
}

export interface PaymentPlanView {
  instalments: InstalmentView[];
  /** Everything paid towards this seat, with what moved over from an earlier batch. */
  paid: Money;
  left: Money;
  /** The charge for paying everything left at once. */
  chargeForAll: Money;
  /** Paid for an earlier batch and moved here. */
  carried: Money;
  timeRequest: { askedAt: string; reason: string; payBy: string; dueDate: string; status: 'PENDING' | 'APPROVED' | 'DECLINED'; note: string | null } | null;
}

export interface PaymentRecordView {
  id: string;
  /** The provider's reference, as in the return link from checkout. */
  reference: string | null;
  receiptNumber: string | null;
  receiptReady: boolean;
  amount: Money;
  charge: Money;
  paidAt: string;
}

/** Set on a booking that came from, or is waiting for, a move to another batch. */
export interface BookingMoveView {
  /** CHOOSE: no seat until the traveller picks a trip. CONFIRM: we picked the next batch. DONE: dates agreed. */
  state: 'CHOOSE' | 'CONFIRM' | 'DONE';
  /** The payment date that was missed. */
  missedDate: string | null;
  fromTitle: string;
  previousTotal: Money;
  /** Why it moved, or has to. */
  reason: 'MISSED' | 'COHORT_CANCELLED' | 'CHOSEN';
  /** COHORT_CANCELLED: the refund starts by itself after this (YYYY-MM-DD). */
  chooseBy: string | null;
}

export interface MoveOption {
  cohortId: string;
  slug: string;
  title: string;
  communityTag: string | null;
  batchName: string | null;
  departureDate: string;
  returnDate: string;
  operatorName: string;
  capacity: number;
  seatsLeft: number;
  total: Money;
  termsVersion: number;
  /** First and last payment dates for what is left (YYYY-MM-DD). */
  firstPaymentDate: string;
  finalPaymentDate: string;
  /** The seat already held for this traveller. */
  current: boolean;
}

/** Asking for more time before a payment date. Staff decide. */
export const timeRequestSchema = z.object({ reason: z.string().trim().min(10, 'Tell us a little more (at least 10 characters).').max(1000), payBy: z.iso.date() });
export const timeDecisionSchema = z.object({ decision: z.enum(['APPROVE', 'DECLINE']), note: z.string().trim().max(500).optional() });
export interface TimeRequestView {
  id: string;
  bookingId: string;
  bookingReference: string;
  traveller: { id: string; name: string };
  cohortTitle: string;
  amount: Money;
  dueDate: string;
  payBy: string;
  finalPaymentDate: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'DECLINED';
  note: string | null;
  createdAt: string;
}

/** Travellers cancel a paid seat themselves. The refund they were shown must still be right. */
export const cancelSeatSchema = z.object({ expectedRefundMinor: z.string().regex(/^\d{1,15}$/), code: z.string().trim().max(20).optional() });

export interface BookingView {
  id: string;
  reference: string;
  status: BookingStatus;
  cohort: { id: string; slug: string; title: string; departureDate: string; returnDate: string; operatorName: string; access: 'OPEN' | 'APPLICATION'; communityTag: string | null; batchName: string | null; finalPaymentDate: string };
  /** Copied when the booking was made: later package changes do not affect it. */
  price: PriceBreakdown;
  refundSchedule: RefundRule[];
  termsVersion: number;
  /** The exact terms text for termsVersion (copied with the booking). */
  termsMarkdown: string;
  termsAcceptedAt: string | null;
  holdExpiresAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  application: { id: string; status: ApplicationStatus; reviewNote: string | null } | null;
  createdAt: string;
  /** Latest successful payment, if any. */
  receiptAvailable: boolean;
  plan: PaymentPlanView;
  /** Successful payments, newest first, including those made before a move. */
  payments: PaymentRecordView[];
  fullyPaidAt: string | null;
  move: BookingMoveView | null;
  /** The booking that replaced this one after a move. */
  movedToId: string | null;
  /** Spent on this booking's visa so far. Not refunded after a missed payment or a refusal. */
  visaCost: Money;
  /** They can still move to another trip by themselves. */
  canMove: boolean;
  /** Whose seat this is: mine, or family I look after. */
  traveller: { name: string; mine: boolean; relation: string | null };
  keepTogether: boolean;
  /** Set while they wait for a seat. Position 1 is next. */
  waiting: { position: number; of: number; since: string } | null;
  /** This held seat came from the waiting list. */
  fromWaitingList: boolean;
  /** The newest checkout, whatever became of it. */
  lastPayment: { reference: string | null; failed: boolean; amount: Money; startedAt: string } | null;
  /** Application stage once paid (T-09). */
  stage: Stage | null;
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
  totalMinor: string;
  holdExpiresAt: string | null;
  createdAt: string;
}

/** Traveller-facing wording for each booking state (PRD 5.1). */
export function nextActionFor(status: BookingStatus, holdExpiresAt: string | null, applicationStatus?: ApplicationStatus, stage: Stage | null = null, operatorRejected = false): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      if (!applicationStatus) return 'You are on the waiting list. We will email you when a seat comes up.';
      return applicationStatus === 'WAITLISTED'
        ? 'The cohort is full right now. You are on the waitlist and we will tell you if a seat opens.'
        : 'Your application is being reviewed. We will let you know the decision.';
    case 'HELD':
      return holdExpiresAt ? 'Your seat is held. Pay before the hold ends to keep it.' : 'Your seat is held. Pay to keep it.';
    case 'PAID':
      return operatorRejected ? 'Your operator could not accept this booking. Hajjly will contact you about a full refund.' : travellerStageAction(stage);
    case 'EXPIRED':
      return 'Your hold ran out and the seat was released. You can reserve again if seats are left.';
    case 'CANCELLED':
      return 'This booking is cancelled.';
    case 'TRANSFERRED':
      return 'Your seat moved to another batch.';
  }
}

/** Ways to pay on the payment partner's page. */
export const PAY_CHANNELS = ['card', 'bank_transfer', 'ussd'] as const;
export type PayChannel = (typeof PAY_CHANNELS)[number];

/** Payment start (P-01). Email is needed for the receipt when the traveller signed up by phone. */
export const initiatePaymentSchema = z.object({
  email: z.email().transform((v) => v.toLowerCase()).optional(),
  /** The next payment on the plan, or everything left. */
  pay: z.enum(['NEXT', 'ALL']).default('NEXT'),
  /** Only when they chose one, after a payment that didn't go through. */
  channel: z.enum(PAY_CHANNELS).optional(),
});

export const verifyPaymentSchema = z.object({ reference: z.string().regex(/^[A-Za-z0-9.=-]{6,100}$/) });

/** P-05: admin records a bank transfer made straight to the operator, with proof. Sent as multipart form fields. */
export const offlinePaymentSchema = z.object({
  amountMinor: z.string().regex(/^\d{1,15}$/),
  paidAt: z.iso.date(),
  bankReference: z.string().trim().min(3).max(100),
  note: z.string().trim().max(500).optional(),
});

export interface PaymentStart {
  /** Paystack checkout page. Send the browser here. */
  authorizationUrl: string;
  reference: string;
}

export interface ReceiptLink {
  url: string;
  receiptNumber: string;
  expiresInSeconds: number;
}

// ------------------------------------------------------------------ Refunds (P-06, A-07)

/** Staff start a refund (agents request, admins initiate). Booking is cancelled at the same time. */
export const initiateRefundSchema = z.object({
  cause: z.enum(['TRAVELLER', 'VISA_REFUSED', 'OPERATOR_REJECTED', 'PAYMENT_ISSUE']),
  /** VISA_REFUSED: costs the operator already incurred, in kobo. */
  operatorCostsMinor: z.string().regex(/^\d{1,15}$/).optional(),
  note: z.string().trim().min(5, 'Say why (at least 5 characters).').max(500),
});
export type InitiateRefund = z.input<typeof initiateRefundSchema>;

export const refundQuoteQuery = z.object({
  cause: z.enum(['TRAVELLER', 'VISA_REFUSED', 'OPERATOR_REJECTED', 'PAYMENT_ISSUE', 'COHORT_CANCELLED']).default('TRAVELLER'),
  operatorCostsMinor: z.string().regex(/^\d{1,15}$/).optional(),
});

export const refundDecisionSchema = z.object({ note: z.string().trim().max(500).optional() });
export const rejectRefundSchema = z.object({ note: z.string().trim().min(5, 'Say why (at least 5 characters).').max(500) });

export interface RefundQuote {
  bookingId: string;
  paid: Money;
  calculation: RefundCalculation;
  /** True when a second admin must approve (four-eyes). */
  needsSecondApproval: boolean;
  /** The provider's charges on those payments. They are never refunded. */
  charges: Money;
}

export interface RefundView {
  id: string;
  bookingId: string;
  bookingReference: string;
  traveller: { id: string; name: string };
  cohortTitle: string;
  amount: Money;
  status: RefundStatus;
  cause: string;
  reason: string;
  calculation: RefundCalculation;
  initiatedBy: string | null;
  approvedBy: string | null;
  /** True while it waits for a second admin. */
  needsSecondApproval: boolean;
  providerReference: string | null;
  /** Paid by bank transfer to the operator: refunded by transfer and recorded by an admin. */
  paidOffline: boolean;
  createdAt: string;
  completedAt: string | null;
}

/** What the traveller sees (P-06). */
export interface TravellerRefundView {
  id: string;
  amount: Money;
  status: RefundStatus;
  explanation: string;
  createdAt: string;
  completedAt: string | null;
}

// ------------------------------------------------------------------ Reconciliation (P-07, TRD 7.7)

export const RECONCILIATION_RESULTS = ['MATCHED', 'MISSING_IN_HAJJLY', 'MISSING_AT_PROVIDER', 'AMOUNT_MISMATCH'] as const;
export type ReconciliationResult = (typeof RECONCILIATION_RESULTS)[number];

export const runReconciliationSchema = z.object({ date: z.iso.date().optional() });
export const resolveItemSchema = z.object({ note: z.string().trim().min(5, 'Say what was found and done (at least 5 characters).').max(1000) });

export interface ReconciliationRunView {
  id: string;
  provider: string;
  /** The Lagos calendar day covered. */
  date: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  matched: number;
  missingInHajjly: number;
  missingAtProvider: number;
  amountMismatch: number;
  /** Non-matched items nobody has resolved yet. */
  open: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ReconciliationItemView {
  id: string;
  kind: 'TRANSACTION' | 'REFUND' | 'SETTLEMENT';
  result: ReconciliationResult;
  providerReference: string | null;
  expected: Money | null;
  actual: Money | null;
  booking: { id: string; reference: string } | null;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
}
