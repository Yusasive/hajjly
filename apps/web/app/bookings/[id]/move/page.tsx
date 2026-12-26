'use client';

import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BookingState, Moving, needsMove } from '@/components/traveller/booking-state';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { messageLink, useBooking } from '@/lib/traveller';

/** Seeing other trips, and moving to one, before anything has gone wrong. */
export default function MovePage() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  if (booking.error) return <Notice tone="error">{errorText(booking.error, 'We couldn’t load this booking.')}</Notice>;
  const b = booking.data;
  if (!b) return <Loading />;
  if (b.status !== 'PAID' && !needsMove(b)) return <BookingState booking={b} />;
  if (b.canMove || needsMove(b)) return <Moving booking={b} />;
  return (
    <div className="tp-page">
      <PageHead title="Move to another trip">{b.cohort.title}</PageHead>
      <Panel title="You can’t move this seat yourself any more">
        <p>Either your visa has been applied for, or the last payment date for this trip has passed. Message us and we’ll tell you what’s still possible.</p>
        <div className="tp-row">
          <Link href={messageLink('move', id)} className="tp-b">Message us</Link>
          <Link href={`/bookings/${id}`} className="tp-link">Back to my trip</Link>
        </div>
      </Panel>
    </div>
  );
}
