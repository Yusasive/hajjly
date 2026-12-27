'use client';

import { describeRefundSchedule, type BookingView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useState } from 'react';
import { SimpleMarkdown } from '@/components/simple-markdown';
import { api } from '@/lib/api';
import { useSiteStatus } from '@/lib/care';
import { useCheckout } from '@/lib/checkout';
import { longDate, naira } from '@/lib/format';
import { useMe } from '@/lib/session';
import { lagosToday } from '@/lib/traveller';
import { toast } from '@/lib/toast';
import { Paused } from './paused';
import { kobo, PlanPicker, usePlan } from './plan';
import { errorText, Facts, Panel } from './ui';

export const priceRows = (b: BookingView): [string, string][] => [
  [`Package, paid to ${b.cohort.operatorName}`, naira(b.price.packagePrice)],
  ['Hajjly service fee', naira(b.price.serviceFee)],
];

export function RefundTerms({ booking: b }: { booking: BookingView }) {
  return <ul className="tp-dots">{describeRefundSchedule(b.refundSchedule).map((l) => <li key={l}>{l}</li>)}</ul>;
}

export function TermsText({ booking: b }: { booking: BookingView }) {
  return (
    <details>
      <summary className="tp-link">Read the full terms (version {b.termsVersion})</summary>
      <div className="tp-terms" tabIndex={0} role="region" aria-label="Full terms"><SimpleMarkdown source={b.termsMarkdown} /></div>
    </details>
  );
}

/** Miss, cancel, refund: the three rules that matter, in plain words. */
export function TermsInShort() {
  return (
    <ul className="tp-dots">
      <li>If the trip is cancelled or doesn’t fill, you get the full price of your seat back.</li>
      <li>If you cancel, what comes back depends on how close you are to flying.</li>
      <li>If you miss a payment, you move to another batch, and pay the difference if it costs more.</li>
    </ul>
  );
}

/**
 * P-01 / PRD 7.1 rule 5: the price, the payment dates and the refund terms are
 * shown and accepted before any payment is requested. Then off to the payment partner.
 */
export function PayPanel({ booking }: { booking: BookingView }) {
  const pause = useSiteStatus().data?.pause;
  return pause ? <Paused booking={booking} pause={pause} /> : <PlanAndPay booking={booking} />;
}

function PlanAndPay({ booking: b }: { booking: BookingView }) {
  const me = useMe();
  const state = usePlan(Number(b.price.total.amountMinor), lagosToday(), b.cohort.finalPaymentDate, b.termsAcceptedAt ? b.plan.instalments.length || 6 : 6);
  const { choice, dates, charge } = state.plan;
  const checkout = useCheckout(b.id);
  const [agreed, setAgreed] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const needsEmail = !me.data?.email;
  const first = dates[0]!.amount;

  const pay = async () => {
    setError(undefined);
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Add an email address for your receipt.');
    if (!agreed) return setError('Tick the box to accept the price and terms.');
    setBusy(true);
    try {
      await api(`/bookings/${b.id}/accept-terms`, { method: 'POST', body: { termsVersion: b.termsVersion, plan: choice } });
      await checkout('NEXT', JSON.stringify(choice), needsEmail ? email : undefined);
    } catch (err) {
      setBusy(false);
      toast.error(errorText(err));
    }
  };

  return (
    <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
      <Panel title="How do you want to pay?">
        <PlanPicker state={state} firstLabel="Today" />
      </Panel>
      <Panel title="What you’re agreeing to">
        <Facts rows={priceRows(b)} total={['Total', naira(b.price.total)]} />
        <TermsInShort />
        <details>
          <summary className="tp-link">What comes back if I cancel</summary>
          <RefundTerms booking={b} />
        </details>
        <TermsText booking={b} />
        {needsEmail && <Field label="Email for your receipt" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
        <label className="tp-check">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I accept the price, the payment dates and the refund terms.</span>
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button block loading={busy} onClick={pay}>Pay {kobo(first)}</Button>
        <p className="tp-soft">
          {kobo(BigInt(first) + charge)} today with the transaction charge.{' '}
          {dates.length > 1 && `${dates.length} payments, the last on ${longDate(dates.at(-1)!.date, false)}. `}
          You’ll finish on our licensed payment partner’s page.
        </p>
        {/* ac10-disclaimer */}
        <p className="tp-soft">Hajjly never holds the package price: it goes to your operator with each payment.</p>
      </Panel>
    </div>
  );
}
