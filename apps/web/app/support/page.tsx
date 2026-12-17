'use client';

import type { BookingView, SupportThreadView } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Select, TextArea } from '@/components/forms/inputs';
import { StatusBadge } from '@/components/status-badge';
import { api, ApiClientError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMe } from '@/lib/session';

/** T-11: ask Hajjly a question and see the replies. */
export default function SupportPage() {
  const me = useMe();
  const router = useRouter();
  const threads = useQuery({ queryKey: ['support'], queryFn: () => api<SupportThreadView[]>('/support/threads'), enabled: !!me.data });
  const bookings = useQuery({ queryKey: ['bookings'], queryFn: () => api<BookingView[]>('/bookings'), enabled: !!me.data });
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me.data === null) router.replace('/auth?next=/support');
  }, [me.data, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(undefined);
    try {
      const t = await api<SupportThreadView>('/support/threads', { method: 'POST', body: { subject, body, ...(bookingId ? { bookingId } : {}) } });
      router.push(`/support/${t.id}`);
    } catch (err) {
      const fields = (err instanceof ApiClientError ? err.details.fields : undefined) as Record<string, string[]> | undefined;
      if (fields) setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v[0]!])));
      else setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-5 py-10">
      <h1 className="text-3xl font-semibold">Help</h1>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <h2 className="font-sans text-lg font-semibold">Ask Hajjly</h2>
          <Field label="What is it about?" value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} />
          {!!bookings.data?.length && (
            <Select label="Booking (optional)" value={bookingId} onChange={(e) => setBookingId(e.target.value)}>
              <option value="">Not about a booking</option>
              {bookings.data.map((b) => <option key={b.id} value={b.id}>{b.cohort.title} ({b.reference})</option>)}
            </Select>
          )}
          <TextArea label="Your message" className="min-h-32" value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} />
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" loading={busy}>Send</Button>
          <p className="text-xs text-ink/60">A Hajjly agent replies here, and we let you know by email or SMS.</p>
        </form>
      </Card>
      {!!threads.data?.length && (
        <section className="flex flex-col gap-2">
          <h2 className="font-sans text-lg font-semibold">Your requests</h2>
          {threads.data.map((t) => (
            <Link key={t.id} href={`/support/${t.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white p-4 hover:bg-sand-100">
              <span>
                <span className="font-medium">{t.subject}</span>
                <span className="block text-xs text-ink/60">{formatDateTime(t.lastMessageAt)}</span>
              </span>
              <StatusBadge status={t.status === 'PENDING_TRAVELLER' ? 'REPLIED' : t.status} />
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
