import { z } from 'zod';

/** Integer minor units (kobo) sent as a string of digits (TRD 10.1). */
export const minorAmount = z.string().regex(/^\d{1,15}$/, 'Enter an amount in kobo, digits only.');

/** Calendar date, YYYY-MM-DD. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Not a real date.');

/** Date and time with an offset, e.g. 2027-02-01T23:59:00+01:00. */
export const isoDateTime = z.iso.datetime({ offset: true });

export const uuid = z.uuid();

export const pageQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
