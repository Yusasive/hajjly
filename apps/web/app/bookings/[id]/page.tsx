'use client';

import { describeRefundSchedule, type BookingView, type ReceiptLink, type TravellerRefundView } from '@hajjly/shared';
import { Button, Card, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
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
export default function BookingPageWrapper() {
  return (
    <Suspense>
      <BookingPage />
    </Suspense>
  );
}

function BookingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const reference = useSearchParams().get('reference');
  const me = useMe();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const booking = useQuery({ queryKey: ['booking', id], queryFn: () => api<BookingView>(`/bookings/${id}`), enabled: !!me.data, refetchInterval: 60_000 });
  const refunds = useQuery({
    queryKey: ['booking', id, 'refunds'],
    queryFn: () => api<TravellerRefundView[]>(`/bookings/${id}/refunds`),
    enabled: !!me.data && (booking.data?.status === 'PAID' || booking.data?.status === 'CANCELLED'),
    refetchInterval: 60_000,
  });
  const countdown = useCountdown(booking.data?.status === 'HELD' ? booking.data.holdExpiresAt : null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=/bookings/${id}`);
  }, [me.data, router, id]);

  // Back from Paystack: confirm this reference straight away instead of waiting for the webhook.
  useEffect(() => {
    if (!reference || !me.data) return;
    setConfirming(true);
    api<BookingView>(`/bookings/${id}/payments/verify`, { method: 'POST', body: { reference } })
      .then((b) => queryClient.setQueryData(['booking', id], b))
      .catch(() => undefined) // the webhook or stale check will still apply it
      .finally(() => {
        setConfirming(false);
        router.replace(`/bookings/${id}`);
      });
  }, [reference, me.data, id, queryClient, router]);

  const downloadReceipt = async () => {
    try {
      const link = await api<ReceiptLink>(`/bookings/${id}/receipt`);
      window.location.assign(link.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Receipt not ready yet.');
    }
  };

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
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href="/bookings" className="text-xs font-semibold text-[#0d6b47] hover:underline">← Back to My booking</Link>
        <p className="mt-1 text-xs font-bold uppercase tracking-wider text-[#5c7267]">Booking {b.reference}</p>
        <h1 className="font-serif text-2xl font-semibold text-[#11241c] sm:text-3xl">{b.cohort.title}</h1>
        <p className="text-sm text-[#5c7267]">
          {formatDate(b.cohort.departureDate)} to {formatDate(b.cohort.returnDate)} · {b.cohort.operatorName}
        </p>
      </div>

      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-lg font-semibold text-[#11241c]">What happens next</h2>
          <StatusBadge status={b.status === 'PENDING_APPROVAL' ? (b.application?.status === 'WAITLISTED' ? 'WAITLISTED' : 'PENDING') : b.status === 'PAID' && b.stage ? b.stage : b.status} />
        </div>
        {confirming ? <p className="text-base text-[#11241c]" aria-live="polite">Confirming your payment with Paystack…</p> : <p className="text-base text-[#2c4338]">{b.nextAction}</p>}
        {b.status === 'HELD' && b.holdExpiresAt && (
          <div className="rounded-xl border border-[#f0d8a8] bg-[#fffaf0] p-4">
            <p className="font-semibold text-[#6b420b]">Pay by {formatDateTime(b.holdExpiresAt)} <span className="font-normal text-[#88500b]">({countdown})</span></p>
            <p className="mt-1 text-sm text-[#7a5219]">If the hold ends unpaid, the seat goes back to the cohort. There is no late fee.</p>
          </div>
        )}
        {b.application?.status === 'DECLINED' && b.application.reviewNote && <Notice>Reason from Hajjly: {b.application.reviewNote}</Notice>}
        {b.status === 'HELD' && (
          <Link href={`/bookings/${id}/pay`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0d6b47] px-5 font-semibold text-white hover:bg-[#095638]">
            Review and pay {money(b.price.total)}
          </Link>
        )}
        {b.status === 'PAID' && (
          <Link href={`/bookings/${id}/documents`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0d6b47] px-5 font-semibold text-white hover:bg-[#095638]">
            {b.stage ? 'Documents and progress' : 'Upload your documents'}
          </Link>
        )}
        {b.status === 'PAID' && (
          <Button variant="secondary" onClick={downloadReceipt} disabled={!b.receiptAvailable}>
            {b.receiptAvailable ? 'Download receipt' : 'Receipt on its way'}
          </Button>
        )}
        {b.status === 'EXPIRED' && <Link href={`/cohorts/${b.cohort.slug}`} className="font-medium text-pine underline">Check for seats again</Link>}
        {error && <Notice tone="error">{error}</Notice>}
        {cancellable && (
          <Button variant="secondary" loading={busy} onClick={cancel}>
            {b.status === 'HELD' ? 'Release my seat' : 'Withdraw application'}
          </Button>
        )}
      </Card>

      {!!refunds.data?.length && (
        <Card className="flex flex-col gap-3">
          <h2 className="font-sans text-lg font-semibold">Your refund</h2>
          {refunds.data.map((r) => (
            <div key={r.id} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-lg font-semibold">{money(r.amount)}</p>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-sm text-ink/80">{r.explanation}</p>
              <p className="text-sm text-ink/60">
                {r.status === 'COMPLETED' && r.completedAt
                  ? `Sent back to your card or account on ${formatDateTime(r.completedAt)}. Banks can take a few working days to show it.`
                  : r.status === 'FAILED'
                    ? 'The refund did not go through. Hajjly has been alerted and will retry or contact you.'
                    : r.status === 'PROCESSING'
                      ? 'Paystack is processing your refund.'
                      : 'Hajjly is reviewing your refund.'}
              </p>
            </div>
          ))}
        </Card>
      )}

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
