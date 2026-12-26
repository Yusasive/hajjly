import type { CSSProperties } from 'react';

/** One linked figure per seat. Large cohorts are drawn to scale with 20 figures. Pair it with the count in text. */
export function SeatMeter({ capacity, seatsLeft }: { capacity: number; seatsLeft: number }) {
  const figures = capacity <= 24 ? Math.max(1, capacity) : 20;
  const share = Math.min(1, Math.max(0, (capacity - seatsLeft) / Math.max(1, capacity)));
  // Whole figures only, and never look empty or full when the cohort is not.
  let taken = Math.round(share * figures);
  if (share > 0 && taken === 0) taken = 1;
  if (share < 1 && taken === figures) taken = figures - 1;
  return <div aria-hidden="true" className="hb-seats" style={{ '--n': figures, '--taken': `${(taken / figures) * 100}%` } as CSSProperties} />;
}

export const seatsText = (capacity: number, seatsLeft: number) => (seatsLeft === 0 ? `All ${capacity} seats taken` : `${seatsLeft} of ${capacity} seats left`);
