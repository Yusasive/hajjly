'use client';

import { FAMILY_RELATIONS, type BookingView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ConfirmAction, errorText, fieldErrors, Loading, Panel, Pills, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { dayAndTime, longDate, naira } from '@/lib/format';
import { isFinished, isPaidUp, messageLink, mustChoose, mustConfirm, nextPayment, outstanding, useBookings, useDocuments, visaRefused } from '@/lib/traveller';

const relationText = (b: BookingView) => (b.traveller.mine ? 'You' : !b.traveller.relation || b.traveller.relation === 'Other' ? 'Family' : `Your ${b.traveller.relation.split(',')[0]!.toLowerCase()}`);

export default function FamilyPage() {
  const bookings = useBookings();
  if (bookings.error) return <Notice tone="error">We couldn’t load your seats. Refresh the page to try again.</Notice>;
  if (!bookings.data) return <Loading />;
  const live = bookings.data.filter((b) => !b.movedToId && !isFinished(b) && (['PENDING_APPROVAL', 'HELD', 'PAID'].includes(b.status) || mustChoose(b)));
  const seats = [...live].sort((a, b) => Number(b.traveller.mine) - Number(a.traveller.mine));
  const own = seats.find((b) => b.traveller.mine && b.status === 'PAID');
  const family = seats.some((b) => !b.traveller.mine);
  return (
    <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
      <div>
        <Panel title="Seats you look after">
          {seats.length === 0 ? <p>You don’t have a seat yet. Once yours is confirmed, you can add your family here.</p> : <ul className="tp-list">{seats.map((b) => <Seat key={b.id} booking={b} />)}</ul>}
        </Panel>
        {own && family && <KeepTogether booking={own} />}
      </div>
      <div>
        {own ? <AddSomeone booking={own} /> : seats.length > 0 && <Panel title="Add someone"><p>Confirm your own seat with a first payment, then you can add your family here.</p></Panel>}
        <Panel title="Good to know">
          <ul className="tp-dots">
            <li>Family can join your cohort without applying.</li>
            <li>If they have an email, they can sign in with it and take over at any time. Then only they can open their papers.</li>
            <li>For anyone under 18, <Link href={messageLink('family')} className="font-semibold underline">message us</Link> first.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function state(b: BookingView): [string, 'good' | 'warn' | undefined, string] {
  if (b.status === 'PENDING_APPROVAL') return ['Waiting', 'warn', 'We’re checking there’s a seat. Nothing to pay yet.'];
  if (b.status === 'HELD') return ['Seat held', 'warn', `Make the first payment${b.holdExpiresAt ? ` by ${dayAndTime(b.holdExpiresAt)}` : ''} to keep it.`];
  if (mustChoose(b) || mustConfirm(b) || visaRefused(b)) return ['Needs you', 'warn', visaRefused(b) ? 'The visa was refused. Choose what to do next.' : mustChoose(b) ? 'Choose the next trip.' : 'The seat moved. Agree the new dates.'];
  const next = nextPayment(b);
  if (isPaidUp(b) || !next) return ['Paid in full', 'good', 'Nothing more to pay.'];
  const done = b.plan.instalments.filter((i) => i.paidAt).length;
  return [`${done} of ${b.plan.instalments.length} paid`, 'good', `Next: ${naira(next.amount)} on ${longDate(next.dueDate, false)}.`];
}

function Seat({ booking: b }: { booking: BookingView }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const [tag, tone, text] = state(b);
  const paid = b.status === 'PAID';
  const remove = async () => {
    try {
      await api(`/bookings/${b.id}/cancel`, { method: 'POST', body: {} });
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <li className="tp-item">
      <div><strong className="font-semibold">{b.traveller.name}</strong><br /><span className="tp-soft">{relationText(b)}, {b.cohort.title}</span></div>
      <Tag tone={tone}>{tag}</Tag>
      <div className="tp-full">
        <p>{text}{paid && <Papers id={b.id} />}</p>
        <div className="tp-row">
          {paid && !mustConfirm(b) && !visaRefused(b) ? (
            <>
              <Link href={`/bookings/${b.id}/pay`} className="tp-link" aria-label={`Payments for ${b.traveller.name}`}>Payments</Link>
              <Link href={`/bookings/${b.id}/documents`} className="tp-link" aria-label={`Documents for ${b.traveller.name}`}>Documents</Link>
              <Link href={`/bookings/${b.id}`} className="tp-link" aria-label={`Trip for ${b.traveller.name}`}>Trip</Link>
            </>
          ) : b.status !== 'PENDING_APPROVAL' && <Link href={`/bookings/${b.id}`} className="tp-b" aria-label={`Open ${b.traveller.name}’s seat`}>{b.status === 'HELD' ? 'Pay now' : 'Open'}</Link>}
          {!b.traveller.mine && !paid && !mustChoose(b) && <ConfirmAction label="Remove" question={`Take back the seat for ${b.traveller.name}?`} yes="Yes, remove" no="Keep it" onConfirm={remove} />}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </li>
  );
}

/** Hidden once they have taken over their own papers. */
function Papers({ id }: { id: string }) {
  const docs = useDocuments(id).data;
  const n = docs ? outstanding(docs).length : 0;
  return n > 0 ? <> {n} {n === 1 ? 'paper' : 'papers'} left to send.</> : null;
}

function KeepTogether({ booking: b }: { booking: BookingView }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const set = async (keepTogether: boolean) => {
    setError(undefined);
    try {
      await api(`/bookings/${b.id}/keep-together`, { method: 'PUT', body: { keepTogether } });
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Panel title="If one of you misses a payment">
      <p>Each seat has its own payments, so one missed payment only moves that seat. Do you want to stay together?</p>
      <Pills label="Stay together" options={[[true, 'Tell me straight away'], [false, 'No, keep us separate']] as const} on={(v) => v === b.keepTogether} onPick={(v) => void set(v)} />
      <p aria-live="polite">{b.keepTogether ? 'If one seat moves, we’ll email you, so you can move the others to the same trip if you want to. Nobody else’s seat moves by itself.' : 'If one seat moves, the others stay in this batch, and we won’t write to you about staying together.'}</p>
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
  );
}

function AddSomeone({ booking: b }: { booking: BookingView }) {
  const queryClient = useQueryClient();
  const empty = { firstName: '', lastName: '', email: '' };
  const [form, setForm] = useState(empty);
  const [relation, setRelation] = useState<(typeof FAMILY_RELATIONS)[number]>('Mother');
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [asked, setAsked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({});
    setError(undefined);
    if (!form.firstName.trim() || !form.lastName.trim()) return setError('Add their name first.');
    if (!agreed) return setError('Check with them first, then tick the box.');
    setBusy(true);
    try {
      await api(`/bookings/${b.id}/family`, { method: 'POST', body: { ...form, relation, agreed: true } });
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
      setAsked(form.firstName.trim());
      setForm(empty);
      setAgreed(false);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (name: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label} autoComplete="off" value={form[name]} error={errors[name]} onChange={(e) => { setForm({ ...form, [name]: e.target.value }); setError(undefined); }} {...props} />;
  return (
    <Panel title="Add someone">
      {asked && <Notice tone="success">We’ve asked for a seat for {asked}. We’ll email you when it’s confirmed.</Notice>}
      <form onSubmit={send} className="flex flex-col gap-5" noValidate>
        <p>Use their names as on the passport.</p>
        {field('firstName', 'First name')}
        {field('lastName', 'Last name')}
        <div className="flex flex-col gap-2.5"><span className="font-semibold">They’re your</span><Pills label="They’re your" options={FAMILY_RELATIONS.map((r) => [r, r] as const)} on={(r) => r === relation} onPick={setRelation} /></div>
        {field('email', 'Their email, if they have one', { type: 'email' })}
        <label className="tp-check"><input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(undefined); }} /><span>They know I’m doing this, and they’re happy for me to handle their papers.</span></label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" loading={busy}>Ask for a seat</Button>
        <p className="tp-soft">We confirm the seat first. Then we hold it while you make the first payment for them.</p>
      </form>
    </Panel>
  );
}
