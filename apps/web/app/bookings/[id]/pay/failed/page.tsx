'use client';

import type { PayChannel } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { BookingState, needsMove } from '@/components/traveller/booking-state';
import { Paused } from '@/components/traveller/paused';
import { errorText, Loading, PageHead, Panel, Pills } from '@/components/traveller/ui';
import { useSiteStatus } from '@/lib/care';
import { useCheckout } from '@/lib/checkout';
import { dayAndTime, longDate, naira, weekday } from '@/lib/format';
import { useMe } from '@/lib/session';
import { messageLink, nextPayment, useBooking } from '@/lib/traveller';
import { toast } from '@/lib/toast';

const WAYS: [PayChannel, string, string][] = [
  ['card', 'Another card', 'You’ll add it on our licensed payment partner’s page.'],
  ['bank_transfer', 'Bank transfer', 'You’ll get an account number that’s only for this payment. Never pay into a personal account.'],
  ['ussd', 'USSD', 'You’ll get a code to dial from the phone linked to your bank.'],
];

/** The bank said no, or the payment never arrived: what happened, and other ways to pay. */
export default function PayFailedPage() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  const me = useMe();
  const pause = useSiteStatus().data?.pause;
  const checkout = useCheckout(id);
  const [way, setWay] = useState<PayChannel>('card');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  if (booking.error) return <Notice tone="error">{errorText(booking.error, 'We couldn’t load your payments.')}</Notice>;
  const b = booking.data;
  if (!b) return <Loading />;
  const next = nextPayment(b);
  if (!['HELD', 'PAID'].includes(b.status) || needsMove(b)) return <BookingState booking={b} />;
  const back = b.status === 'HELD' ? `/bookings/${id}` : `/bookings/${id}/pay`;
  // Nothing left to pay, or a first payment before they have chosen a plan.
  if (!next || (b.status === 'HELD' && !b.termsAcceptedAt)) {
    return (
      <div className="tp-page">
        <PageHead title={next ? 'You haven’t started a payment' : 'Nothing more to pay'}>{b.cohort.title}</PageHead>
        <Link href={back} className="tp-b">{next ? 'Choose how to pay' : 'Back to payments'}</Link>
      </div>
    );
  }

  const failed = !!b.lastPayment?.failed;
  const needsEmail = !me.data?.email;
  const pay = async () => {
    setError(undefined);
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Add an email address for your receipt.');
    setBusy(true);
    try {
      await checkout('NEXT', next.id, needsEmail ? email : undefined, way);
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };
  return (
    <div className="tp-page">
      <PageHead title={failed ? 'Your payment didn’t go through' : 'If your payment didn’t go through'}>
        {b.status === 'HELD' ? `We’re holding your seat${b.holdExpiresAt ? ` until ${dayAndTime(b.holdExpiresAt)}` : ''}.` : `Your seat is safe. ${naira(next.amount)} is still due on ${weekday(next.dueDate)}.`}
      </PageHead>
      {pause ? <Paused booking={b} pause={pause} /> : (
        <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
          <Panel title="Pay another way">
            <Pills label="How do you want to pay?" options={WAYS.map(([k, t]) => [k, t] as const)} on={(v) => v === way} onPick={(v) => { setWay(v); setError(undefined); }} />
            <p aria-live="polite">{WAYS.find(([k]) => k === way)![2]}</p>
            {needsEmail && <Field label="Email for your receipt" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
            {error && <Notice tone="error">{error}</Notice>}
            <Button block loading={busy} onClick={pay}>Pay {naira(next.amount)}</Button>
            <p className="tp-soft">Plus a transaction charge of {naira(next.charge)}.</p>
          </Panel>
          <div>
            <Panel title="What happened">
              {failed ? (
                <>
                  <p>The payment was refused or never finished. That can be a limit, a wrong PIN or not enough in the account. We don’t see which.</p>
                  <p><strong className="font-semibold">We haven’t received anything from it.</strong> If your bank shows money going out, it usually comes back by itself within a few days.</p>
                </>
              ) : <p>We don’t have a failed payment for you. If you’ve just paid, give it a few minutes: Payments updates by itself. Please don’t pay twice.</p>}
              <Link href={back} className="tp-link">{b.status === 'HELD' ? 'Back to my seat' : 'Back to payments'}</Link>
            </Panel>
            <Panel title="Did it leave your account?">
              <p>Send us the receipt from your bank and we’ll trace it. Please don’t pay twice.</p>
              <Link href={messageLink('paid', id)} className="tp-b tp-pale">Message us</Link>
            </Panel>
            {b.status === 'PAID' && (
              <Panel title={`Can’t pay by ${longDate(next.dueDate, false)}?`}>
                <p>Ask for more time before the date, or let family help with this payment.</p>
                <div className="tp-row">
                  <Link href={`/bookings/${id}/pay#more-time`} className="tp-link">Ask for more time</Link>
                  <Link href={`/bookings/${id}/pay/family`} className="tp-link">Let family help</Link>
                </div>
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
