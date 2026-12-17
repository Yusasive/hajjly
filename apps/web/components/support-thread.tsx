'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { cn } from '@hajjly/ui';
import { useState, type FormEvent } from 'react';
import { TextArea } from '@/components/forms/inputs';
import { formatDateTime } from '@/lib/format';

/** One conversation, shared by the traveller and staff views. */
export function SupportConversation({ thread, onReply, staffView = false }: { thread: SupportThreadView; onReply: (body: string) => Promise<void>; staffView?: boolean }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onReply(body);
      setBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-3">
        {thread.messages?.map((m) => {
          const mineSide = staffView ? m.fromStaff : !m.fromStaff;
          return (
            <li key={m.id} className={cn('max-w-[85%] rounded-2xl p-4', mineSide ? 'self-end bg-pine/10' : 'self-start border border-ink/10 bg-white')}>
              <p className="whitespace-pre-line">{m.body}</p>
              <p className="mt-1 text-xs text-ink/60">{m.senderName} · {formatDateTime(m.createdAt)}</p>
            </li>
          );
        })}
      </ol>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <TextArea label={staffView ? 'Reply to the traveller' : 'Your reply'} className="min-h-24" value={body} onChange={(e) => setBody(e.target.value)} />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" loading={busy} disabled={!body.trim()}>Send</Button>
      </form>
    </div>
  );
}
