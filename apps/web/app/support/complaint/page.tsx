'use client';

import { COMPLAINT_ABOUT, COMPLAINT_LABELS, COMPLAINT_WORKING_DAYS, type ComplaintAbout, type ComplaintView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Select } from '@/components/forms/inputs';
import { errorText, Facts, Loading, PageHead, Panel, Pills, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { dayOf, weekday } from '@/lib/format';
import { pickBooking, useBookings } from '@/lib/traveller';
import { toast } from '@/lib/toast';

const KEY = ['complaints'];
const WHO: Record<ComplaintAbout, string> = {
  HAJJLY: 'If it’s about the person who looks after your trip, someone else will read it.',
  OPERATOR: 'We’ll ask them for their side first.',
  PAYMENT: 'An admin checks it, because agents can’t see card payments.',
  TRAVELLER: 'We won’t tell them who complained.',
  ASKED_FOR_MONEY: 'Only an admin will read this. Please keep the messages.',
};
const STATE: Record<ComplaintView['state'], [string, 'good' | 'warn' | undefined]> = { OPEN: ['With us', 'warn'], ANSWERED: ['Answered', 'good'], REVIEW: ['Being looked at again', 'warn'], CLOSED: ['Closed', undefined] };

export default function ComplaintPage() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: KEY, queryFn: () => api<ComplaintView[]>('/complaints') });
  const [sent, setSent] = useState<ComplaintView>();
  const put = (c: ComplaintView) => queryClient.setQueryData<ComplaintView[]>(KEY, (old = []) => (old.some((x) => x.id === c.id) ? old.map((x) => (x.id === c.id ? c : x)) : [c, ...old]));
  const earlier = (list.data ?? []).filter((c) => c.id !== sent?.id);
  return (
    <div className="tp-page">
      <PageHead title="Tell us what went wrong">You’ll get an answer within {COMPLAINT_WORKING_DAYS} working days. It never affects your seat or how we treat you.</PageHead>
      <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
        <div>
          {sent ? (
            <Panel title="We’ve got it">
              <p>We’ll answer by {weekday(sent.answerBy)}. {WHO[sent.about]}</p>
              <Facts rows={[['Your number', sent.number], ['Answer by', weekday(sent.answerBy)]]} />
              <button type="button" className="tp-link" onClick={() => setSent(undefined)}>Make another complaint</button>
            </Panel>
          ) : <Form onSent={(c) => { put(c); setSent(c); }} />}
        </div>
        <div>
          <Panel title="Asked for money?"><p>If someone wants you to pay into a personal account, don’t. Choose “{COMPLAINT_LABELS.ASKED_FOR_MONEY}”. Only admins will read it.</p></Panel>
          {list.isLoading && <Loading />}
          {list.error && <Notice tone="error">We couldn’t load your earlier complaints.</Notice>}
          {earlier.map((c) => <Earlier key={c.id} complaint={c} onChange={put} />)}
        </div>
      </div>
    </div>
  );
}

function Form({ onSent }: { onSent: (c: ComplaintView) => void }) {
  const bookings = useBookings().data ?? [];
  const [about, setAbout] = useState<ComplaintAbout>();
  const [body, setBody] = useState('');
  const [wanted, setWanted] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const bookingId = chosen ?? pickBooking(bookings)?.id ?? '';
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!about) return setError('Pick what it’s about.');
    if (body.trim().length < 3) return setError('Tell us what happened.');
    setBusy(true);
    setError(undefined);
    try {
      onSent(await api<ComplaintView>('/complaints', { method: 'POST', body: { about, body, ...(wanted.trim() ? { wanted } : {}), ...(bookingId ? { bookingId } : {}) } }));
    } catch (err) {
      toast.error(errorText(err, 'We couldn’t send that. Try again.'));
      setBusy(false);
    }
  };
  return (
    <Panel title="Your complaint">
      <form onSubmit={send} className="flex flex-col gap-5" noValidate>
        <Pills label="What’s it about?" options={COMPLAINT_ABOUT.map((k) => [k, COMPLAINT_LABELS[k]] as const)} on={(k) => k === about} onPick={(k) => { setAbout(k); setError(undefined); }} />
        {about && <p className="tp-soft" aria-live="polite">{WHO[about]}</p>}
        {bookings.length > 0 && (
          <Select label="Which booking?" value={bookingId} onChange={(e) => setChosen(e.target.value)}>
            {bookings.map((b) => <option key={b.id} value={b.id}>{b.cohort.title} ({b.reference})</option>)}
            <option value="">Not about a booking</option>
          </Select>
        )}
        <label className="flex flex-col gap-2">What happened?<textarea rows={5} maxLength={4000} value={body} onChange={(e) => { setBody(e.target.value); setError(undefined); }} /></label>
        <label className="flex flex-col gap-2">What would put it right? You can leave this empty.<textarea rows={2} maxLength={1000} value={wanted} onChange={(e) => setWanted(e.target.value)} /></label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" loading={busy}>Send</Button>
      </form>
    </Panel>
  );
}

function Earlier({ complaint: c, onChange }: { complaint: ComplaintView; onChange: (c: ComplaintView) => void }) {
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, tone] = STATE[c.state];
  const again = async () => {
    setBusy(true);
    try {
      onChange(await api<ComplaintView>(`/complaints/${c.id}/review`, { method: 'POST', body: { ...(reason.trim() ? { reason } : {}) } }));
      setAsking(false);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={`Complaint ${c.number}`}>
      <Tag tone={tone}>{text}</Tag>
      <p><strong className="font-semibold">{COMPLAINT_LABELS[c.about]}.</strong> <span className="whitespace-pre-line">{c.body}</span></p>
      {c.answer && <p>“<span className="whitespace-pre-line">{c.answer.text}</span>”<br /><span className="tp-soft">{c.answer.by}, {dayOf(c.answer.at)}</span></p>}
      {c.review?.answer && <p>“<span className="whitespace-pre-line">{c.review.answer.text}</span>”<br /><span className="tp-soft">{c.review.answer.by}, {dayOf(c.review.answer.at)}</span></p>}
      {(c.state === 'OPEN' || c.state === 'REVIEW') && <p>{c.state === 'REVIEW' ? 'An admin will look at it, and write to you' : 'We’ll answer'} by {weekday(c.answerBy)}.</p>}
      {c.state === 'ANSWERED' && (asking ? (
        <div className="ui-rise flex flex-col gap-4">
          <label className="flex flex-col gap-2">What’s still wrong? You can leave this empty.<textarea rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="tp-row"><Button className="tp-dark" loading={busy} onClick={again}>Ask an admin to look again</Button><button type="button" className="tp-link" onClick={() => setAsking(false)}>Not now</button></div>
        </div>
      ) : <button type="button" className="tp-link" onClick={() => setAsking(true)}>Not happy with the answer?</button>)}
    </Panel>
  );
}
