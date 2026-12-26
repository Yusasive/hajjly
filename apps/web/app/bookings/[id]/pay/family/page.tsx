'use client';

import type { BookingView, PaymentLinkView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ConfirmAction, errorText, Loading, PageHead, Panel, Pills, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { longDate, naira, weekday } from '@/lib/format';
import { lagosToday, useBooking } from '@/lib/traveller';

/** One payment, paid by someone who doesn't need an account. */
export default function FamilyPays() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  const links = useQuery({ queryKey: ['booking', id, 'links'], queryFn: () => api<PaymentLinkView[]>(`/bookings/${id}/payment-links`), refetchInterval: 30_000 });
  if (booking.error || links.error) return <Notice tone="error">{errorText(booking.error ?? links.error, 'We couldn’t load this page.')}</Notice>;
  const b = booking.data;
  if (!b || !links.data) return <Loading />;
  const open = b.status === 'PAID' ? b.plan.instalments.filter((i) => !i.paidAt && i.dueDate >= lagosToday()) : [];
  return (
    <div className="tp-page">
      <PageHead title="Let family help you pay">Send a link to someone you trust. They pay one of your payments, and it goes straight towards {b.traveller.mine ? 'your' : `${b.traveller.name}’s`} seat.</PageHead>
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <div>
          {links.data.map((l) => <LinkCard key={l.id} bookingId={id} link={l} />)}
          {open.length > 0 ? <MakeLink booking={b} open={open} first={links.data.length === 0} /> : (
            <Panel title="Nothing to share">
              <p>There’s no payment left to ask for help with.</p>
              <Link href={`/bookings/${id}/pay`} className="tp-link">Back to my payments</Link>
            </Panel>
          )}
        </div>
        <div>
          <Panel title="What they’ll see">
            <p>Your first name, your trip, the amount and your note. They can’t see your papers, your other payments or your phone number.</p>
          </Panel>
          <Panel title="Good to know">
            <ul className="tp-dots">
              <li>They don’t need an account.</li>
              <li>They pay the transaction charge, and get a receipt.</li>
              <li>If you cancel, their share of any refund goes back to them.</li>
              <li>If nobody pays, it’s still due from you on the same date.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function MakeLink({ booking: b, open, first }: { booking: BookingView; open: BookingView['plan']['instalments']; first: boolean }) {
  const queryClient = useQueryClient();
  const month = longDate(b.cohort.departureDate, false).replace(/^\d+ /, '');
  const [picked, setPicked] = useState(open[0]!.id);
  const [forName, setForName] = useState('');
  const [note, setNote] = useState(`Assalamu alaikum! ${b.traveller.mine ? 'I’m' : `${b.traveller.name} is`} going for Umrah in ${month}, in shaa Allah. Would you help with one payment?`);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const part = open.find((i) => i.id === picked) ?? open[0]!;

  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (!forName.trim()) return setError('Add who it’s for, so you can tell links apart.');
    setBusy(true);
    setError(undefined);
    try {
      await api<PaymentLinkView>(`/bookings/${b.id}/payment-links`, { method: 'POST', body: { instalmentId: part.id, forName, note } });
      await queryClient.invalidateQueries({ queryKey: ['booking', b.id, 'links'] });
      setForName('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={first ? 'Make a link' : 'Make another link'}>
      <form onSubmit={make} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-2.5">
          <span className="font-semibold">Which payment?</span>
          <Pills label="Which payment?" options={open.slice(0, 12).map((i) => [i.id, `${longDate(i.dueDate, false)}, ${naira(i.amount)}`] as const)} on={(v) => v === part.id} onPick={setPicked} />
        </div>
        <Field label="Who’s it for?" value={forName} maxLength={80} placeholder="Uncle Sani" onChange={(e) => { setForName(e.target.value); setError(undefined); }} />
        <label className="flex flex-col gap-2">
          Add a note, if you like
          <textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" loading={busy}>Make the link</Button>
      </form>
    </Panel>
  );
}

function LinkCard({ bookingId, link: l }: { bookingId: string; link: PaymentLinkView }) {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string>();
  const text = l.note ? `${l.note} ${l.url}` : l.url;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(l.url);
      setCopied(true);
    } catch {
      setError('We couldn’t copy it. Press and hold the link to copy it yourself.');
    }
  };
  const off = async () => {
    try {
      await api(`/payment-links/${l.id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['booking', bookingId, 'links'] });
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Panel title={`Your link for ${l.forName}`}>
      {l.state === 'PAID' ? (
        <>
          <Tag tone="good">Paid</Tag>
          <p>{l.paidBy ?? l.forName} paid {naira(l.amount)}. It went straight towards the seat.</p>
        </>
      ) : l.state === 'CLOSED' ? (
        <>
          <Tag>Stopped working</Tag>
          <p>The date has passed, or this payment was made another way.</p>
        </>
      ) : (
        <>
          <p className="tp-item"><a href={l.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{l.url}</a></p>
          <p>For {naira(l.amount)}, due {weekday(l.dueDate)}. It stops working once it’s paid, or after that date.</p>
          <div className="tp-row">
            <button type="button" className="tp-b tp-dark" onClick={copy}>{copied ? 'Copied' : 'Copy the link'}</button>
            <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="tp-b tp-pale">Send on WhatsApp</a>
            <a href={l.url} target="_blank" rel="noopener noreferrer" className="tp-link">See what they’ll see</a>
          </div>
          <ConfirmAction label="Turn the link off" question="Turn this link off? Nobody will be able to pay with it." yes="Yes, turn it off" no="Keep it on" onConfirm={off} />
        </>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
  );
}
