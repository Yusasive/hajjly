import { z } from 'zod';
import { uuid } from './common';

export const APPROVAL_KINDS = ['REFUND', 'OFFLINE_PAYMENT', 'BATCH_DATE', 'TERMS', 'CANCEL_COHORT', 'BANK_CHANGE'] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export const BREAK_GLASS_SCOPES = ['PASSPORT', 'NEEDS', 'NEXT_OF_KIN'] as const;
export type BreakGlassScope = (typeof BREAK_GLASS_SCOPES)[number];

export const AUDIT_CATEGORIES = ['PRIVATE', 'MONEY', 'TRIPS', 'SETTINGS', 'SIGN_INS'] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const createApprovalSchema = z.object({
  kind: z.enum(APPROVAL_KINDS),
  entityType: z.string().trim().min(2).max(60),
  entityId: z.string().trim().min(2).max(120),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().min(5).max(2000),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const decideApprovalSchema = z.object({
  decision: z.enum(['APPROVE', 'RETURN']),
  note: z.string().trim().max(1000).optional(),
  checked: z.literal(true),
});

export const breakGlassSchema = z.object({
  scope: z.enum(BREAK_GLASS_SCOPES),
  reason: z.string().trim().min(5).max(500),
});

export const pausePayoutsSchema = z.object({
  paused: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const disputeResponseSchema = z.object({
  action: z.enum(['SUBMIT', 'ACCEPT']),
  evidence: z.array(z.string().trim().max(120)).max(10).default([]),
  note: z.string().trim().min(5).max(2000),
});

export const updateRulesSchema = z.object({
  maxInstalments: z.number().int().min(1).max(24).optional(),
  customDatesAllowed: z.boolean().optional(),
  reminderDays: z.array(z.number().int().min(1).max(60)).max(6).optional(),
  firstPaymentHours: z.number().int().min(12).max(168).optional(),
  applicationSlaDays: z.number().int().min(1).max(14).optional(),
  cancelChoiceDays: z.number().int().min(1).max(30).optional(),
  defaultServiceFeeMinor: z.string().regex(/^\d+$/).optional(),
  feeRefundCutoffDays: z.number().int().min(0).max(180).optional(),
  defaultMinPaidSeats: z.number().int().min(1).max(200).optional(),
});

export const saveAnswerSchema = z.object({
  id: uuid.optional(),
  category: z.enum(['REFUNDS', 'PAYING', 'VISAS', 'JOINING', 'STAYING_SAFE']),
  question: z.string().trim().min(5).max(240),
  answer: z.string().trim().min(10).max(4000),
});

export const auditQuerySchema = z.object({
  q: z.string().max(120).optional(),
  category: z.enum(AUDIT_CATEGORIES).optional(),
  before: z.string().regex(/^\d+$/).optional(),
});

export const worryActionSchema = z.object({
  action: z.enum(['WARN', 'INVESTIGATE', 'CLOSE']),
  note: z.string().trim().max(2000).optional(),
});

export const decideEscalationSchema = z.object({
  decision: z.enum(['APPROVED', 'DECLINED']),
  note: z.string().trim().min(2).max(1000).optional(),
});

// ---------------------------------------------------------------- Views

export interface AdminNeedsItem {
  id: string;
  urgent: boolean;
  title: string;
  detail: string;
  badge: string;
  actionLabel: string;
  href: string;
}

export interface AdminHomeView {
  kpis: {
    seatsTaken: number;
    totalCapacity: number;
    activeTrips: number;
    paidYesterdayMinor: string;
    paidYesterdayCount: number;
    readyForOperatorsMinor: string;
    readyForOperatorsSeats: number;
    seatsPaidInFull: number;
  };
  needsYou: AdminNeedsItem[];
  tripsToWatch: {
    id: string;
    title: string;
    fullyPaid: number;
    minimumSize: number;
    paymentDeadline: string;
  }[];
  teamThisWeek: {
    appsOnTime: [number, number];
    papersOnTime: [number, number];
    messagesSameDay: [number, number];
    openComplaints: number;
  };
}

export interface TwoPersonApprovalView {
  id: string;
  kind: ApprovalKind;
  entityType: string;
  entityId: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  requestedById: string;
  requestedByName: string;
  approvedByName: string | null;
  status: 'WAITING' | 'APPROVED' | 'RETURNED';
  note: string | null;
  canApprove: boolean;
  decidedAt: string | null;
  createdAt: string;
}

export interface AdminPaymentRow {
  id: string;
  bookingId: string;
  reference: string;
  travellerName: string;
  cohortTitle: string;
  createdAt: string;
  method: string;
  amountMinor: string;
  currency: string;
  status: string;
  receiptNumber: string | null;
}

export interface AdminOperatorPayoutRow {
  operatorId: string;
  operatorName: string;
  seatsFullyPaid: number;
  sentMinor: string;
  onItsWayMinor: string;
  currency: string;
  payoutsPaused: boolean;
  payoutsPauseReason: string | null;
  hasPendingBank: boolean;
  accountStatus: 'CHECKED' | 'CHECKING' | 'PAUSED';
}

export interface AdminPayoutsView {
  heldByPartnerMinor: string;
  heldSeats: number;
  currency: string;
  operators: AdminOperatorPayoutRow[];
}

export interface AdminDisputeView {
  id: string;
  bookingId: string | null;
  traveller: string;
  amountMinor: string;
  currency: string;
  dueAt: string;
  status: 'OPEN' | 'SUBMITTED' | 'WON' | 'LOST';
  evidence: string[];
  note: string | null;
  createdAt: string;
}

export interface AdminReportsView {
  serviceFeesEarnedMinor: string;
  currency: string;
  instalmentsOnTimePct: number;
  applicationsAccepted: [number, number];
  cohortFill: { id: string; title: string; fullyPaid: number; paying: number; capacity: number }[];
  monthlyInflow: { month: string; amountMinor: string }[];
  planBreakdown: { label: string; seats: number }[];
}

export interface AdminRiskView {
  atRisk: {
    bookingId: string;
    travellerName: string;
    cohortTitle: string;
    dueDate: string;
    amountMinor: string;
    currency: string;
    severity: 'ACT_NOW' | 'WATCH';
    reason: string;
  }[];
  weeklyDue: { week: string; amountMinor: string }[];
}

export interface AdminWaitingListCohort {
  cohortId: string;
  cohortTitle: string;
  seatsLeft: number;
  waiting: {
    bookingId: string;
    position: number;
    travellerName: string;
    email: string | null;
    waitingSince: string;
  }[];
}

export interface AdminOperatorRecordView {
  operatorId: string;
  operatorName: string;
  tripsRun: number;
  travellersTaken: number;
  wouldGoAgain: [number, number];
  trips: {
    cohortId: string;
    title: string;
    travellers: number;
    guideAvg: number;
    hotelAvg: number;
    travelAvg: number;
    complaints: number;
    visasRefused: number;
  }[];
}

export interface AdminPrivacyView {
  closeRequests: { userId: string; name: string; email: string | null; requestedAt: string }[];
  anomalies: { id: string; summary: string; detail: string; at: string }[];
  retentionDays: number;
}

export interface AdminMailFailuresView {
  sentThisWeek: number;
  arrived: number;
  failed: number;
  items: {
    id: string;
    recipient: string;
    subject: string;
    error: string;
    createdAt: string;
  }[];
}

export interface AdminAuditEntry {
  id: string;
  when: string;
  who: string;
  role: string;
  category: AuditCategory;
  what: string;
  entityType: string;
  entityId: string;
}

export interface AdminAuditPage {
  entries: AdminAuditEntry[];
  next: string | null;
}

export interface PlatformRulesConfig {
  maxInstalments: number;
  customDatesAllowed: boolean;
  reminderDays: number[];
  firstPaymentHours: number;
  applicationSlaDays: number;
  cancelChoiceDays: number;
  defaultServiceFeeMinor: string;
  feeRefundCutoffDays: number;
  defaultMinPaidSeats: number;
}

export const siteContentSchema = z.object({
  faqs: z.array(
    z.object({
      id: z.string().trim().min(1).max(60),
      question: z.string().trim().min(5).max(240),
      answer: z.string().trim().min(5).max(4000),
    }),
  ).max(50),
  guideSteps: z.array(
    z.object({
      id: z.string().trim().min(1).max(60),
      title: z.string().trim().min(3).max(120),
      body: z.string().trim().min(5).max(4000),
    }),
  ).max(30),
});
export type SiteContentConfig = z.output<typeof siteContentSchema>;

export const cohortTypesSchema = z.object({
  types: z.array(
    z.object({
      key: z.string().trim().min(2).max(40),
      name: z.string().trim().min(2).max(120),
      applicationRequired: z.boolean(),
      summary: z.string().trim().min(5).max(500),
    }),
  ).max(20),
});
export type CohortTypeConfig = z.output<typeof cohortTypesSchema>;

export interface PublishedTermsDoc {
  id: string;
  title: string;
  version: string;
  updated: string;
  body: string;
}

export const messageTravellerSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(4000),
});
