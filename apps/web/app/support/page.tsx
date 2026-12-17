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
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-xs font-bold uppercase tracking-wider text-[#5c7267]">Traveller support</p>
        <h1 className="font-serif text-2xl font-semibold text-[#11241c] sm:text-3xl">Help &amp; Support</h1>
        <p className="text-sm text-[#5c7267]">A Hajjly case agent replies directly here and sends you an email or SMS alert.</p>
      </div>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <h2 className="font-sans text-lg font-semibold text-[#11241c]">Ask Hajjly</h2>
          <Field label="What is it about?" value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} />
          {!!bookings.data?.length && (
            <Select label="Booking (optional)" value={bookingId} onChange={(e) => setBookingId(e.target.value)}>
              <option value="">Not about a booking</option>
              {bookings.data.map((b) => <option key={b.id} value={b.id}>{b.cohort.title} ({b.reference})</option>)}
            </Select>
          )}
          <TextArea label="Your message" className="min-h-32" value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} />
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" loading={busy}>Send message</Button>
        </form>
      </Card>
      {!!threads.data?.length && (
        <section className="flex flex-col gap-2.5">
          <h2 className="font-sans text-lg font-semibold text-[#11241c]">Your requests</h2>
          {threads.data.map((t) => (
            <Link key={t.id} href={`/support/${t.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-[#e4ebe6] bg-white p-4 transition-colors hover:bg-[#f7faf8]">
              <span>
                <span className="font-semibold text-[#11241c]">{t.subject}</span>
                <span className="block text-xs text-[#5c7267]">{formatDateTime(t.lastMessageAt)}</span>
              </span>
              <StatusBadge status={t.status === 'PENDING_TRAVELLER' ? 'REPLIED' : t.status} />
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}
