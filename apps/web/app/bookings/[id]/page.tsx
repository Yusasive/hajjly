'use client';

import { describeRefundSchedule, type BookingView } from '@hajjly/shared';
import { Button, Card, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { StatusBadge } from '@/components/status-badge';
import { api, ApiClientError } from '@/lib/api';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { useMe } from '@/lib/session';

function useCountdown(iso: string | null): string | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return 'ending now';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h} h ${m} min left` : `${m} min left`;
}

/** Booking page: answers "what do I need to do next?" first (TRD 12.3). */
export default function BookingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useMe();
  const queryClient = useQueryClient();
  const booking = useQuery({ queryKey: ['booking', id], queryFn: () => api<BookingView>(`/bookings/${id}`), enabled: !!me.data, refetchInterval: 60_000 });
  const countdown = useCountdown(booking.data?.status === 'HELD' ? booking.data.holdExpiresAt : null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=/bookings/${id}`);
  }, [me.data, router, id]);

  if (booking.error) return <div className="mx-auto max-w-3xl px-5 py-12"><Notice tone="error">{booking.error instanceof ApiClientError ? booking.error.message : 'Could not load this booking.'}</Notice></div>;
  const b = booking.data;
  if (!b) return <div className="mx-auto max-w-3xl px-5 py-12" aria-busy>Loading…</div>;

  const cancellable = b.status === 'HELD' || b.status === 'PENDING_APPROVAL';
  const cancel = async () => {
    if (!confirm(b.status === 'HELD' ? 'Release your seat? Someone else may take it.' : 'Withdraw your application?')) return;
    setBusy(true);
    setError(undefined);
    try {
      queryClient.setQueryData(['booking', id], await api<BookingView>(`/bookings/${id}/cancel`, { method: 'POST', body: {} }));
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-10">
      <div>
        <p className="text-sm text-ink/60">Booking {b.reference}</p>
        <h1 className="text-3xl font-semibold">{b.cohort.title}</h1>
        <p className="mt-1 text-ink/70">
          {formatDate(b.cohort.departureDate)} to {formatDate(b.cohort.returnDate)} · {b.cohort.operatorName}
        </p>
      </div>

      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-lg font-semibold">What happens next</h2>
          <StatusBadge status={b.status === 'PENDING_APPROVAL' ? (b.application?.status === 'WAITLISTED' ? 'WAITLISTED' : 'PENDING') : b.status} />
        </div>
        <p className="text-lg">{b.nextAction}</p>
        {b.status === 'HELD' && b.holdExpiresAt && (
          <div className="rounded-xl bg-gold/10 p-4">
            <p className="font-semibold">Pay by {formatDateTime(b.holdExpiresAt)} <span className="font-normal text-ink/70">({countdown})</span></p>
            <p className="mt-1 text-sm text-ink/70">If the hold ends unpaid, the seat goes back to the cohort. There is no late fee.</p>
          </div>
        )}
        {b.application?.status === 'DECLINED' && b.application.reviewNote && <Notice>Reason from Hajjly: {b.application.reviewNote}</Notice>}
        {b.status === 'HELD' && (
          <Button block disabled aria-describedby="pay-soon">Pay {money(b.price.total)}</Button>
        )}
        {b.status === 'HELD' && <p id="pay-soon" className="-mt-2 text-center text-xs text-ink/60">Online payment opens shortly. Your hold is safe until the time above.</p>}
        {b.status === 'EXPIRED' && <Link href={`/cohorts/${b.cohort.slug}`} className="font-medium text-pine underline">Check for seats again</Link>}
        {error && <Notice tone="error">{error}</Notice>}
        {cancellable && (
          <Button variant="secondary" loading={busy} onClick={cancel}>
            {b.status === 'HELD' ? 'Release my seat' : 'Withdraw application'}
          </Button>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="font-sans text-lg font-semibold">Your price</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between"><dt className="text-ink/70">Package price</dt><dd>{money(b.price.packagePrice)}</dd></div>
          <div className="flex justify-between"><dt className="text-ink/70">Hajjly service fee</dt><dd>{money(b.price.serviceFee)}</dd></div>
          <div className="flex justify-between border-t border-ink/10 pt-2 text-base font-semibold"><dt>Total</dt><dd>{money(b.price.total)}</dd></div>
        </dl>
        <p className="text-xs text-ink/60">Fixed when you booked (terms version {b.termsVersion}). Later changes to the package do not affect you.</p>
        <h3 className="mt-2 font-semibold">Refunds</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">
          {describeRefundSchedule(b.refundSchedule).map((l) => <li key={l}>{l}</li>)}
        </ul>
      </Card>
    </div>
  );
}
