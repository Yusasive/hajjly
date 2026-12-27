'use client';

import type { GroupChoice, GroupView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { messageLink, useBooking } from '@/lib/traveller';
import { toast } from '@/lib/toast';

export default function GroupPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const b = useBooking(id).data;
  const key = ['booking', id, 'group'];
  const group = useQuery({ queryKey: key, queryFn: () => api<GroupView>(`/bookings/${id}/group`), refetchInterval: 60_000 });
  if (group.error) return <Notice tone="error">{errorText(group.error, 'We couldn’t load your group.')}</Notice>;
  const g = group.data;
  if (!g || !b) return <Loading />;
  const set = (v: GroupView) => {
    queryClient.setQueryData(key, v);
    void queryClient.invalidateQueries({ queryKey: ['trip', id] });
    void queryClient.invalidateQueries({ queryKey: ['documents', id] });
  };
  return (
    <div className="tp-page">
      <PageHead title="Meet your group">Say hello before the airport. Only people with a seat in {b.cohort.title} can see this.</PageHead>
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <Panel title={g.hellos.length === 0 ? 'Be the first to say hello' : g.hellos.length === 1 ? '1 person has said hello' : `${g.hellos.length} people have said hello`}>
          {g.hellos.length === 0 && <p>Nobody’s said hello yet. It’s only your first name, your work, your city and a short message.</p>}
          <ul className="tp-list">
            {g.hellos.map((h) => (
              <li key={h.id} className="tp-item">
                <div>
                  <strong className="font-semibold">{h.name}{h.mine && ' (you)'}</strong>
                  {h.work && <><br /><span className="tp-soft">{h.work}</span></>}
                  <p className="whitespace-pre-line">{h.body}</p>
                </div>
              </li>
            ))}
          </ul>
          <p>Something not right? <Link href={messageLink('group', id)} className="font-semibold underline">Tell us</Link>, and we’ll look at it.</p>
        </Panel>
        <div>
          <Hello id={id} mine={g.hellos.some((h) => h.mine)} onChange={set} />
          <WhatsApp id={id} group={g} name={b.cohort.title} onChange={set} />
        </div>
      </div>
    </div>
  );
}

function useSend(onChange: (v: GroupView) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const send = async (path: string, method: 'PUT' | 'DELETE', body?: object) => {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await api<GroupView>(path, { method, body }));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, send };
}

function Hello({ id, mine, onChange }: { id: string; mine: boolean; onChange: (v: GroupView) => void }) {
  const { busy, error, setError, send } = useSend(onChange);
  const [body, setBody] = useState('');
  const post = (e: FormEvent) => {
    e.preventDefault();
    if (body.trim().length < 2) return setError('Write a line first.');
    void send(`/bookings/${id}/hello`, 'PUT', { body });
  };
  return (
    <Panel title="Say hello">
      {mine ? (
        <>
          <p>Your hello is up.</p>
          <button type="button" className="tp-link" disabled={busy} onClick={() => { setBody(''); void send(`/bookings/${id}/hello`, 'DELETE'); }}>Take it down</button>
        </>
      ) : (
        <form onSubmit={post} className="flex flex-col gap-4">
          <p>It’s up to you. We show your first name, your work, your city and this message, and nothing else.</p>
          <label className="flex flex-col gap-2">Your message<textarea rows={3} maxLength={240} value={body} onChange={(e) => { setBody(e.target.value); setError(undefined); }} /></label>
          <Button type="submit" loading={busy}>Say hello</Button>
        </form>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
  );
}

function WhatsApp({ id, group: g, name, onChange }: { id: string; group: GroupView; name: string; onChange: (v: GroupView) => void }) {
  const { busy, error, setError, send } = useSend(onChange);
  const [agreed, setAgreed] = useState(false);
  const join = (group: GroupChoice) => (agreed ? void send(`/bookings/${id}/group`, 'PUT', { group, agreed: true }) : setError('Tick the box first, or stay with email.'));
  const which = g.choice === 'WOMEN' ? 'the women’s group' : `the ${name} group`;
  return (
    <Panel title="WhatsApp groups">
      {g.choice ? (
        <>
          {g.inviteUrl ? (
            <>
              <p>{which[0]!.toUpperCase() + which.slice(1)} is open.</p>
              <a href={g.inviteUrl} target="_blank" rel="noopener noreferrer" className="tp-b">Join on WhatsApp</a>
            </>
          ) : g.visaApproved ? (
            <p>You’ve asked to join {which}. The link will show here when your operator adds it.</p>
          ) : (
            <p>You can join {which} once your visa is approved. We’ll email you when it opens.</p>
          )}
          <button type="button" className="tp-link" disabled={busy} onClick={() => { setAgreed(false); void send(`/bookings/${id}/group`, 'DELETE'); }}>Change my mind</button>
          {g.inviteUrl && <p className="tp-soft">If you’ve already joined, leave the group in WhatsApp too.</p>}
        </>
      ) : (
        <>
          <p><strong className="font-semibold">Everyone in a WhatsApp group can see your number.</strong> You’ll get every trip message by email either way, so you don’t have to join.</p>
          <label className="tp-check"><input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError(undefined); }} /><span>I’m happy for the group to see my number</span></label>
          <div className="tp-row">
            <Button className="tp-dark" disabled={busy} onClick={() => join('MAIN')}>Join the group</Button>
            {g.hasWomensGroup && <Button className="tp-pale" disabled={busy} onClick={() => join('WOMEN')}>Join the women’s group</Button>}
          </div>
          {g.hasWomensGroup && <p className="tp-soft">The women’s group is for women only.</p>}
        </>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
  );
}
