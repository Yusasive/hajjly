'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Listen } from './listen';
import { errorText, Loading, Panel } from './ui';

/** One conversation with Hajjly, as the traveller sees it. */
export function Thread({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const thread = useQuery({ queryKey: ['support', id], queryFn: () => api<SupportThreadView>(`/support/threads/${id}`), refetchInterval: 30_000 });
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      queryClient.setQueryData(['support', id], await api<SupportThreadView>(`/support/threads/${id}/messages`, { method: 'POST', body: { body } }));
      setBody('');
    } catch (err) {
      setError(errorText(err, 'We couldn’t send that. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (thread.error) return <Notice tone="error">{errorText(thread.error, 'We couldn’t load this conversation.')}</Notice>;
  const t = thread.data;
  if (!t) return <Loading />;
  return (
    <Panel title={t.subject}>
      <p className="tp-soft">
        {t.assignee ? `${t.assignee.name} at Hajjly is looking after this.` : 'Someone at Hajjly will pick this up.'}
        {t.booking && ` Booking ${t.booking.reference}.`}
      </p>
      <ol className="tp-chat" aria-label="Messages">
        {t.messages?.map((m) => (
          <li key={m.id} className={m.fromStaff ? 'ui-rise' : 'ui-rise tp-mine'}>
            <p className="whitespace-pre-line">{m.body}</p>
            <small>{m.fromStaff ? m.senderName : 'You'}, {formatDateTime(m.createdAt)}</small>
            {m.fromStaff && <Listen text={m.body} label={`message from ${m.senderName}`} />}
          </li>
        ))}
      </ol>
      <form onSubmit={send} className="flex flex-col gap-4">
        <TextArea label="Your message" className="min-h-28" value={body} onChange={(e) => setBody(e.target.value)} />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" loading={busy} disabled={!body.trim()}>Send</Button>
      </form>
    </Panel>
  );
}
