'use client';

import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { dayAndTime } from '@/lib/format';
import { pickBooking, useBookings, wasPaid } from '@/lib/traveller';
import { Loading, PageHead, Panel } from './ui';

/** Goes to the seat's own page once there is one, and says what will be here until then. */
export function Waypoint({ to }: { to: 'pay' | 'documents' }) {
  const router = useRouter();
  const bookings = useBookings();
  const mine = (bookings.data ?? []).filter((b) => !b.movedToId && b.traveller.mine);
  const b = pickBooking(mine);
  const ready = !!b && (b.status === 'PAID' || (to === 'pay' && wasPaid(b)));
  const id = b?.id;
  useEffect(() => {
    if (ready) router.replace(`/bookings/${id}/${to}`);
  }, [ready, id, to, router]);
  if (bookings.error) return <Notice tone="error">We couldn’t load your booking. Refresh the page to try again.</Notice>;
  if (!bookings.data || ready) return <Loading />;

  const held = mine.find((x) => x.status === 'HELD');
  const go = held ? <Link href={`/bookings/${held.id}`} className="tp-b">Make my first payment</Link> : <Link href="/bookings" className="tp-b">{b?.status === 'PENDING_APPROVAL' ? 'See where things are' : 'Choose a trip'}</Link>;
  return (
    <div className="tp-page">
      {to === 'pay' ? (
        <>
          <PageHead title="Payments" />
          <Panel title="No payments yet">
            <p>{held?.holdExpiresAt ? `Your first payment confirms your seat. We’re holding it until ${dayAndTime(held.holdExpiresAt)}.` : 'Once you have a seat, your payment dates and receipts show up here.'}</p>
            {go}
          </Panel>
        </>
      ) : (
        <>
          <PageHead title="Documents" />
          <div className="tp-two">
            <Panel title="No documents to send">
              <p>We’ll ask for these after your first payment. You’ll need a passport that’s valid for at least 6 months after the trip.</p>
              {go}
            </Panel>
            <Panel title="What you’ll need">
              <ul className="tp-dots">
                <li>Your international passport</li>
                <li>A passport photograph, on a plain white background</li>
                <li>Your NIN slip</li>
                <li>Your yellow fever card and meningitis certificate</li>
                <li>Someone we can call for you, your next of kin</li>
              </ul>
              <p className="tp-soft">Your trip’s own list may be a little different.</p>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
