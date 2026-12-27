'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Select, TextArea } from '@/components/forms/inputs';
import { Thread } from '@/components/traveller/thread';
import { errorText, fieldErrors, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { MESSAGE_TOPICS, pickBooking, useBookings } from '@/lib/traveller';
import { toast } from '@/lib/toast';

export default function MessagesPage() {
  return <Suspense><Messages /></Suspense>;
}

/** T-11: the latest conversation, ready to reply to. Links from other pages open a new one. */
function Messages() {
  const params = useSearchParams();
  const topic = params.get('about');
  const [writing, setWriting] = useState(!!topic || params.has('new'));
  const threads = useQuery({ queryKey: ['support'], queryFn: () => api<SupportThreadView[]>('/support/threads') });
  if (threads.error) return <Notice tone="error">We couldn’t load your messages. Refresh the page to try again.</Notice>;
  if (!threads.data) return <Loading />;

  const list = [...threads.data].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  const compose = writing;
  const others = compose ? list : list.slice(1);
  return (
    <div className="tp-page">
      <PageHead title="Messages">Ask us anything about your trip. We’ll reply here, and let you know when we do.</PageHead>
      {!compose && list.length === 0 ? (
        <Panel title="No messages">
          <p>Your conversations with us show here. You can ask us anything, before you have a seat too.</p>
          <button type="button" className="tp-b" onClick={() => setWriting(true)}>Write to us</button>
        </Panel>
      ) : compose ? <NewMessage subject={MESSAGE_TOPICS[topic ?? ''] ?? ''} booking={params.get('booking')} onCancel={() => setWriting(false)} /> : <Thread id={list[0]!.id} />}
      {!compose && list.length > 0 && <button type="button" className="tp-b tp-dark" onClick={() => setWriting(true)}>Ask about something else</button>}
      {others.length > 0 && (
        <Panel title={compose ? 'Your conversations' : 'Earlier conversations'}>
          <ul className="tp-list">
            {others.map((t) => (
              <li key={t.id}>
                <Link href={`/support/${t.id}`} className="tp-item">
                  <span><strong className="font-semibold">{t.subject}</strong><br /><span className="tp-soft">{formatDateTime(t.lastMessageAt)}</span></span>
                  <Tag tone={t.status === 'PENDING_TRAVELLER' ? 'good' : undefined}>{t.status === 'PENDING_TRAVELLER' ? 'We replied' : t.status === 'RESOLVED' ? 'Closed' : 'With us'}</Tag>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <p>Something gone wrong? <Link href="/support/complaint" className="font-semibold underline">Make a complaint</Link>, and you’ll get an answer within 5 working days.</p>
    </div>
  );
}

function NewMessage({ subject: initial, booking, onCancel }: { subject: string; booking: string | null; onCancel?: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const bookings = useBookings();
  const [subject, setSubject] = useState(initial);
  const [body, setBody] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const list = bookings.data ?? [];
  const bookingId = chosen ?? (list.find((b) => b.id === booking) ?? pickBooking(list))?.id ?? '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const t = await api<SupportThreadView>('/support/threads', { method: 'POST', body: { subject, body, ...(bookingId ? { bookingId } : {}) } });
      void queryClient.invalidateQueries({ queryKey: ['support'], exact: true });
      router.push(`/support/${t.id}`);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else toast.error(errorText(err, 'We couldn’t send that. Try again.'));
      setBusy(false);
    }
  };

  return (
    <Panel title="Write to us">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="What is it about?" value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} />
        {list.length > 0 && (
          <Select label="Which booking?" value={bookingId} onChange={(e) => setChosen(e.target.value)}>
            {list.map((b) => <option key={b.id} value={b.id}>{b.cohort.title} ({b.reference})</option>)}
            <option value="">Not about a booking</option>
          </Select>
        )}
        <TextArea label="Your message" className="min-h-36" value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} />
        <div className="tp-row">
          <Button type="submit" loading={busy}>Send</Button>
          {onCancel && <button type="button" className="tp-link" onClick={onCancel}>Back to my messages</button>}
        </div>
      </form>
    </Panel>
  );
}
