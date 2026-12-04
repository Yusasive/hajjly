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
