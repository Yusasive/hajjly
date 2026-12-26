const DAY = 86_400_000;

export interface PlannedPayment {
  /** YYYY-MM-DD */
  date: string;
  amount: number;
}

/** "Custom" plans: pay every so many days until the final date. */
export const PLAN_INTERVALS = [7, 14, 30] as const;
export type PlanInterval = (typeof PLAN_INTERVALS)[number];
/** The most payments someone can pick by number. Weekly plans can have more. */
export const MAX_PAYMENTS = 10;
export type PlanChoice = { payments: number } | { everyDays: PlanInterval };

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const wholeDays = (start: string, end: string) => Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / DAY));

/** How many payments fit between two dates (YYYY-MM-DD) when paying every so many days. */
export const paymentsThatFit = (start: string, end: string, everyDays: number): number => Math.max(1, Math.floor((Date.parse(end) - Date.parse(start)) / DAY / everyDays) + 1);

/** The most payments that can each have a day of their own, up to 10. */
export const mostPayments = (start: string, end: string): number => Math.min(MAX_PAYMENTS, wholeDays(start, end) + 1);

/**
 * Splits a whole amount evenly over the dates. Parts are whole multiples of `unit` (100 keeps kobo
 * amounts to whole naira) and the final payment takes the remainder, so they always add up exactly.
 */
function spread(total: number, dates: string[], unit: number): PlannedPayment[] {
  const each = Math.floor(total / dates.length / unit) * unit;
  return dates.map((date, i) => ({ date, amount: i === dates.length - 1 ? total - each * (dates.length - 1) : each }));
}

/** Evenly spaced payments from the first date to the last. One payment is due on the first date. */
export function paymentPlan(total: number, count: number, start: string, end: string, unit = 1): PlannedPayment[] {
  const from = Date.parse(start);
  const days = Math.max(0, (Date.parse(end) - from) / DAY);
  return spread(total, Array.from({ length: count }, (_, i) => iso(count === 1 ? from : from + Math.round((days * i) / (count - 1)) * DAY)), unit);
}

/** The payments for a traveller's choice. The last one of a custom plan is always on the final date. */
export function planFor(total: number, choice: PlanChoice, start: string, end: string, unit = 1): PlannedPayment[] {
  if ('payments' in choice) return paymentPlan(total, Math.min(choice.payments, wholeDays(start, end) + 1), start, end, unit);
  const [from, to, step] = [Date.parse(start), Date.parse(end), choice.everyDays * DAY];
  const dates = [start];
  for (let t = from + step; t < to - step / 2; t += step) dates.push(iso(t));
  if (to > from) dates.push(end);
  return spread(total, dates, unit);
}

/** Paystack's published price for local payments, in kobo: 1.5% + ₦100 (no ₦100 under ₦2,500), never above ₦2,000. */
export const PROVIDER_RATES = { perMille: 15n, flatMinor: 10_000n, flatFromMinor: 250_000n, capMinor: 200_000n } as const;

/**
 * What to add so the provider's charge comes out of the extra and the seat payment arrives whole.
 * Passed on at cost: Hajjly adds nothing to it.
 */
export function transactionCharge(amountMinor: bigint): bigint {
  const { perMille, flatMinor, flatFromMinor, capMinor } = PROVIDER_RATES;
  const rest = 1000n - perMille;
  const gross = (flat: bigint) => (amountMinor * perMille + flat * 1000n + rest - 1n) / rest;
  const small = gross(0n);
  const charge = amountMinor + small < flatFromMinor ? small : gross(flatMinor);
  return charge > capMinor ? capMinor : charge;
}
