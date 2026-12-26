'use client';

import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BookingState, needsMove } from '@/components/traveller/booking-state';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { longDate, naira, weekday } from '@/lib/format';
import { messageLink, nextPayment, useBooking } from '@/lib/traveller';

const list = (dates: string[]) => (dates.length > 1 ? `${dates.slice(0, -1).join(', ')} and ${dates.at(-1)}` : dates[0]!);

/** The answer to a request for more time. */
export default function TimePage() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  if (booking.error) return <Notice tone="error">{errorText(booking.error, 'We couldn’t load this answer.')}</Notice>;
  const b = booking.data;
  if (!b) return <Loading />;
  if (b.status !== 'PAID' || needsMove(b)) return <BookingState booking={b} />;

  const pay = `/bookings/${id}/pay`;
  const r = b.plan.timeRequest;
  const next = nextPayment(b);
  const due = r && (r.status === 'APPROVED' ? r.payBy : r.dueDate);
  if (!r || !next || next.dueDate !== due) {
    return (
      <div className="tp-page">
        <PageHead title="More time to pay">{r ? 'That payment has been made, so there’s nothing waiting.' : 'You haven’t asked for more time.'}</PageHead>
        <Link href={pay} className="tp-b">See my payments</Link>
      </div>
    );
  }
  const asked = `You asked on ${weekday(r.askedAt.slice(0, 10))}.`;
  const rest = b.plan.instalments.filter((i) => !i.paidAt && i !== next).map((i) => longDate(i.dueDate, false));

  if (r.status === 'PENDING') {
    return (
      <div className="tp-page">
        <PageHead title="We’re reading your request">{asked} We’ll reply by email.</PageHead>
        <Panel title={`${naira(next.amount)} is still due ${weekday(next.dueDate)}`}>
          <p>That date stands until you hear from us. Your seat waits for our answer.</p>
          <Link href={pay} className="tp-b">Pay now</Link>
        </Panel>
      </div>
    );
  }
  const yes = r.status === 'APPROVED';
  const days = Math.round((Date.parse(r.payBy) - Date.parse(r.dueDate)) / 86_400_000);
  return (
    <div className="tp-page">
      {yes ? <PageHead title="Yes, you have more time">{asked} We’ve read what you wrote, and we’re sorry to hear it.</PageHead> : <PageHead title="We can’t move this payment">{asked} We’re sorry, because we know this isn’t the answer you wanted.</PageHead>}
      <section className="tp-hero hb-harbour" aria-label="Your next payment">
        <div>
          <span className="tp-soft">{naira(next.amount)} is {yes ? 'now' : 'still'} due</span>
          <span className="tp-big tp-when">{weekday(next.dueDate)}</span>
          {yes && <span>That’s {days} more {days === 1 ? 'day' : 'days'}. No interest, and no fee for paying later.</span>}
        </div>
        <div>
          {r.note && <p>“{r.note}”</p>}
          <div className="tp-row">
            <Link href={pay} className="tp-b">Pay now</Link>
            {yes && <Link href={`${pay}/family`} className="tp-link">Ask family to help</Link>}
          </div>
        </div>
      </section>
      {yes ? (
        <div className="tp-two">
          <Panel title="What changes">
            <ul className="tp-dots">
              <li>Only this payment moves.{rest.length > 0 && ` ${list(rest)} ${rest.length > 1 ? 'stay' : 'stays'} the same.`}</li>
              <li>We’ll email you 7, 3 and 1 day before the new date.</li>
              <li>Your seat stays yours until then.</li>
            </ul>
          </Panel>
          <Panel title={`If ${longDate(next.dueDate, false)} is hard too`}>
            <p>We can’t move this payment again. Tell us early and we’ll talk through a later batch with you.</p>
            <Link href={messageLink('time', id)} className="tp-b tp-pale">Message us</Link>
          </Panel>
        </div>
      ) : (
        <>
          <h2 className="text-[27px]">Other ways to keep going</h2>
          <div className="tp-trips">
            <Panel title="Ask someone to pay this one">
              <p>Send family a link. They pay straight towards your seat.</p>
              <Link href={`${pay}/family`} className="tp-b tp-pale">Make a link</Link>
            </Panel>
            {b.canMove && (
              <Panel title="Move to a later trip now">
                <p>What you’ve paid comes with you, and your dates start again.</p>
                <Link href={`/bookings/${id}/move`} className="tp-b tp-pale">See how it works</Link>
              </Panel>
            )}
            <Panel title="Talk it through">
              <p>Someone at Hajjly will go through it with you, and it stays between you.</p>
              <Link href={messageLink('time', id)} className="tp-b tp-pale">Message us</Link>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
