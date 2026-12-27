import { z } from 'zod';
import type { Stage } from '../fulfilment';
import { uuid } from './common';

export const ESCALATION_KINDS = ['MOVE_TRIP', 'CANCEL_SEAT', 'REFUND', 'EXTRA_TIME', 'COMPLAINT'] as const;
export type EscalationKind = (typeof ESCALATION_KINDS)[number];

export const WORRY_CATEGORIES = ['FAKE_PAPER', 'ASKING_MONEY', 'UNSAFE', 'ACCOUNT', 'OTHER'] as const;
export type WorryCategory = (typeof WORRY_CATEGORIES)[number];

export const ANSWER_CATEGORIES = ['REFUNDS', 'PAYING', 'VISAS', 'JOINING', 'STAYING_SAFE'] as const;
export type AnswerCategory = (typeof ANSWER_CATEGORIES)[number];

export const AGENT_ACTIVITY_KINDS = ['APPLICATIONS', 'PAPERS', 'MESSAGES', 'SUPPORT_NEEDS', 'SIGN_INS'] as const;
export type AgentActivityKind = (typeof AGENT_ACTIVITY_KINDS)[number];

export const createBookingNoteSchema = z.object({
  body: z.string().trim().min(2).max(2000),
});

export const createEscalationSchema = z.object({
  bookingId: uuid.optional(),
  kind: z.enum(ESCALATION_KINDS),
  reason: z.string().trim().min(5).max(2000),
  urgent: z.boolean().default(false),
});

export const completeTaskSchema = z.object({
  outcome: z.enum(['REACHED', 'NO_ANSWER', 'WRONG_NUMBER']),
  note: z.string().trim().min(2).max(2000),
});

export const createWorryReportSchema = z.object({
  category: z.enum(WORRY_CATEGORIES),
  about: z.string().trim().min(2).max(200),
  details: z.string().trim().min(10).max(4000),
  aboutAdmin: z.boolean().default(false),
});

export const assistedApplicationSchema = z.object({
  fullName: z.string().trim().min(3).max(160),
  email: z.email().transform((v) => v.toLowerCase()),
  cohortId: uuid,
  work: z.string().trim().min(2).max(200),
  why: z.string().trim().min(5).max(2000),
  language: z.enum(['en', 'ha', 'yo', 'ig']).default('en'),
  confirmedWithTraveller: z.literal(true),
});

export const updateAgentProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  staffLanguages: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  workingHours: z.string().trim().max(120).optional(),
  coverAgentId: uuid.nullable().optional(),
  onboardingChecklist: z.record(z.string(), z.boolean()).optional(),
});

export const urgentStepUpdateSchema = z.object({
  steps: z.array(z.boolean()).length(5),
});

export const urgentLogEntrySchema = z.object({
  text: z.string().trim().min(2).max(1000),
});

export const bulkChaseSchema = z.object({
  bookingIds: z.array(uuid).min(1).max(50),
});

export const agentActivityQuerySchema = z.object({
  kind: z.enum(AGENT_ACTIVITY_KINDS).optional(),
  before: z.string().regex(/^\d+$/).optional(),
});

// ---------------------------------------------------------------- Views

export interface AgentStartItem {
  id: string;
  urgent: boolean;
  title: string;
  detail: string;
  badge: string;
  actionLabel: string;
  href: string;
}

export interface AgentHomeView {
  startHere: AgentStartItem[];
  promises: {
    applicationsOnTime: [number, number];
    papersOnTime: [number, number];
    messagesSameDay: [number, number];
  };
  waitingOnOthers: {
    operatorConfirm: number;
    adminExtraTime: number;
    travellerPapers: number;
  };
  cohorts: {
    id: string;
    title: string;
    departureDate: string;
    returnDate: string;
    summary: string;
  }[];
  counts: {
    applications: number;
    papers: number;
    messages: number;
    tasks: number;
    complaints: number;
    urgent: number;
  };
}

export interface AgentPaperItem {
  documentId: string;
  bookingId: string;
  reference: string;
  travellerName: string;
  cohortId: string;
  cohortTitle: string;
  type: string;
  label: string;
  uploadedAt: string;
  attempt: number;
  previousReason: string | null;
}

export interface AgentVisaRow {
  bookingId: string;
  reference: string;
  travellerName: string;
  cohortId: string;
  cohortTitle: string;
  operatorName: string;
  stage: Stage | null;
  statusGroup: 'PAPERS_FIRST' | 'READY' | 'WAITING' | 'APPROVED' | 'REFUSED';
  detail: string;
  daysInStage: number;
}

export interface AgentVisasView {
  summary: {
    papersFirst: number;
    ready: number;
    waiting: number;
    approved: number;
    refused: number;
  };
  longestWaiting: AgentVisaRow | null;
  rows: AgentVisaRow[];
}

export interface AgentCaseItem {
  bookingId: string;
  reference: string;
  travellerName: string;
  travellerEmail: string | null;
  cohortId: string;
  cohortTitle: string;
  operatorName: string;
  kind: 'OPERATOR_REJECTED' | 'VISA_REFUSED';
  reason: string | null;
  decidedAt: string | null;
  paidMinor: string;
  currency: string;
  alternatives: { id: string; title: string; departureDate: string; seatsLeft: number }[];
}

export interface BookingNoteView {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface AdminEscalationView {
  id: string;
  bookingId: string | null;
  travellerName: string | null;
  cohortTitle: string | null;
  kind: EscalationKind;
  reason: string;
  urgent: boolean;
  status: 'WAITING' | 'APPROVED' | 'DECLINED';
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface StaffTaskView {
  id: string;
  title: string;
  note: string;
  assignedBy: string;
  bookingId: string | null;
  travellerName: string | null;
  travellerPhone: string | null;
  cohortTitle: string | null;
  dueAt: string | null;
  outcome: string | null;
  outcomeNote: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface WorryReportView {
  id: string;
  category: WorryCategory;
  about: string;
  details: string;
  aboutAdmin: boolean;
  status: 'OPEN' | 'CLOSED';
  createdAt: string;
}

export interface AnswerGuideView {
  id: string;
  category: AnswerCategory;
  question: string;
  answer: string;
  checkedBy: string;
  checkedAt: string;
}

export interface AgentSearchHit {
  id: string;
  kind: 'TRAVELLER' | 'APPLICANT';
  name: string;
  reference: string | null;
  cohortTitle: string;
  stage: string;
  href: string;
}

export interface AgentCalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  category: 'ANSWERS' | 'PAPERS' | 'PAYMENTS' | 'TRIPS';
  title: string;
  detail: string;
  href: string;
}

export interface AgentCalendarView {
  month: string; // YYYY-MM
  events: AgentCalendarEvent[];
  bigDates: { label: string; date: string }[];
}

export interface AgentAfterTripView {
  cohortId: string;
  cohortTitle: string;
  returnDate: string;
  deleteNeedsOn: string;
  respondedCount: number;
  totalTravellers: number;
  scores: {
    key: 'guide' | 'hajjly' | 'transport' | 'hotels';
    label: string;
    average: number;
    distribution: [number, number, number, number];
  }[];
  contactMe: {
    id: string;
    bookingId: string;
    travellerName: string;
    email: string | null;
    comment: string;
    createdAt: string;
  }[];
  travelAgainCount: number;
  positiveQuotes: string[];
  improveQuotes: string[];
}

export interface AgentProfileView {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  staffLanguages: string[];
  workingHours: string | null;
  coverAgentId: string | null;
  onboardingChecklist: Record<string, boolean>;
  colleagues: { id: string; name: string; email: string | null }[];
}

export interface AgentActivityEntry {
  id: string;
  kind: AgentActivityKind;
  when: string;
  who: string;
  what: string;
}

export interface AgentActivityPage {
  entries: AgentActivityEntry[];
  next: string | null;
}
