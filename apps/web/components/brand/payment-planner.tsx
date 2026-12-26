'use client';

import { paymentPlan, paymentsThatFit, type BatchView } from '@hajjly/shared';
import { useId, useState } from 'react';
import { longDate, monthName } from '@/lib/format';

const naira = (v: number) => `₦${v.toLocaleString('en-NG')}`;
const EVERY = { Weekly: 7, 'Every two weeks': 14, Monthly: 30 } as const;
const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 'Custom'] as const;
type Count = (typeof COUNTS)[number];
type Often = keyof typeof EVERY;

function Pills<T extends string | number>({ label, options, value, onPick, text = String }: { label: string; options: readonly T[]; value: T; onPick: (v: T) => void; text?: (v: T) => string }) {
  const id = useId();
  return (
    <div className="hb-stack gap-2.5">
      <span id={id} className="font-semibold">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o} type="button" className="hb-pill" aria-pressed={o === value} onClick={() => onPick(o)}>
            {text(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Works out example payments up to a batch's final date. An illustration only: it books nothing. */
export function PaymentPlanner({ batches, today }: { batches: BatchView[]; today: string }) {
  const [batchId, setBatch] = useState(batches[0]!.id);
  const [count, setCount] = useState<Count>(6);
  const [often, setOften] = useState<Often>('Monthly');
  const [price, setPrice] = useState(3_600_000);

  const batch = batches.find((b) => b.id === batchId) ?? batches[0]!;
  const n = count === 'Custom' ? paymentsThatFit(today, batch.finalPaymentDate, EVERY[often]) : count;
  const plan = paymentPlan(price, n, today, batch.finalPaymentDate).map((p, i) => ({ mark: String(i + 1), date: longDate(p.date, false), amount: p.amount }));
  const rows = n <= 10 ? plan : [...plan.slice(0, 4), { mark: '+', date: `Then ${n - 5} more like this`, amount: plan[4]!.amount }, plan[n - 1]!];

  return (
    <div className="hb-harbour hb-two hb-two-start rounded-[32px] p-[clamp(24px,4.6vw,60px)]">
      <div className="hb-stack gap-7">
        <div className="hb-stack gap-3.5">
          <h2 className="hb-h2">Pay your way, before your batch closes</h2>
          <p className="hb-big text-[#d5e1e4]">All at once, or in instalments that suit you. We split the price up to your deadline. No interest, ever.</p>
        </div>
        <Pills label="Which batch?" options={batches.map((b) => b.id)} value={batch.id} onPick={setBatch} text={(id) => batches.filter((b) => b.id === id).map((b) => `${b.name}, ${monthName(b.month, false)}`).join()} />
        <Pills label="How many payments?" options={COUNTS} value={count} onPick={setCount} text={(c) => (c === 1 ? 'Pay in full' : String(c))} />
        {count === 'Custom' && <Pills label="How often do you want to pay?" options={Object.keys(EVERY) as Often[]} value={often} onPick={setOften} />}
        <label className="hb-stack max-w-80 gap-2.5 font-semibold">
          Example price, in naira
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className="hb-input"
            value={price.toLocaleString('en-NG')}
            onChange={(e) => setPrice(Math.min(Number(e.target.value.replace(/\D/g, '')), 99_999_999))}
          />
        </label>
      </div>
      <div className="hb-plan">
        <div aria-live="polite" className="hb-stack gap-1">
          <span className="text-[clamp(26px,2.7vw,36px)] font-semibold leading-tight">{n === 1 ? `${naira(price)} once` : `${n} payments of ${naira(plan[0]!.amount)}`}</span>
          <span className="hb-soft">{n === 1 ? 'Paid in full, and you’re done' : `The first confirms your seat, the last is by ${longDate(batch.finalPaymentDate)}`}</span>
        </div>
        <ol className="hb-stack gap-1.5">
          {rows.map((r, i) => (
            <li key={r.mark}>
              <span className="hb-arch hb-plan-mark" data-kind={r.mark === '+' ? 'more' : i === rows.length - 1 ? 'last' : undefined} aria-hidden="true">
                {r.mark}
              </span>
              <span className="min-w-0 flex-1">{r.date}</span>
              <span className="whitespace-nowrap font-semibold">{naira(r.amount)}</span>
            </li>
          ))}
        </ol>
        <p className="rounded-2xl bg-[#e6edee] px-[18px] py-4 text-[17px]">You pay the package price and our service fee, plus the payment provider’s charge on each payment. Hajjly adds nothing to it. Fewer payments means fewer charges.</p>
        <p className="text-base text-[#45666f]">This is an example, as if you booked on {longDate(today)}. Your real dates and amounts show before you pay.</p>
      </div>
    </div>
  );
}
