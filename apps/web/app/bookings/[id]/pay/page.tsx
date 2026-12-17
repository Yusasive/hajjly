'use client';

import { describeRefundSchedule, type BookingView, type PaymentStart } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SimpleMarkdown } from '@/components/simple-markdown';
import { api, ApiClientError } from '@/lib/api';
import { formatDateTime, money } from '@/lib/format';
import { useMe } from '@/lib/session';

/**
 * P-01 / PRD 7.1 rule 5: the total, what it includes and the refund terms are
 * shown and accepted before any payment is requested. Then off to Paystack.
 */
export default function PayPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useMe();
  const booking = useQuery({ queryKey: ['booking', id], queryFn: () => api<BookingView>(`/bookings/${id}`), enabled: !!me.data });
  const [agreed, setAgreed] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // One key per visit: a double click or retry cannot open two checkouts.
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=/bookings/${id}/pay`);
  }, [me.data, router, id]);

  const b = booking.data;
  if (!b || !me.data) return <div className="mx-auto max-w-3xl px-5 py-12" aria-busy>Loading…</div>;
  if (b.status !== 'HELD') {
    return (
      <div className="mx-auto max-w-3xl px-5 py-12">
        <Notice>This booking is not waiting for payment. <Link href={`/bookings/${id}`} className="font-medium underline">Back to your booking</Link></Notice>
      </div>
    );
  }
  const needsEmail = !me.data.email;

  const pay = async () => {
    setError(undefined);
    if (!agreed) return setError('Please confirm you have read and accept the price and terms.');
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Add an email address for your receipt.');
    setBusy(true);
    try {
      if (!b.termsAcceptedAt) await api(`/bookings/${id}/accept-terms`, { method: 'POST', body: { termsVersion: b.termsVersion } });
      const start = await api<PaymentStart>(`/bookings/${id}/payments`, { method: 'POST', body: needsEmail ? { email } : {}, headers: { 'idempotency-key': idempotencyKey } });
      window.location.assign(start.authorizationUrl);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');
    }
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href={`/bookings/${id}`} className="text-xs font-semibold text-[#0d6b47] hover:underline">← Back to booking</Link>
        <p className="mt-1 text-xs font-bold uppercase tracking-wider text-[#5c7267]">Booking {b.reference}</p>
        <h1 className="font-serif text-2xl font-semibold text-[#11241c] sm:text-3xl">Review and pay</h1>
        <p className="text-sm text-[#5c7267]">{b.cohort.title} · your seat is held until {b.holdExpiresAt ? formatDateTime(b.holdExpiresAt) : '—'}</p>
      </div>

      <Card className="flex flex-col gap-3">
        <h2 className="font-sans text-lg font-semibold">What you are paying for</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between"><dt className="text-ink/70">Package price, paid to {b.cohort.operatorName}</dt><dd>{money(b.price.packagePrice)}</dd></div>
          <div className="flex justify-between"><dt className="text-ink/70">Hajjly service fee</dt><dd>{money(b.price.serviceFee)}</dd></div>
          <div className="flex justify-between border-t border-ink/10 pt-2 text-lg font-semibold"><dt>Total</dt><dd>{money(b.price.total)}</dd></div>
        </dl>
        {/* ac10-disclaimer */}
        <p className="text-sm text-ink/70">{/* ac10-disclaimer */}This pays for one seat in this cohort. It is not a deposit or savings, and Hajjly never holds it: Paystack settles the package price to the operator.</p>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-sans text-lg font-semibold">Refunds</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">{describeRefundSchedule(b.refundSchedule).map((l) => <li key={l}>{l}</li>)}</ul>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-sans text-lg font-semibold">Terms (version {b.termsVersion})</h2>
        <div className="max-h-72 overflow-y-auto rounded-xl bg-sand-50 p-4 text-sm"><SimpleMarkdown source={b.termsMarkdown} /></div>
      </Card>

      <Card className="flex flex-col gap-4">
        {needsEmail && <Field label="Email for your receipt" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} hint="Paystack sends payment confirmations by email." />}
        <label className="flex gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 accent-pine" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I have read the price, refund rules and terms (version {b.termsVersion}) and I accept them.</span>
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button block loading={busy} onClick={pay}>Pay {money(b.price.total)} with Paystack</Button>
        <p className="text-center text-xs text-ink/60">Card, bank transfer or USSD. You will return here after paying.</p>
      </Card>
    </div>
  );
}
