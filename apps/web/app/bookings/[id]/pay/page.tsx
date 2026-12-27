'use client';

import type { BookingView, PaymentRecordView, ReceiptLink } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { BookingState, needsMove } from '@/components/traveller/booking-state';
import { Paused } from '@/components/traveller/paused';
import { priceRows, RefundTerms, TermsText } from '@/components/traveller/pay-panel';
import { kobo } from '@/components/traveller/plan';
import { RefundProgress } from '@/components/traveller/refund';
import { errorText, Facts, fieldErrors, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { useSiteStatus } from '@/lib/care';
import { useCheckout, usePaymentReturn, type PaymentReturn } from '@/lib/checkout';
import { cohortName, dayOf, longDate, naira, weekday } from '@/lib/format';
import { useMe } from '@/lib/session';
import { batchOf, isFinished, nextPayment, useBooking } from '@/lib/traveller';
import { toast } from '@/lib/toast';

export default function PaymentsPage() {
  return <Suspense><Payments /></Suspense>;
}

function Payments() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  const [returned, clear] = usePaymentReturn(id, `/bookings/${id}/pay`);
  if (booking.error) return <Notice tone="error">{errorText(booking.error, 'We couldn’t load your payments.')}</Notice>;
  if (returned === 'checking') return <p className="tp-soft" aria-live="polite">Confirming your payment…</p>;
  const b = booking.data;
  if (!b) return <Loading />;
  // Held seats are paid for from the same view as Home; cancelled ones show the refund.
  return b.status === 'PAID' && !needsMove(b) ? <Paid booking={b} returned={returned} onSeen={clear} /> : <BookingState booking={b} />;
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

function Paid({ booking: b, returned, onSeen }: { booking: BookingView; returned: PaymentReturn; onSeen: () => void }) {
  const next = nextPayment(b);
  const pause = useSiteStatus().data?.pause;
  const n = b.plan.instalments.length;
  const covered = new Set(b.plan.instalments.map((i) => i.paymentId));
  // Paid for an earlier batch, or before payment plans existed.
  const other = b.payments.filter((p) => !covered.has(p.id));
  return (
    <div className="tp-page">
      <PageHead title="Payments">
        {n > 1 ? `${WORDS[n] ?? n} payments for your seat in ${batchOf(b)}. No interest.` : `Your seat in ${b.cohort.title}.`}
      </PageHead>
      {returned === 'waiting' && next && <Notice>We haven’t had confirmation of your payment yet. If you’ve paid, don’t pay again: this page updates by itself when it comes through.</Notice>}
      {returned === 'done' && next ? (
        <section className="tp-hero hb-harbour" aria-label="Pay">
          <div>
            <span className="tp-big">Payment received</span>
            <p>We’ll email your receipt. Your next payment is on {longDate(next.dueDate, false)}.</p>
            <button type="button" className="tp-link" onClick={onSeen}>Pay another one</button>
          </div>
        </section>
      ) : next && pause ? (
        <Paused booking={b} pause={pause} />
      ) : next ? (
        <PayNext booking={b} />
      ) : (
        <section className="tp-hero hb-harbour" aria-label="Your payment">
          <div>
            <span className="tp-soft">Your seat is fully paid</span>
            <span className="tp-big">{naira(b.price.total)}</span>
          </div>
          <div>
            <p>Nothing more to pay{b.fullyPaidAt && `. You finished on ${dayOf(b.fullyPaidAt)}`}.</p>
            <p className="tp-soft">Booking {b.reference}</p>
          </div>
        </section>
      )}
      <RefundProgress booking={b} />
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <div>
          {n > 0 && <PlanRows booking={b} />}
          {other.length > 0 && (
            <Panel title={n > 0 ? 'Paid before you moved' : 'Your receipts'}>
              <ul className="tp-plan">
                {other.map((p) => <PaymentRow key={p.id} bookingId={b.id} payment={p} mark="✓" label={dayOf(p.paidAt)} />)}
              </ul>
            </Panel>
          )}
        </div>
        <div>
          {next && !pause && (
            <Panel title="Payment trouble?">
              <p>If your bank said no, or the page closed too soon, you can try another way.</p>
              <Link href={`/bookings/${b.id}/pay/failed`} className="tp-link">My payment didn’t go through</Link>
            </Panel>
          )}
          {next && !pause && !isFinished(b) && (
            <Panel title="Let family help you pay">
              <p>Send someone a link, and they can make one of these payments for you. They don’t need an account.</p>
              <Link href={`/bookings/${b.id}/pay/family`} className="tp-b tp-pale">Make a link</Link>
            </Panel>
          )}
          {next && <IfYouMiss booking={b} dueDate={next.dueDate} />}
          {next && !isFinished(b) && <MoreTime booking={b} dueDate={next.dueDate} />}
          <Panel title="Your price">
            <Facts rows={priceRows(b)} total={['Total', naira(b.price.total)]} />
            <p className="tp-soft">Fixed when you booked. Later changes to the package don’t affect you.</p>
          </Panel>
          <Panel title="Who holds your money">
            <p>A licensed payment company takes each payment and sends the package price to {b.cohort.operatorName}. Hajjly never holds it.</p>
          </Panel>
          <Panel title="If you need to cancel">
            <RefundTerms booking={b} />
            <TermsText booking={b} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

function PayNext({ booking: b }: { booking: BookingView }) {
  const me = useMe();
  const next = nextPayment(b)!;
  const only = b.plan.instalments.filter((i) => !i.paidAt).length === 1;
  const [all, setAll] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const checkout = useCheckout(b.id);
  const amount = all ? b.plan.left : next.amount;
  const charge = all ? b.plan.chargeForAll : next.charge;
  const needsEmail = !me.data?.email;
  const pay = async () => {
    setError(undefined);
    if (needsEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Add an email address for your receipt.');
    setBusy(true);
    try {
      await checkout(all ? 'ALL' : 'NEXT', next.id, needsEmail ? email : undefined);
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };
  return (
    <section className="tp-hero hb-harbour" aria-label="Pay">
      <div aria-live="polite" style={{ gap: 6 }}>
        <span className="tp-soft">{all ? 'Everything left' : `Due ${weekday(next.dueDate)}`}</span>
        <span className="tp-big">{naira(amount)}</span>
        <span className="tp-soft">Plus a transaction charge of {naira(charge)}</span>
      </div>
      <div>
        {!only && (
          <div role="group" aria-label="How much do you want to pay?" className="tp-pair">
            {([[false, 'Next payment'], [true, 'Everything left']] as const).map(([v, text]) => <button key={text} type="button" aria-pressed={all === v} onClick={() => setAll(v)}>{text}</button>)}
          </div>
        )}
        {needsEmail && <Field label="Email for your receipt" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
        {error && <Notice tone="error">{error}</Notice>}
        <Button block loading={busy} onClick={pay}>Pay {naira(amount)}</Button>
        <span className="tp-soft">{kobo(BigInt(amount.amountMinor) + BigInt(charge.amountMinor))} in all. You’ll finish on our licensed payment partner’s page.</span>
      </div>
    </section>
  );
}

function PlanRows({ booking: b }: { booking: BookingView }) {
  const next = nextPayment(b);
  const last = b.plan.instalments.at(-1)!;
  const byId = new Map(b.payments.map((p) => [p.id, p]));
  return (
    <Panel title="Your plan">
      {b.plan.carried.amountMinor !== '0' && <p>{naira(b.plan.carried)} moved here from your earlier trip.</p>}
      <ol className="tp-plan">
        {b.plan.instalments.map((i) => (
          <PaymentRow
            key={i.id}
            bookingId={b.id}
            payment={i.paymentId ? byId.get(i.paymentId) : undefined}
            amount={naira(i.amount)}
            mark={i.paidAt ? '✓' : String(i.number)}
            next={i === next}
            label={i.paidAt ? dayOf(i.paidAt).replace(/ \d{4}$/, '') : longDate(i.dueDate, false)}
            tag={i.paidAt ? undefined : i === next ? 'Next' : 'Later'}
          />
        ))}
      </ol>
      <div className="tp-row justify-between">
        <span><strong className="font-semibold">{naira(b.plan.paid)}</strong> paid</span>
        <span><strong className="font-semibold">{naira(b.plan.left)}</strong> left{next && `, by ${longDate(last.dueDate, false)}`}</span>
      </div>
    </Panel>
  );
}

function PaymentRow({ bookingId, payment: p, amount, mark, label, tag, next }: { bookingId: string; payment?: PaymentRecordView; amount?: string; mark: string; label: string; tag?: string; next?: boolean }) {
  const [open, setOpen] = useState(false);
  const download = async () => {
    try {
      window.location.assign((await api<ReceiptLink>(`/bookings/${bookingId}/receipt?payment=${p!.id}`)).url);
    } catch (err) {
      toast.error(errorText(err, 'Your receipt isn’t ready yet. Try again in a minute.'));
    }
  };
  return (
    <li data-next={next || undefined} data-done={mark === '✓' || undefined}>
      <div>
        <span className="hb-arch" aria-hidden="true">{mark}</span>
        <span>{label}{mark === '✓' && <span className="sr-only">, paid</span>}</span>
        <strong>{amount ?? naira(p!.amount)}</strong>
        {tag && <Tag tone={next ? 'warn' : undefined}>{tag}</Tag>}
        {p && <button type="button" className="tp-link" aria-expanded={open} aria-label={`Receipt for ${label}`} onClick={() => setOpen(!open)}>Receipt</button>}
      </div>
      {open && p && (
        <div className="ui-rise tp-receipt">
          <Facts rows={[['Receipt number', p.receiptNumber ?? 'On its way'], ['Seat payment', naira(p.amount)], ['Transaction charge', naira(p.charge)], ['Interest', '₦0']]} />
          {p.receiptReady ? <button type="button" className="tp-link" onClick={download}>Download receipt</button> : <p className="tp-soft">The PDF is on its way.</p>}
        </div>
      )}
    </li>
  );
}

function IfYouMiss({ booking: b, dueDate }: { booking: BookingView; dueDate: string }) {
  return (
    <Panel title={`Can’t pay by ${longDate(dueDate, false)}?`}>
      <p>Miss it and you lose your place in {batchOf(b)}. You move to the next batch for {cohortName(b.cohort.communityTag)}, if there’s a seat, or choose another trip if there isn’t. If the new trip costs more, you pay the difference. If it costs less, the difference comes back to you.{b.visaCost.amountMinor !== '0' && ` The ${naira(b.visaCost)} already spent on your visa can’t move with you.`}</p>
      {b.canMove && <Link href={`/bookings/${b.id}/move`} className="tp-link">See what moving looks like</Link>}
    </Panel>
  );
}

/** Staff decide, and only before the payment date. One request for each payment. */
function MoreTime({ booking: b, dueDate }: { booking: BookingView; dueDate: string }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(false);
  const [reason, setReason] = useState('');
  const [payBy, setPayBy] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const asked = b.plan.timeRequest;
  const about = asked && (asked.dueDate === dueDate || (asked.status === 'APPROVED' && asked.payBy === dueDate)) ? asked : null;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      queryClient.setQueryData(['booking', b.id], await api<BookingView>(`/bookings/${b.id}/time-requests`, { method: 'POST', body: { reason, payBy } }));
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Ask for more time">
      <span id="more-time" />
      <div aria-live="polite" className="flex flex-col gap-4">
        {about?.status === 'PENDING' && <p><strong className="font-semibold">Request sent.</strong> Your payment is still due on {longDate(dueDate, false)} until you hear from us. We’ll reply by email.</p>}
        {about?.status === 'APPROVED' && <p><strong className="font-semibold">We said yes.</strong> You have until {longDate(about.payBy, false)} to make this payment.</p>}
        {about?.status === 'DECLINED' && <p><strong className="font-semibold">We couldn’t move this one.</strong> It’s still due on {longDate(dueDate, false)}.</p>}
        {about && about.status !== 'PENDING' && <Link href={`/bookings/${b.id}/time`} className="tp-link">{about.status === 'APPROVED' ? 'See what changes' : 'See other ways to keep going'}</Link>}
        {!about && !form && (
          <>
            <p className="tp-soft">Ask before the payment date. We can only say yes for a real difficulty, and if your batch’s plans allow it.</p>
            <button type="button" className="tp-b tp-pale" onClick={() => setForm(true)}>Write to us</button>
          </>
        )}
        {!about && form && (
          <form onSubmit={send} className="flex flex-col gap-4" noValidate>
            <label className="flex flex-col gap-2">
              What happened?
              <textarea rows={4} value={reason} maxLength={1000} placeholder="Tell us in a few lines" aria-invalid={!!errors.reason} aria-describedby={errors.reason ? 'reason-error' : undefined} onChange={(e) => setReason(e.target.value)} />
              {errors.reason && <span id="reason-error" className="tp-error">{errors.reason}</span>}
            </label>
            <Field label="When can you pay?" type="date" min={dueDate} value={payBy} error={errors.payBy} onChange={(e) => setPayBy(e.target.value)} />
            <div className="tp-row">
              <Button type="submit" className="tp-dark" loading={busy} disabled={!reason.trim() || !payBy}>Send request</Button>
              <button type="button" className="tp-link" onClick={() => setForm(false)}>Not now</button>
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}
