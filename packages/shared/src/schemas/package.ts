import { z } from 'zod';
import { DEFAULT_REFUND_SCHEDULE, STANDARD_UMRAH_CHECKLIST } from '../catalogue-defaults';
import { minorAmount } from './common';

export { DEFAULT_REFUND_SCHEDULE, STANDARD_UMRAH_CHECKLIST };

export const inclusionSchema = z.object({
  label: z.string().trim().min(1).max(80),
  detail: z.string().trim().max(300).default(''),
});
export type Inclusion = z.output<typeof inclusionSchema>;

/** One row of a refund schedule: applies when cancelling at least this many days before departure. */
export const refundRuleSchema = z.object({
  daysBeforeDepartureMin: z.number().int().min(0).max(365),
  percentOfPackage: z.number().int().min(0).max(100),
  serviceFeeRefundable: z.boolean(),
});
export type RefundRule = z.output<typeof refundRuleSchema>;

export const refundScheduleSchema = z
  .array(refundRuleSchema)
  .min(1)
  .max(10)
  .superRefine((rows, ctx) => {
    const days = rows.map((r) => r.daysBeforeDepartureMin);
    if (new Set(days).size !== days.length) ctx.addIssue({ code: 'custom', message: 'Each row needs a different number of days.' });
    if (!days.includes(0)) ctx.addIssue({ code: 'custom', message: 'Add a row for 0 days so every cancellation date is covered.' });
  })
  .transform((rows) => [...rows].sort((a, b) => b.daysBeforeDepartureMin - a.daysBeforeDepartureMin));

export const checklistItemSchema = z.object({
  type: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'Use UPPER_SNAKE_CASE, e.g. PASSPORT.'),
  label: z.string().trim().min(1).max(120),
  required: z.boolean(),
  notes: z.string().trim().max(300).optional(),
  /** Form, not upload (e.g. next of kin details). */
  kind: z.enum(['UPLOAD', 'FORM']).default('UPLOAD'),
});
export type ChecklistItem = z.output<typeof checklistItemSchema>;

// No top-level defaults here: Zod applies defaults inside .partial(), so an edit
// that only renamed a package would reset its checklist. Defaults go on create only.
const packageFields = {
  name: z.string().trim().min(3).max(120),
  originCity: z.string().trim().max(80).optional(),
  airline: z.string().trim().max(120).optional(),
  madinahHotel: z.string().trim().max(160).optional(),
  madinahNights: z.number().int().min(0).max(30).optional(),
  makkahHotel: z.string().trim().max(160).optional(),
  makkahNights: z.number().int().min(0).max(30).optional(),
  inclusions: z.array(inclusionSchema).min(1).max(20),
  /** Operator's package price in kobo. The Hajjly service fee is set separately by admin. */
  priceMinor: minorAmount.refine((v) => BigInt(v) > 0n, 'The price must be more than zero.'),
  currency: z.literal('NGN'),
  termsMarkdown: z.string().trim().min(50, 'Write out the full terms (at least 50 characters).').max(20_000),
  refundSchedule: refundScheduleSchema,
  documentChecklist: z.array(checklistItemSchema).min(1).max(20),
};

export const createPackageSchema = z.object({
  ...packageFields,
  currency: packageFields.currency.default('NGN'),
  documentChecklist: packageFields.documentChecklist.default(STANDARD_UMRAH_CHECKLIST),
});
export type CreatePackage = z.input<typeof createPackageSchema>;

export const updatePackageSchema = z.object(packageFields).partial();
export type UpdatePackage = z.input<typeof updatePackageSchema>;

export const setServiceFeeSchema = z.object({ serviceFeeMinor: minorAmount });

export interface PackageView {
  id: string;
  operatorId: string;
  operatorName: string;
  name: string;
  originCity: string | null;
  airline: string | null;
  madinahHotel: string | null;
  madinahNights: number | null;
  makkahHotel: string | null;
  makkahNights: number | null;
  inclusions: Inclusion[];
  priceMinor: string;
  serviceFeeMinor: string;
  currency: string;
  termsMarkdown: string;
  refundSchedule: RefundRule[];
  documentChecklist: ChecklistItem[];
  version: number;
  /** True when a published cohort uses it: operators can no longer edit it. */
  locked: boolean;
  updatedAt: string;
}
