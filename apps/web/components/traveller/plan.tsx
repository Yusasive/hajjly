'use client';

import { mostPayments, planFor, transactionCharge, type BookingView, type PlanChoice, type PlanInterval, type PlannedPayment } from '@hajjly/shared';
import { useId, useMemo, useState } from 'react';
import { longDate, naira } from '@/lib/format';

const EVERY: [PlanInterval, string][] = [[7, 'Weekly'], [14, 'Every 2 weeks'], [30, 'Monthly']];

export const kobo = (v: number | bigint) => naira({ amountMinor: String(v), currency: 'NGN' });

export interface Plan { choice: PlanChoice; dates: PlannedPayment[]; charge: bigint }

/** The payments someone is choosing, worked out exactly as the server will. */
export function usePlan(totalMinor: number, start: string, end: string, initial = 6) {
  const [count, setCount] = useState<number | 'custom'>(initial);
  const [every, setEvery] = useState<PlanInterval>(30);
  const most = mostPayments(start, end);
  const picked = count === 'custom' ? count : Math.min(count, most);
  const plan = useMemo<Plan>(() => {
    const choice: PlanChoice = picked === 'custom' ? { everyDays: every } : { payments: picked };
    const dates = totalMinor > 0 ? planFor(totalMinor, choice, start, end, 100) : [];
    return { choice, dates, charge: dates.length ? transactionCharge(BigInt(dates[0]!.amount)) : 0n };
  }, [picked, every, totalMinor, start, end]);
  return { plan, count: picked, setCount, every, setEvery, most };
}

function Choice<T>({ label, options, value, onPick }: { label: string; options: [T, string][]; value: T; onPick: (v: T) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2.5">
      <span id={id} className="font-semibold">{label}</span>
      <div role="group" aria-labelledby={id} className="tp-pills tp-tight">
        {options.map(([v, text]) => <button key={text} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>)}
      </div>
    </div>
  );
}

export function PlanPicker({ state: s, label = 'How many payments?', max = 10, firstLabel }: { state: ReturnType<typeof usePlan>; label?: string; max?: number; firstLabel?: string }) {
  const [all, setAll] = useState(false);
  const n = Math.min(max, s.most);
  const { dates, charge } = s.plan;
  const shown = all || dates.length <= 7 ? dates : dates.slice(0, 5);
  return (
    <>
      <Choice<number | 'custom'>
        label={label}
        value={s.count}
        onPick={s.setCount}
        options={[...Array.from({ length: n }, (_, i): [number, string] => [i + 1, i ? String(i + 1) : 'All now']), ...(max === 10 && n > 2 ? [['custom', 'Custom'] as ['custom', string]] : [])]}
      />
      {s.count === 'custom' && <Choice label="How often?" options={EVERY} value={s.every} onPick={s.setEvery} />}
      <ol className="tp-plan" aria-label="Payment dates" aria-live="polite">
        {shown.map((d, i) => (
          <li key={d.date} data-next={i === 0 || undefined}>
            <div>
              <span className="hb-arch" aria-hidden="true">{i + 1}</span>
              <span>{i === 0 && firstLabel ? firstLabel : longDate(d.date, false)}</span>
              <strong>{kobo(d.amount)}</strong>
            </div>
          </li>
        ))}
      </ol>
      {shown.length < dates.length && <button type="button" className="tp-link" onClick={() => setAll(true)}>Show all {dates.length} payments</button>}
      <p className="tp-soft">
        No interest. A transaction charge of {kobo(charge)} is added to {dates.length === 1 ? 'the payment' : 'each payment, so fewer payments cost you less'}. The payment company keeps it, so it can’t be refunded.
      </p>
    </>
  );
}

/** One doorway per payment: done, next, later. */
export function Doors({ booking: b }: { booking: BookingView }) {
  const parts = b.plan.instalments;
  const done = parts.filter((i) => i.paidAt).length;
  return (
    <div className="flex flex-col gap-3">
      {parts.length <= 10 ? (
        <div className="tp-doors" role="img" aria-label={`${done} of ${parts.length} payments made`}>
          {parts.map((i, n) => <span key={i.id} className="hb-arch" data-at={n < done ? 'done' : n === done ? 'next' : undefined}>{n < done ? '✓' : n + 1}</span>)}
        </div>
      ) : <p className="text-[21px]">{done} of {parts.length} payments made</p>}
      <div className="tp-row justify-between">
        <span>{naira(b.plan.paid)} paid</span>
        <span>{naira(b.plan.left)} left, by {longDate(parts.at(-1)!.dueDate, false)}</span>
      </div>
    </div>
  );
}
