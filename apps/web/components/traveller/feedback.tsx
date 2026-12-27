'use client';

import type { BookingView, TripFeedbackState } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';
import { errorText, Panel } from './ui';

const PARTS = { guide: 'Your guide', hotels: 'The hotels', transport: 'Flights and coaches', hajjly: 'Help from Hajjly' } as const;
const SAY = ['Choose from 1 to 5', 'Poor', 'Not great', 'Fine', 'Good', 'Excellent'];
type Part = keyof typeof PARTS;

/** Trip ratings, once they are home. */
export function Feedback({ booking: b, name }: { booking: BookingView; name: string | null }) {
  const queryClient = useQueryClient();
  const key = ['booking', b.id, 'feedback'];
  const state = useQuery({ queryKey: key, queryFn: () => api<TripFeedbackState>(`/bookings/${b.id}/feedback`) });
  const [scores, setScores] = useState<Partial<Record<Part, number>>>({});
  const [comment, setComment] = useState('');
  const [mayShare, setMayShare] = useState(false);
  const [contactMe, setContactMe] = useState(false);
  const [emailMe, setEmailMe] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (state.data?.given) {
    return (
      <Panel title="Jazakallahu khairan">
        <p>Thank you{name && `, ${name}`}. We read every one of these before we plan the next batch.</p>
      </Panel>
    );
  }
  if (!state.data?.open) return <Panel title="How was your trip?"><p>{state.isLoading ? 'Loading…' : 'You can tell us here once you’re home.'}</p></Panel>;

  const send = async () => {
    if (Object.keys(scores).length < 4) return setError('Give each part a score from 1 to 5 first.');
    setBusy(true);
    setError(undefined);
    try {
      queryClient.setQueryData(key, await api<TripFeedbackState>(`/bookings/${b.id}/feedback`, { method: 'POST', body: { ...scores, comment: comment.trim() || undefined, mayShare, contactMe, emailMe } }));
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Panel title="How was your trip?">
      {(Object.keys(PARTS) as Part[]).map((part) => (
        <fieldset key={part} className="tp-rate">
          <legend className="sr-only">{PARTS[part]}</legend>
          <span aria-hidden="true"><strong className="font-semibold">{PARTS[part]}</strong><br /><span className="tp-soft">{SAY[scores[part] ?? 0]}</span></span>
          <span>
            {[1, 2, 3, 4, 5].map((v) => (
              <label key={v} data-on={v <= (scores[part] ?? 0) || undefined}>
                <input type="radio" name={part} value={v} aria-label={`${v}, ${SAY[v]}`} checked={scores[part] === v} onChange={() => { setScores({ ...scores, [part]: v }); setError(undefined); }} />
                {v}
              </label>
            ))}
          </span>
        </fieldset>
      ))}
      <label className="flex flex-col gap-2">
        What should we keep, or change?
        <textarea rows={4} maxLength={2000} value={comment} placeholder="Only Hajjly reads this, unless you tick the box below" onChange={(e) => setComment(e.target.value)} />
      </label>
      <label className="tp-check">
        <input type="checkbox" checked={mayShare} onChange={(e) => setMayShare(e.target.checked)} />
        <span>You can share my words on the website, with my first name. I can take this back in my profile.</span>
      </label>
      <label className="tp-check">
        <input type="checkbox" checked={contactMe} onChange={(e) => setContactMe(e.target.checked)} />
        <span>Please get back to me about what I wrote.</span>
      </label>
      <label className="tp-check">
        <input type="checkbox" checked={emailMe} onChange={(e) => setEmailMe(e.target.checked)} />
        <span>I’d like to travel with Hajjly again. You can email me about it.</span>
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <Button loading={busy} onClick={send}>Send</Button>
    </Panel>
  );
}
