'use client';

import { SUPPORT_NEEDS, type NeedsView } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** Support and room wishes. Opened on purpose, because every look is recorded. */
export function NeedsCard({ base, bookingId }: { base: string; bookingId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-sans text-lg font-semibold">Support and room</h2>
      {open ? <Needs path={`${base}/bookings/${bookingId}`} /> : (
        <>
          <p className="text-sm text-ink/70">This can include health details. Open it only if you’re arranging something: every time someone does, it’s recorded.</p>
          <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>Show what they asked for</Button>
        </>
      )}
    </Card>
  );
}

function Needs({ path }: { path: string }) {
  const queryClient = useQueryClient();
  const key = ['needs', path];
  const view = useQuery({ queryKey: key, queryFn: () => api<NeedsView>(`${path}/needs`), staleTime: Infinity, refetchOnWindowFocus: false, gcTime: 0 });
  if (view.error) return <Notice tone="error">Could not load this.</Notice>;
  if (!view.data) return <p aria-busy>Loading…</p>;
  const { needs: n, reply } = view.data;
  if (!n) return <p className="text-sm">They haven’t asked for anything.</p>;
  const room = [n.shareWith && `Would like to share with ${n.shareWith}`, n.lowerFloor && 'Lower floor or near the lift', n.ownRoom && 'Own room with husband or wife'].filter((x): x is string => !!x);
  return (
    <>
      <ul className="list-disc pl-5">{[...SUPPORT_NEEDS.filter(([k]) => n.support.includes(k)).map(([, t]) => t), ...room].map((t) => <li key={t}>{t}</li>)}</ul>
      {n.about && <blockquote className="whitespace-pre-line rounded-xl bg-sand-100 p-4">{n.about}</blockquote>}
      <p className="text-xs text-ink/70">Saved {formatDateTime(n.savedAt)}</p>
      <Reply key={reply?.at} path={path} reply={reply} onSaved={(v) => queryClient.setQueryData(key, v)} />
    </>
  );
}

function Reply({ path, reply, onSaved }: { path: string; reply: NeedsView['reply']; onSaved: (v: NeedsView) => void }) {
  const [form, setForm] = useState({ text: reply?.text ?? '', room: reply?.room ?? '', arranged: reply?.arranged ?? false });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onSaved(await api<NeedsView>(`${path}/needs-reply`, { method: 'POST', body: form }));
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-3">
      <TextArea label="Your reply to the traveller" className="min-h-24" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
      <Field label="Room (optional)" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.arranged} onChange={(e) => setForm({ ...form, arranged: e.target.checked })} /> Everything is arranged</label>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {reply && <p className="text-xs text-ink/70">Last reply sent {formatDateTime(reply.at)}</p>}
      <Button type="submit" className="self-start" loading={busy} disabled={form.text.trim().length < 2}>Send reply</Button>
    </form>
  );
}
