'use client';

import { SUPPORT_NEEDS, type BookingView, type NeedsInput, type NeedsView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Guides } from '@/components/traveller/phone-pack';
import { errorText, Loading, Panel, Pills, SampleNote, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { dayOf } from '@/lib/format';
import { isFinished, useBookings, useTrip } from '@/lib/traveller';

export default function SupportNeedsPage() {
  return <Suspense><Needs /></Suspense>;
}

function Needs() {
  const wanted = useSearchParams().get('booking');
  const bookings = useBookings();
  const [picked, setPicked] = useState<string>();
  if (bookings.error) return <Notice tone="error">We couldn’t load this. Refresh the page to try again.</Notice>;
  if (!bookings.data) return <Loading />;
  const seats = bookings.data.filter((b) => b.status === 'PAID' && !isFinished(b)).sort((a, b) => Number(b.traveller.mine) - Number(a.traveller.mine));
  const b = seats.find((x) => x.id === (picked ?? wanted)) ?? seats[0];
  if (!b) {
    return (
      <Panel title="Once your seat is confirmed">
        <p>You can tell us about wheelchairs, food, medicine, sign language or who you’d like to share a room with. If you need to know something before you book, message us.</p>
        <Link href="/support?about=support" className="tp-b tp-pale">Message us</Link>
      </Panel>
    );
  }
  return (
    <>
      {seats.length > 1 && <Pills label="Whose trip?" options={seats.map((x) => [x.id, x.traveller.mine ? 'You' : x.traveller.name] as const)} on={(v) => v === b.id} onPick={setPicked} />}
      <ForSeat key={b.id} booking={b} />
    </>
  );
}

function ForSeat({ booking: b }: { booking: BookingView }) {
  const key = ['booking', b.id, 'needs'];
  const queryClient = useQueryClient();
  const needs = useQuery({ queryKey: key, queryFn: () => api<NeedsView>(`/bookings/${b.id}/needs`), retry: false });
  const info = useTrip(b.id).data?.info;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  if (needs.error) return <Notice>{b.traveller.mine ? errorText(needs.error, 'We couldn’t load this. Refresh the page to try again.') : `${b.traveller.name} looks after this now, from their own account.`}</Notice>;
  if (!needs.data) return <Loading />;
  const { needs: n, reply } = needs.data;
  const asked = !!n && (n.support.length > 0 || !!n.about);

  const takeBack = async () => {
    setError(undefined);
    try {
      await api(`/bookings/${b.id}/needs`, { method: 'DELETE' });
      queryClient.setQueryData(key, { needs: null, reply: null });
    } catch (err) {
      setError(errorText(err));
    }
  };
  const room = n && [n.shareWith && `Sharing with ${n.shareWith}`, n.lowerFloor && 'A lower floor, or near the lift', n.ownRoom && 'Your own room, with your husband or wife'].filter((x): x is string => !!x);
  return (
    <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
      <div>
        {!n || editing ? <NeedsForm booking={b} saved={n} onSaved={(v) => { queryClient.setQueryData(key, v); setEditing(false); }} /> : (
          <Panel title="Saved">
            <p>{asked ? `${b.cohort.operatorName} will reply here and by email with what they’ve arranged.` : 'We’ll use your room choices. You haven’t asked for any support.'}</p>
            {n.support.length > 0 && <ul className="tp-dots">{SUPPORT_NEEDS.filter(([k]) => n.support.includes(k)).map(([k, text]) => <li key={k}>{text}</li>)}</ul>}
            {n.about && <p className="whitespace-pre-line">“{n.about}”</p>}
            {!!room?.length && <><h3>Your room</h3><ul className="tp-dots">{room.map((r) => <li key={r}>{r}</li>)}</ul></>}
            <div className="tp-row">
              <button type="button" className="tp-b tp-pale" onClick={() => setEditing(true)}>Change it</button>
              <button type="button" className="tp-link" onClick={takeBack}>Take it back</button>
            </div>
            {error && <Notice tone="error">{error}</Notice>}
          </Panel>
        )}
      </div>
      <div>
        {n && (
          <Panel title={`Reply from ${b.cohort.operatorName}`}>
            {reply ? (
              <>
                <Tag tone={reply.arranged ? 'good' : undefined}>{reply.arranged ? 'Arranged' : 'Working on it'}</Tag>
                <p className="whitespace-pre-line">{reply.text}</p>
                {reply.room && <p><strong className="font-semibold">Your room:</strong> {reply.room}</p>}
                <p className="tp-soft">{dayOf(reply.at)}</p>
              </>
            ) : (
              <><Tag tone="warn">Waiting</Tag><p>You asked on {dayOf(n.savedAt)}.</p></>
            )}
          </Panel>
        )}
        <SampleNote show={info?.sample && info.guides.length > 0} />
        {info && <Guides info={info} />}
        <Panel title="Who sees this">
          <p>{b.cohort.operatorName}, your guides and Hajjly. It never affects your application, your price or your seat. You can take it back at any time, and we delete it 90 days after the trip.</p>
        </Panel>
      </div>
    </div>
  );
}

function NeedsForm({ booking: b, saved, onSaved }: { booking: BookingView; saved: NeedsView['needs']; onSaved: (v: NeedsView) => void }) {
  const [form, setForm] = useState({ support: saved?.support ?? [], about: saved?.about ?? '', shareWith: saved?.shareWith ?? '', lowerFloor: saved?.lowerFloor ?? false, ownRoom: saved?.ownRoom ?? false });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const any = form.support.length > 0 || !!form.about.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (any && !agreed) return setError('Tick the box so we can share it with the people who’ll help you.');
    setBusy(true);
    setError(undefined);
    try {
      onSaved(await api<NeedsView>(`/bookings/${b.id}/needs`, { method: 'PUT', body: { ...form, agreed } satisfies NeedsInput }));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-7" noValidate>
      <Panel title="What would help you?">
        <Pills label="What would help you?" options={SUPPORT_NEEDS} on={(k) => form.support.includes(k)} onPick={(k) => { setError(undefined); setForm({ ...form, support: form.support.includes(k) ? form.support.filter((x) => x !== k) : [...form.support, k] }); }} />
        {any && (
          <>
            <label className="flex flex-col gap-2">Anything we should know?<textarea rows={4} maxLength={1000} value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })} /></label>
            <label className="tp-check"><input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(undefined); }} /><span>You can share this with {b.cohort.operatorName} and my guides, so they can plan for me.</span></label>
          </>
        )}
      </Panel>
      <Panel title="Your room">
        <p>Women share with women and men with men.</p>
        <Field label="Someone you’d like to share with" value={form.shareWith} maxLength={120} onChange={(e) => setForm({ ...form, shareWith: e.target.value })} />
        <label className="tp-check"><input type="checkbox" checked={form.lowerFloor} onChange={(e) => setForm({ ...form, lowerFloor: e.target.checked })} /><span>I’d like a lower floor or a room near the lift</span></label>
        <label className="tp-check"><input type="checkbox" checked={form.ownRoom} onChange={(e) => setForm({ ...form, ownRoom: e.target.checked })} /><span>I’m travelling with my husband or wife, and we’d like our own room</span></label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" loading={busy}>Save</Button>
      </Panel>
    </form>
  );
}
