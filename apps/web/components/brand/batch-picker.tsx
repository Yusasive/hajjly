'use client';

import type { BatchView } from '@hajjly/shared';
import { useState, type ReactNode } from 'react';
import { longDate, monthName } from '@/lib/format';

/** Switches between the batches' cohorts, which the server has already rendered. */
export function BatchPicker({ batches, initial, panels }: { batches: BatchView[]; initial: number; panels: ReactNode[] }) {
  const [picked, setPicked] = useState(initial);
  return (
    <>
      <div role="group" aria-label="Batch" className="hb-auto" style={{ '--min': '240px', gap: 14 } as React.CSSProperties}>
        {batches.map((b, i) => (
          <button key={b.id} type="button" className="hb-batch" aria-pressed={i === picked} onClick={() => setPicked(i)}>
            <span className="hb-serif text-[28px] leading-[1.15]">{b.name}</span>
            <span className="font-semibold">{monthName(b.month)}</span>
            <span>Final payment by {longDate(b.finalPaymentDate)}</span>
          </button>
        ))}
      </div>
      {panels.map((panel, i) => (
        <div key={batches[i]!.id} hidden={i !== picked} className={picked === initial ? undefined : 'ui-rise'}>
          {panel}
        </div>
      ))}
    </>
  );
}
