'use client';

import { daysBeforeDeparture } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { BookingState, needsMove } from '@/components/traveller/booking-state';
import { GiveUpSeat } from '@/components/traveller/give-up-seat';
import { RefundTerms } from '@/components/traveller/pay-panel';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { weekday } from '@/lib/format';
import { hasDeparted, lagosToday, messageLink, useBooking } from '@/lib/traveller';

/** Giving up a seat: the exact figure, what else is possible, and how the figure changes with time. */
export default function CancelPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const booking = useBooking(id);
  if (booking.error) return <Notice tone="error">{errorText(booking.error, 'We couldn’t load this booking.')}</Notice>;
  const b = booking.data;
  if (!b) return <Loading />;
  if (b.status !== 'PAID' || needsMove(b)) return <BookingState booking={b} />;
  const back = `/bookings/${id}`;
  if (hasDeparted(b)) {
    return (
      <div className="tp-page">
        <PageHead title="Give up your seat?">{b.cohort.title}</PageHead>
        <Panel title="This trip has already started"><p>You can’t give up the seat here any more. Message us if something has gone wrong.</p><Link href={messageLink('cancel', id)} className="tp-b">Message us</Link></Panel>
      </div>
    );
  }
  const days = Math.max(0, daysBeforeDeparture(b.cohort.departureDate.slice(0, 10), new Date())); // counted as the refund counts them
  return (
    <div className="tp-page">
      <PageHead title="Give up your seat?">Today is {weekday(lagosToday())}. That’s {days} full {days === 1 ? 'day' : 'days'} before you fly.</PageHead>
      <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
        <GiveUpSeat booking={b} title="What you’d get back" tick now={{ yes: 'Give up my seat', no: 'Keep my seat', onNo: () => router.push(back) }} />
        <div>
          <Panel title="Before you decide">
            <p>
              {days < 30
                ? 'You’re very close to flying. If you’re ill or someone has died, message us before you cancel. Travel insurance may cover it, and we’ll help you with the claim.'
                : days <= 60
                  ? 'Your operator has already paid for most of your trip. If something serious has happened, tell us before you cancel, so we can say what’s possible.'
                  : 'If it’s about a payment date, ask for more time first. If it’s something else, tell us, and we’ll say what’s possible.'}
            </p>
            <Link href={messageLink('cancel', id)} className="tp-b tp-pale">Talk to us first</Link>
          </Panel>
          <Panel title="Moving instead">
            {b.canMove ? (
              <>
                <p>You can move to a later trip for free. What you’ve paid goes with you, less any visa cost, and you pay the difference if the new trip costs more.</p>
                <Link href={`/bookings/${id}/move`} className="tp-link">See trips with a seat</Link>
              </>
            ) : <p>You can’t move this seat yourself any more. Message us and we’ll tell you what’s still possible.</p>}
          </Panel>
          <Panel title="How much comes back, by date">
            <RefundTerms booking={b} />
            <p className="tp-soft">Transaction charges never come back: the payment company keeps them.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
