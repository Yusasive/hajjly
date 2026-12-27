import { z } from 'zod';
import { COMMUNITY_TAGS } from '../enums';
import type { Money } from '../money';
import { yearMonth, type BatchView } from './batch';
import { isoDate, isoDateTime, minorAmount, pageQuery, uuid } from './common';
import type { ChecklistItem, Inclusion, RefundRule } from './package';

export const COHORT_STATUSES = ['DRAFT', 'OPEN', 'FULL', 'CONFIRMED', 'DEPARTED', 'COMPLETED', 'CANCELLED'] as const;
export type CohortStatus = (typeof COHORT_STATUSES)[number];
/** Shown in the public cohort list. */
export const LISTED_COHORT_STATUSES: readonly CohortStatus[] = ['OPEN', 'FULL'];

// No defaults here: update schemas are .partial(), and Zod applies defaults even
// inside .partial(), which would silently overwrite fields on every edit.
const cohortFields = {
  title: z.string().trim().min(5).max(120),
  originCity: z.string().trim().max(80).optional(),
  /** OPEN (or omitted) means an Open community cohort. */
  communityTag: z.enum(COMMUNITY_TAGS).optional(),
  access: z.enum(['OPEN', 'APPLICATION']),
  departureDate: isoDate,
  returnDate: isoDate,
  capacity: z.number().int().min(1).max(500),
  minimumSize: z.number().int().min(1).max(500),
  holdHours: z.number().int().min(1).max(168),
  applicationDeadline: isoDateTime.optional(),
  /** The batch sets the payment deadline of its cohorts. Null takes the cohort out of its batch. */
  batchId: uuid.nullable().optional(),
  /** Only for a cohort outside the batches; ignored otherwise. */
  paymentDeadline: isoDateTime.optional(),
};

const creationDefaults = {
  access: cohortFields.access.default('OPEN'),
  holdHours: cohortFields.holdHours.default(48),
};

const crossChecks = (v: Partial<{ departureDate: string; returnDate: string; capacity: number; minimumSize: number }>, ctx: z.RefinementCtx) => {
  if (v.departureDate && v.returnDate && v.returnDate < v.departureDate) {
    ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'Return must be on or after departure.' });
  }
  if (v.capacity !== undefined && v.minimumSize !== undefined && v.minimumSize > v.capacity) {
    ctx.addIssue({ code: 'custom', path: ['minimumSize'], message: 'Minimum size cannot be more than capacity.' });
  }
};

/** Operator proposes a departure for one of its packages (O-03). Creates a DRAFT cohort. */
export const proposeCohortSchema = z.object({ packageId: uuid, ...cohortFields, ...creationDefaults }).superRefine((v, ctx) => {
  crossChecks(v, ctx);
  if (!v.batchId && !v.paymentDeadline) ctx.addIssue({ code: 'custom', path: ['paymentDeadline'], message: 'Choose a batch or set a payment deadline.' });
});
export type ProposeCohort = z.input<typeof proposeCohortSchema>;

/** Admin creates a cohort directly (A-02). */
export const createCohortSchema = proposeCohortSchema;
export type CreateCohort = ProposeCohort;

/** Admin edits. Structural fields can only change while DRAFT (enforced by the API). */
export const updateCohortSchema = z
  .object({
    ...cohortFields,
    packageId: uuid,
    /** WhatsApp group invite link, shown only to paid travellers (T-10). Empty string clears it. */
    groupInviteUrl: z.union([z.url().startsWith('https://'), z.literal('')]),
    womensInviteUrl: z.union([z.url().startsWith('https://'), z.literal('')]),
  })
  .partial()
  .superRefine(crossChecks);
export type UpdateCohort = z.input<typeof updateCohortSchema>;

export const cohortCancelSchema = z.object({ reason: z.string().trim().min(5).max(500) });

export const cohortListQuerySchema = pageQuery.extend({
  month: yearMonth.optional(),
  batch: uuid.optional(),
  community: z.enum(COMMUNITY_TAGS).optional(),
  minPrice: minorAmount.optional(),
  maxPrice: minorAmount.optional(),
  hasSeats: z.enum(['true', 'false']).optional(),
});
export type CohortListQuery = z.input<typeof cohortListQuerySchema>;

export interface PriceBreakdown {
  packagePrice: Money;
  serviceFee: Money;
  total: Money;
}

export interface CohortSummary {
  id: string;
  slug: string;
  title: string;
  communityTag: string | null;
  access: 'OPEN' | 'APPLICATION';
  status: CohortStatus;
  departureDate: string;
  returnDate: string;
  capacity: number;
  seatsLeft: number;
  operatorName: string;
  packageName: string;
  /** Null for a departure outside the yearly batches. */
  batch: Pick<BatchView, 'id' | 'name'> | null;
  price: PriceBreakdown;
}

export interface CohortDetail extends CohortSummary {
  inclusions: Inclusion[];
  termsMarkdown: string;
  termsVersion: number;
  refundSchedule: RefundRule[];
  refundPolicy: string[];
  documentChecklist: ChecklistItem[];
  holdHours: number;
  applicationDeadline: string | null;
  paymentDeadline: string;
  operator: { name: string; licenceNumber: string };
}

export interface SeatCount {
  cohortId: string;
  status: CohortStatus;
  capacity: number;
  seatsLeft: number;
}

/** Staff and operator view: includes drafts and internal fields. */
export interface CohortAdminView extends CohortSummary {
  packageId: string;
  operatorId: string;
  originCity: string | null;
  minimumSize: number;
  seatsTaken: number;
  seatsPaid: number;
  holdHours: number;
  applicationDeadline: string | null;
  paymentDeadline: string;
  hasGroupInvite: boolean;
  hasWomensInvite: boolean;
  hasTripInfo: boolean;
  /** Reasons publishing would be refused right now (empty when publishable). */
  publishBlockers: string[];
  createdAt: string;
}
