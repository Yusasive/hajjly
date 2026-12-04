import type { ChecklistItem, RefundRule } from '@hajjly/shared';

export interface PublishFacts {
  now: Date;
  cohort: {
    title: string;
    access: 'OPEN' | 'APPLICATION';
    departureDate: Date;
    returnDate: Date;
    capacity: number;
    minimumSize: number;
    applicationDeadline: Date | null;
    paymentDeadline: Date;
  };
  pkg: {
    priceMinor: bigint;
    serviceFeeMinor: bigint;
    termsMarkdown: string;
    refundSchedule: RefundRule[];
    documentChecklist: ChecklistItem[];
  };
  operator: {
    name: string;
    status: string;
    paystackSubaccount: string | null;
    licenceExpiresAt: Date | null;
  };
}

/**
 * Everything that must be true before a cohort is shown to travellers
 * (TRD 5.2 DRAFT -> OPEN guard, plus PRD 7.1 rule 5: price, inclusions and
 * refund terms are known before any payment). Returns human-readable reasons;
 * an empty list means the cohort can be published.
 */
export function publishBlockers({ now, cohort, pkg, operator }: PublishFacts): string[] {
  const out: string[] = [];

  if (operator.status !== 'ACTIVE') out.push(`${operator.name} is not an active operator yet.`);
  if (!operator.paystackSubaccount) out.push(`${operator.name} has no Paystack subaccount, so payments could not settle to them.`);
  if (operator.licenceExpiresAt && operator.licenceExpiresAt < cohort.returnDate) out.push(`${operator.name}'s licence expires before this trip returns.`);

  if (pkg.priceMinor <= 0n) out.push('The package has no price.');
  if (pkg.serviceFeeMinor <= 0n) out.push('Set the Hajjly service fee on the package.');
  if (pkg.termsMarkdown.trim().length < 50) out.push('The package terms are missing.');
  if (!pkg.refundSchedule.some((r) => r.daysBeforeDepartureMin === 0)) out.push('The refund schedule does not cover cancellations close to departure.');
  if (!pkg.documentChecklist.some((d) => d.required)) out.push('The document checklist has no required items.');

  if (cohort.departureDate <= now) out.push('The departure date has passed.');
  if (cohort.returnDate < cohort.departureDate) out.push('The return date is before departure.');
  if (cohort.paymentDeadline <= now) out.push('The payment deadline has passed.');
  if (cohort.paymentDeadline >= cohort.departureDate) out.push('The payment deadline must be before departure.');
  if (cohort.minimumSize < 1 || cohort.minimumSize > cohort.capacity) out.push('The minimum size must be between 1 and the capacity.');

  if (cohort.access === 'APPLICATION') {
    if (!cohort.applicationDeadline) out.push('Community cohorts need an application deadline.');
    else {
      if (cohort.applicationDeadline <= now) out.push('The application deadline has passed.');
      if (cohort.applicationDeadline > cohort.paymentDeadline) out.push('The application deadline must be on or before the payment deadline.');
    }
  }

  return out;
}
