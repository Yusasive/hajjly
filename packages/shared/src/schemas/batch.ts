import { z } from 'zod';
import { isoDate } from './common';

export const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.');

const beforeTravel = (v: { month?: string; finalPaymentDate?: string }, ctx: z.RefinementCtx) => {
  if (v.month && v.finalPaymentDate && v.finalPaymentDate >= `${v.month}-01`) {
    ctx.addIssue({ code: 'custom', path: ['finalPaymentDate'], message: 'The final payment date must be before the month of travel.' });
  }
};
const batchFields = z.object({
  name: z.string().trim().min(2).max(40),
  /** Every cohort in the batch departs in this month. */
  month: yearMonth,
  /** Last day to finish paying, for every cohort in the batch (until 23:59 in Lagos). */
  finalPaymentDate: isoDate,
});
export const createBatchSchema = batchFields.superRefine(beforeTravel);
export const updateBatchSchema = batchFields.partial().superRefine(beforeTravel);
export type CreateBatch = z.input<typeof createBatchSchema>;

export interface BatchView {
  id: string;
  name: string;
  month: string;
  finalPaymentDate: string;
}

export interface BatchAdminView extends BatchView {
  cohorts: number;
  /** Cohorts travellers can already see. While there are any, the final date can only move later. */
  published: number;
}
