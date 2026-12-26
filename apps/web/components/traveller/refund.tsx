'use client';

import type { BookingView, RefundStatus, TravellerRefundView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { dayOf, naira } from '@/lib/format';
import { messageLink } from '@/lib/traveller';
import { Facts, Loading, PageHead, Panel, Steps } from './ui';

const AT: Record<RefundStatus, number> = { REQUESTED: 1, APPROVED: 2, PROCESSING: 2, FAILED: 2, REJECTED: 1, COMPLETED: 3 };

export const useRefunds = (id: string) => useQuery({ queryKey: ['booking', id, 'refunds'], queryFn: () => api<TravellerRefundView[]>(`/bookings/${id}/refunds`), refetchInterval: 60_000 });

/** One cancellation can send several payments back. Travellers see it as one refund, at its slowest part. */
function grouped(list: TravellerRefundView[]) {
  const groups = new Map<string, TravellerRefundView[]>();
  for (const r of list) groups.set(r.explanation, [...(groups.get(r.explanation) ?? []), r]);
  return [...groups.values()];
}

function RefundCards({ booking: b, refunds }: { booking: BookingView; refunds: TravellerRefundView[] }) {
  const slowest = refunds.reduce((a, r) => (AT[r.status] < AT[a.status] ? r : a));
  const total = refunds.reduce((a, r) => a + BigInt(r.amount.amountMinor), 0n);
  const r = slowest;
  return (
    <div className="tp-two">
      <Panel title="Where it is now">
        {refunds.some((x) => x.status === 'FAILED') && <Notice tone="error">The refund didn’t go through. We’ve been alerted, and we’ll try again or write to you.</Notice>}
        <Steps
          label="Refund progress"
          current={AT[r.status]}
          items={[
            { title: b.cancelledAt ? 'Seat cancelled' : 'Refund started', text: dayOf(b.cancelledAt ?? r.createdAt) },
            { title: 'Checking the amount', text: 'We work it out from the terms you accepted.' },
            { title: 'Refund sent', text: r.completedAt ? dayOf(r.completedAt) : 'Back to the card or account you paid from.' },
            { title: 'In your account', text: 'Banks can take a few working days to show it.' },
          ]}
        />
        <p className="tp-soft">We never call or text to ask for your card or bank details.</p>
      </Panel>
      <Panel title="What’s coming back">
        <Facts
          rows={[['You paid for your seat', naira(b.plan.paid)], ...(refunds.length > 1 ? refunds.map((x, i): [string, string] => [`Part ${i + 1} of ${refunds.length}`, naira(x.amount)]) : [])]}
          total={['Your refund', naira({ amountMinor: String(total), currency: r.amount.currency })]}
        />
        <p>{r.explanation}</p>
        {refunds.length > 1 && <p className="tp-soft">Each payment you made goes back separately, so you may see more than one amount arrive.</p>}
        <p className="tp-soft">Transaction charges stay with the payment company.</p>
      </Panel>
    </div>
  );
}

/** Refund progress, for a cancelled booking or alongside a paid one. */
export function RefundProgress({ booking }: { booking: BookingView }) {
  const refunds = useRefunds(booking.id);
  return (
    <>
      {grouped(refunds.data ?? []).map((g) => <RefundCards key={g[0]!.id} booking={booking} refunds={g} />)}
      {refunds.data?.length === 0 && booking.status !== 'PAID' && (
        <Panel title="No refund to show">
          <p>Nothing is on its way back for this booking. If that doesn’t look right, tell us and we’ll check.</p>
        </Panel>
      )}
      {refunds.isLoading && booking.status !== 'PAID' && <Loading />}
    </>
  );
}

export function RefundView({ booking: b }: { booking: BookingView }) {
  const byHajjly = b.cancelReason === 'COHORT_CANCELLED';
  return (
    <div className="tp-page">
      <PageHead title="Your refund">
        {byHajjly ? `${b.cohort.title} was cancelled` : `Your seat in ${b.cohort.title} was cancelled`}
        {b.cancelledAt && ` on ${dayOf(b.cancelledAt)}`}.
      </PageHead>
      <RefundProgress booking={b} />
      <Panel title="Something look wrong?">
        <p>Ask us how we worked it out, or tell us if the account you paid from is closed.</p>
        <Link href={messageLink('refund', b.id)} className="tp-b tp-pale">Message us</Link>
      </Panel>
    </div>
  );
}
