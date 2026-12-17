import type { RefundRule } from './schemas/package';

/**
 * Plain-language refund policy shown before any payment (PRD 7.4, TRD 12.3).
 * Rows are sorted from earliest to latest cancellation.
 */
export function describeRefundSchedule(schedule: RefundRule[]): string[] {
  const rows = [...schedule].sort((a, b) => b.daysBeforeDepartureMin - a.daysBeforeDepartureMin);
  const lines = rows.map((row, i) => {
    const prev = rows[i - 1];
    let when: string;
    if (i === 0) when = row.daysBeforeDepartureMin === 0 ? 'Any time before departure' : `Cancel ${row.daysBeforeDepartureMin} days or more before departure`;
    else if (row.daysBeforeDepartureMin === 0) when = `Cancel less than ${prev!.daysBeforeDepartureMin} days before departure`;
    else when = `Cancel ${row.daysBeforeDepartureMin} to ${prev!.daysBeforeDepartureMin - 1} days before departure`;

    const pkg = row.percentOfPackage === 0 ? 'no refund of the package price' : row.percentOfPackage === 100 ? 'the full package price is refunded' : `${row.percentOfPackage}% of the package price is refunded`;
    const fee = row.serviceFeeRefundable ? 'the Hajjly service fee is refunded' : 'the Hajjly service fee is not refunded';
    return `${when}: ${pkg}, and ${fee}.`;
  });

  return [
    ...lines,
    'If the cohort is cancelled or does not reach its minimum size, everything you paid is refunded, or you can move to another cohort for free.',
    "If your visa is refused, the package price is refunded less any costs the operator has already incurred, as listed in the terms.",
  ];
}

// ------------------------------------------------------------------ Refund calculator (TRD 7.6, PRD 7.4)

/** Why money goes back. Everything but TRAVELLER and VISA_REFUSED is a full refund. */
export const REFUND_CAUSES = ['TRAVELLER', 'COHORT_CANCELLED', 'VISA_REFUSED', 'OPERATOR_REJECTED', 'PAYMENT_ISSUE'] as const;
export type RefundCause = (typeof REFUND_CAUSES)[number];

export const REFUND_STATUSES = ['REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REJECTED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** Refunds that still count against what was paid (not rejected, not failed). */
export const LIVE_REFUND_STATUSES: readonly RefundStatus[] = ['REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED'];

export interface RefundInput {
  cause: RefundCause;
  schedule: RefundRule[];
  packagePriceMinor: bigint;
  serviceFeeMinor: bigint;
  /** What the traveller actually paid for this booking. */
  paidMinor: bigint;
  /** Earlier refunds that are not rejected or failed. */
  alreadyRefundedMinor: bigint;
  /** YYYY-MM-DD */
  departureDate: string;
  at: Date;
  /** VISA_REFUSED only: costs the operator has already incurred, per the terms. */
  operatorCostsMinor?: bigint;
}

export interface RefundCalculation {
  cause: RefundCause;
  amountMinor: string;
  packageRefundMinor: string;
  serviceFeeRefundMinor: string;
  daysBeforeDeparture: number;
  /** The schedule row used, for TRAVELLER refunds. */
  rule: RefundRule | null;
  operatorCostsMinor: string | null;
  /** True when the result was reduced to what is left after earlier refunds. */
  capped: boolean;
  explanation: string;
}

const DAY_MS = 86_400_000;

/** Whole days from `at` until the start of the departure date (UTC). Negative after departure. */
export function daysBeforeDeparture(departureDate: string, at: Date): number {
  return Math.floor((Date.parse(`${departureDate}T00:00:00Z`) - at.getTime()) / DAY_MS);
}

/** The schedule row for a cancellation this many days out: the highest minimum that is not above it. */
export function ruleFor(schedule: RefundRule[], days: number): RefundRule | null {
  return [...schedule].sort((a, b) => b.daysBeforeDepartureMin - a.daysBeforeDepartureMin).find((r) => days >= r.daysBeforeDepartureMin) ?? null;
}

const naira = (minor: bigint) => `₦${(Number(minor) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * Pure and exact (bigint kobo). Used for the staff preview, the traveller's
 * quote and the refund itself, so all three always agree.
 */
export function calculateRefund(i: RefundInput): RefundCalculation {
  const days = daysBeforeDeparture(i.departureDate, i.at);
  let pkg: bigint;
  let fee: bigint;
  let rule: RefundRule | null = null;
  let explanation: string;

  switch (i.cause) {
    case 'COHORT_CANCELLED':
    case 'OPERATOR_REJECTED':
    case 'PAYMENT_ISSUE':
      pkg = i.packagePriceMinor;
      fee = i.serviceFeeMinor;
      explanation = {
        COHORT_CANCELLED: 'The cohort was cancelled, so everything paid is refunded.',
        OPERATOR_REJECTED: 'The operator could not accept the booking, so everything paid is refunded.',
        PAYMENT_ISSUE: 'The payment could not be honoured, so it is refunded in full.',
      }[i.cause];
      break;
    case 'VISA_REFUSED': {
      const costs = i.operatorCostsMinor ?? 0n;
      pkg = i.packagePriceMinor > costs ? i.packagePriceMinor - costs : 0n;
      fee = 0n;
      explanation = costs > 0n ? `Visa refused: the package price less ${naira(costs)} the operator has already spent. The service fee is not refunded.` : 'Visa refused: the full package price. The service fee is not refunded.';
      break;
    }
    case 'TRAVELLER': {
      rule = ruleFor(i.schedule, days);
      const pct = BigInt(rule?.percentOfPackage ?? 0);
      pkg = (i.packagePriceMinor * pct) / 100n; // floor to the kobo
      fee = rule?.serviceFeeRefundable ? i.serviceFeeMinor : 0n;
      explanation = rule
        ? `Cancelled ${days} day${days === 1 ? '' : 's'} before departure: ${rule.percentOfPackage}% of the package price${rule.serviceFeeRefundable ? ' and the service fee' : ''}.`
        : 'Cancelled after departure: nothing is refundable under the terms.';
      break;
    }
  }

  const left = i.paidMinor - i.alreadyRefundedMinor;
  const wanted = pkg + fee;
  const amount = wanted > left ? (left > 0n ? left : 0n) : wanted;
  return {
    cause: i.cause,
    amountMinor: amount.toString(),
    packageRefundMinor: pkg.toString(),
    serviceFeeRefundMinor: fee.toString(),
    daysBeforeDeparture: days,
    rule,
    operatorCostsMinor: i.cause === 'VISA_REFUSED' ? (i.operatorCostsMinor ?? 0n).toString() : null,
    capped: amount < wanted,
    explanation: amount < wanted ? `${explanation} Limited to ${naira(amount)}, what is left after earlier refunds.` : explanation,
  };
}
