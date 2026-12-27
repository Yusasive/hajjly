import { z } from 'zod';
import { minorAmount, uuid } from './common';
import type { Stage } from '../fulfilment';
import type { CohortAdminView } from './cohort';

export const OPERATOR_TEAM_ROLES = ['OWNER', 'OPERATIONS', 'FINANCE'] as const;
export type OperatorTeamRole = (typeof OPERATOR_TEAM_ROLES)[number];

export const ROOM_KINDS = ['WOMEN', 'MEN', 'COUPLE'] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export const CHECKPOINT_KINDS = ['AIRPORT', 'COACH', 'HOTEL'] as const;
export type CheckpointKind = (typeof CHECKPOINT_KINDS)[number];

export const OPERATOR_ACTIVITY_KINDS = ['PAPERS', 'VISAS', 'TRIPS', 'SIGN_INS'] as const;
export type OperatorActivityKind = (typeof OPERATOR_ACTIVITY_KINDS)[number];

export const updateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().max(80).optional(),
  contactEmail: z.email().transform((v) => v.toLowerCase()).optional(),
  contactPhone: z.string().trim().min(7).max(20).optional(),
  about: z.string().trim().max(1000).optional(),
});
export type UpdateBusiness = z.input<typeof updateBusinessSchema>;

export const inviteTeamMemberSchema = z.object({
  email: z.email().transform((v) => v.toLowerCase()),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  operatorRole: z.enum(OPERATOR_TEAM_ROLES).default('OPERATIONS'),
});
export type InviteTeamMember = z.input<typeof inviteTeamMemberSchema>;

export const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(ROOM_KINDS),
  floor: z.string().trim().max(40).optional(),
  capacity: z.number().int().min(1).max(12),
});
export type CreateRoom = z.input<typeof createRoomSchema>;

export const assignRoomSchema = z.object({
  bookingId: uuid,
  roomId: uuid.nullable(),
});
export type AssignRoom = z.input<typeof assignRoomSchema>;

export const createBroadcastSchema = z.object({
  subject: z.string().trim().min(2).max(140),
  body: z.string().trim().min(5).max(4000),
  translatePerLanguage: z.boolean().default(true),
  voiceFileKey: z.string().trim().max(300).optional(),
});
export type CreateBroadcast = z.input<typeof createBroadcastSchema>;

export const checkpointToggleSchema = z.object({
  checkpoint: z.enum(CHECKPOINT_KINDS),
  bookingId: uuid,
  present: z.boolean(),
});
export type CheckpointToggle = z.input<typeof checkpointToggleSchema>;

export const cancellationTaskSchema = z.object({
  task: z.enum(['flightsCancelled', 'visaReceiptsSent', 'fundsReturned']),
  done: z.boolean().default(true),
});
export type CancellationTaskInput = z.input<typeof cancellationTaskSchema>;

export const improvementNoteSchema = z.object({
  note: z.string().trim().max(2000),
});
export type ImprovementNoteInput = z.input<typeof improvementNoteSchema>;

export const operatorUrgentSchema = z.object({
  bookingId: uuid,
  requestId: uuid,
  kind: z.enum(['LOST_PASSPORT', 'UNWELL', 'MISSING', 'FEELS_UNSAFE', 'OTHER']),
  where: z.string().trim().min(2).max(500),
  wantsWoman: z.boolean().default(false),
  askedAt: z.string().datetime().optional(),
});
export type OperatorUrgentInput = z.input<typeof operatorUrgentSchema>;

export const operatorActivityQuerySchema = z.object({
  kind: z.enum(OPERATOR_ACTIVITY_KINDS).optional(),
  before: z.string().regex(/^\d+$/).optional(),
});

// ---------------------------------------------------------------- Views

export interface OperatorWaitingItem {
  id: string;
  kind: 'MESSAGES' | 'VISAS' | 'CONFIRMATIONS' | 'SUPPORT_NEEDS' | 'ROOMS';
  urgent: boolean;
  title: string;
  detail: string;
  actionLabel: string;
  href: string;
}

export interface OperatorHomeView {
  operator: {
    id: string;
    name: string;
    status: string;
    onboardingComplete: boolean;
    licenceChecked: boolean;
    licenceExpiresAt: string | null;
    bankConnected: boolean;
    bankName: string | null;
    bankAccountLast4: string | null;
    mfaEnabled: boolean;
    agreementAcceptedAt: string | null;
  };
  seatsTakenThisYear: number;
  waiting: OperatorWaitingItem[];
  payoutOnItsWay: {
    amountMinor: string;
    currency: string;
    seatsCount: number;
  };
  departures: (CohortAdminView & { fullyPaidCount: number })[];
  packageCount: number;
}

export interface OperatorTravellerRow {
  bookingId: string;
  reference: string;
  cohortId: string;
  cohortTitle: string;
  status: string;
  traveller: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    profession: string | null;
    city: string | null;
  };
  paymentsPaid: number;
  paymentsTotal: number;
  fullyPaid: boolean;
  paidMinor: string;
  packagePriceMinor: string;
  currency: string;
  documentsApproved: number;
  documentsRequired: number;
  stage: Stage | null;
  operatorDecision: 'CONFIRMED' | 'REJECTED' | null;
  /** They have paid, and the operator still has to say whether they can take them. */
  needsConfirming: boolean;
  cancelledAt: string | null;
  roomId: string | null;
  roomName: string | null;
  supportTags: string[];
}

export interface OperatorPayoutRow {
  bookingId: string;
  reference: string;
  travellerName: string;
  cohortTitle: string;
  fullyPaidAt: string;
  operatorShareMinor: string;
  currency: string;
  status: 'IN_BANK' | 'ON_ITS_WAY';
}

export interface OperatorPayoutsView {
  inBankMinor: string;
  inBankSeats: number;
  onItsWayMinor: string;
  onItsWaySeats: number;
  stillPayingSeats: number;
  currency: string;
  sampleBreakdown: {
    travellerPaysMinor: string;
    serviceFeeMinor: string;
    operatorShareMinor: string;
  };
  bank: {
    accountName: string;
    bankName: string | null;
    accountLast4: string | null;
    subaccountCode: string | null;
  };
  rows: OperatorPayoutRow[];
}

export interface OperatorReadinessDimension {
  key: 'SEATS' | 'PAYMENTS' | 'PAPERS' | 'VISAS' | 'ROOMS' | 'SUPPORT' | 'GUIDES';
  label: string;
  done: number;
  total: number;
  note: string;
  actionLabel: string;
  href: string;
}

export interface OperatorReadinessView {
  cohortId: string;
  cohortTitle: string;
  departureDate: string;
  paymentDeadline: string;
  daysToGo: number;
  capacity: number;
  minimumSize: number;
  seatsTaken: number;
  fullyPaid: number;
  stillPaying: number;
  heldUnpaid: number;
  dimensions: OperatorReadinessDimension[];
}

export interface OperatorRoomView {
  id: string;
  name: string;
  kind: RoomKind;
  floor: string | null;
  capacity: number;
  occupants: {
    bookingId: string;
    name: string;
    reference: string;
  }[];
}

export interface OperatorRoomsView {
  cohortId: string;
  cohortTitle: string;
  unassigned: {
    bookingId: string;
    name: string;
    reference: string;
    roomNote: string | null;
  }[];
  rooms: OperatorRoomView[];
  guides: { name: string; role: string; phone: string; note?: string }[];
  requests: { bookingId: string; travellerName: string; text: string }[];
}

export interface OperatorCohortNeedRow {
  bookingId: string;
  travellerName: string;
  reference: string;
  summary: string;
  detail: string | null;
  room: string | null;
  arranged: boolean;
  replyText: string | null;
  repliedAt: string | null;
  savedAt: string;
}

export interface OperatorBroadcastView {
  id: string;
  subject: string;
  body: string;
  translatePerLanguage: boolean;
  voiceFileKey: string | null;
  recipientCount: number;
  senderName: string;
  createdAt: string;
}

export interface OperatorTripDayView {
  cohortId: string;
  cohortTitle: string;
  departureDate: string;
  travellers: {
    bookingId: string;
    name: string;
    supportTag: string | null;
    checkpoints: CheckpointKind[];
  }[];
  schedule: { time: string; label: string; detail?: string }[];
  emergencyNumbers: { label: string; phone: string }[];
}

export interface OperatorReviewsView {
  cohortId: string;
  cohortTitle: string;
  respondedCount: number;
  totalTravellers: number;
  scores: {
    key: 'guide' | 'transport' | 'hotels';
    label: string;
    average: number;
    distribution: [number, number, number, number]; // [excellent(5), good(4), fine(3), notGreat(1-2)]
  }[];
  improvementNote: string | null;
  quotes: {
    id: string;
    topic: 'GUIDES' | 'HOTELS' | 'TRAVEL' | 'GENERAL';
    text: string;
    createdAt: string;
  }[];
}

export interface OperatorBusinessView {
  id: string;
  name: string;
  city: string | null;
  contactEmail: string;
  contactPhone: string;
  about: string | null;
  licenceNumber: string;
  licenceExpiresAt: string | null;
  licenceFileKey: string | null;
  bankName: string | null;
  bankAccountLast4: string | null;
  paystackSubaccount: string | null;
  status: string;
  agreementAcceptedAt: string | null;
  team: {
    id: string;
    name: string;
    email: string | null;
    operatorRole: OperatorTeamRole;
    mfaEnrolled: boolean;
    lastActiveAt: string | null;
    isCurrentUser: boolean;
  }[];
}

export interface OperatorActivityEntry {
  id: string;
  kind: OperatorActivityKind;
  when: string;
  who: string;
  what: string;
}

export interface OperatorActivityPage {
  entries: OperatorActivityEntry[];
  next: string | null;
}

export interface OperatorCancelledView {
  cohortId: string;
  cohortTitle: string;
  cancelledAt: string;
  minimumSize: number;
  fullyPaidCount: number;
  paidToOperatorMinor: string;
  visaCostsMinor: string;
  toSendBackMinor: string;
  currency: string;
  returnByDate: string;
  checklist: {
    flightsCancelledAt: string | null;
    visaReceiptsSentAt: string | null;
    fundsReturnedAt: string | null;
  };
}
