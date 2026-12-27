'use client';

import type { BookingView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { BookingState, needsMove } from '@/components/traveller/booking-state';
import { Feedback } from '@/components/traveller/feedback';
import { PayingHome, PackingHome, TodayHome, VisaHome } from '@/components/traveller/homes';
import { Journey } from '@/components/traveller/journey';
import { Photo } from '@/components/traveller/photo';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { Welcome } from '@/components/traveller/welcome';
import { dateRange, dayOf } from '@/lib/format';
import { useMe } from '@/lib/session';
import { isFinished, isPaidUp, journeyStep, mustChoose, pickBooking, useBookings, useDocuments, wasPaid } from '@/lib/traveller';

const STATUS: Record<BookingView['status'], string> = { PENDING_APPROVAL: 'Being read', HELD: 'Seat held', PAID: 'Paid', EXPIRED: 'Released', CANCELLED: 'Cancelled', TRANSFERRED: 'Moved' };
const statusOf = (b: BookingView) => (b.stage === 'VISA_REFUSED' && b.status === 'PAID' ? 'Visa refused' : mustChoose(b) ? 'Choose a trip' : b.waiting ? 'Waiting list' : b.status === 'PAID' && !isPaidUp(b) ? 'Paying' : STATUS[b.status]);

/** Home: whatever matters most right now, for the booking that matters most. */
export default function HomePage() {
  const me = useMe();
  const bookings = useBookings();
  if (bookings.error) return <Notice tone="error">We couldn’t load your booking. Refresh the page to try again.</Notice>;
  if (!bookings.data || !me.data) return <Loading />;

  const name = me.data.firstName;
  const greeting = `Assalamu alaikum${name ? `, ${name}` : ''}`;
  // A booking that was replaced by a move is the same seat’s history, not another trip.
  const list = bookings.data.filter((b) => !b.movedToId);
  // Seats they look after for family live in Profile, unless they have none of their own.
  const mine = list.filter((b) => b.traveller.mine);
  const booking = pickBooking(mine.length ? mine : list);
  const others = list.filter((b) => b !== booking);
  // Something that ended unpaid by the traveller’s own choice should not greet them forever.
  const over = !booking || (booking.status === 'CANCELLED' && !wasPaid(booking) && booking.application?.status !== 'DECLINED') || (booking.status === 'TRANSFERRED' && !mustChoose(booking));

  return (
    <div className="tp-page">
      {over ? (
        <>
          <PageHead title={greeting}>You don’t have a seat yet. Pick when you’d like to go, then who with.</PageHead>
          <Welcome />
        </>
      ) : booking.status !== 'PAID' || needsMove(booking) ? (
        <BookingState booking={booking} />
      ) : isFinished(booking) ? (
        <Finished booking={booking} name={name} />
      ) : (
        <Stage booking={booking} greeting={greeting} />
      )}
      {(over ? list : others).length > 0 && (
        <Panel title={over ? 'Your earlier bookings' : 'Your other bookings'}>
          <ul className="tp-list">
            {(over ? list : others).map((b) => (
              <li key={b.id}>
                <Link href={`/bookings/${b.id}`} className="tp-item">
                  <span><strong className="font-semibold">{b.traveller.mine ? b.cohort.title : `${b.traveller.name}, ${b.cohort.title}`}</strong><br /><span className="tp-soft">{dateRange(b.cohort.departureDate, b.cohort.returnDate)}</span></span>
                  <span className="tp-tag">{statusOf(b)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

const STAGES = [PayingHome, VisaHome, PackingHome, TodayHome];
function Stage({ booking, greeting }: { booking: BookingView; greeting: string }) {
  const View = STAGES[journeyStep(booking)] ?? PayingHome;
  return <View booking={booking} greeting={greeting} />;
}

function Finished({ booking: b, name }: { booking: BookingView; name: string | null }) {
  const docs = useDocuments(b.id).data;
  const deleted = new Date(Date.parse(b.cohort.returnDate) + 90 * 86_400_000).toISOString();
  return (
    <>
      <PageHead title={`Welcome home${name ? `, ${name}` : ''}`}>May Allah accept your Umrah.</PageHead>
      <Journey booking={b} />
      <Photo className="tp-photo" src="/brand/makkah.webp" alt="The Kaaba in Makkah" />
      <div className="tp-two">
        <Feedback booking={b} name={name} />
        <Panel title="Your documents">
          <p>Scans are deleted 90 days after you get home, on {dayOf(deleted)}. Your receipts stay in Payments.</p>
          {docs?.groupInviteUrl && <a href={docs.groupInviteUrl} target="_blank" rel="noopener noreferrer" className="tp-link">Open your WhatsApp group</a>}
        </Panel>
      </div>
      <h2 className="text-[27px]">Going again?</h2>
      <Welcome />
    </>
  );
}
