'use client';

import { STAGE_LABELS, TRACKER_STEPS, type BookingView, type Stage } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { BookingState, needsMove } from '@/components/traveller/booking-state';
import { RefundTerms } from '@/components/traveller/pay-panel';
import { Photo } from '@/components/traveller/photo';
import { errorText, Loading, PageHead, Panel, SampleNote, SeatsTaken, Steps } from '@/components/traveller/ui';
import { usePaymentReturn } from '@/lib/checkout';
import { dateRange, dayOf, longDate, naira } from '@/lib/format';
import { hasDeparted, isFinished, isPaidUp, nextPayment, tripDay, useBooking, useCohort, useDocuments, useTrip } from '@/lib/traveller';

export default function BookingPage() {
  return <Suspense><Booking /></Suspense>;
}

/** One booking. Paid: My trip. Anything else: what is happening with it. */
function Booking() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  const [payment, clearPayment] = usePaymentReturn(id, `/bookings/${id}`);

  if (booking.error) return <Notice tone="error">{errorText(booking.error, 'We couldn’t load this booking.')}</Notice>;
  if (payment === 'checking') return <p className="tp-soft" aria-live="polite">Confirming your payment…</p>;
  const b = booking.data;
  if (!b) return <Loading />;

  const next = nextPayment(b);
  if (b.status === 'PAID' && payment && !needsMove(b)) {
    return (
      <div className="tp-page">
        <PageHead title={`Welcome to ${b.cohort.title}`}>{dateRange(b.cohort.departureDate, b.cohort.returnDate, 'long')}, with {b.cohort.operatorName}.</PageHead>
        <Panel title="The seat is yours">
          <p>We’ve got your payment, and we’ll email your receipt. You can send your documents now{!isPaidUp(b) && ', even while you’re still paying'}. The sooner they’re approved, the sooner your visa can start.</p>
          {next && <p>Your next payment is {naira(next.amount)} on {longDate(next.dueDate, false)}. We’ll remind you 7, 3 and 1 day before.</p>}
          <div className="tp-row">
            <Link href={`/bookings/${id}/documents`} className="tp-b">Add my documents</Link>
            <button type="button" className="tp-link" onClick={() => clearPayment()}>See my trip</button>
          </div>
        </Panel>
      </div>
    );
  }
  if (b.status !== 'PAID' || needsMove(b)) {
    return (
      <>
        {payment === 'waiting' && b.status === 'HELD' && (
          <div className="mb-7"><Notice>We haven’t had confirmation of your payment yet. If you’ve paid, don’t pay again: this page updates by itself when it comes through.</Notice></div>
        )}
        <BookingState booking={b} />
      </>
    );
  }
  return <Trip booking={b} />;
}

function Trip({ booking: b }: { booking: BookingView }) {
  const docs = useDocuments(b.id).data;
  const cohort = useCohort(b.cohort.slug);
  const trip = useTrip(b.id).data;
  const steps: Stage[] = [...TRACKER_STEPS];
  const reached = b.stage ? steps.indexOf(b.stage) : -1;
  const at = new Map(docs?.history.map((h) => [h.stage, h.at]));
  const over = isFinished(b);
  const isOn = hasDeparted(b) && !over;

  return (
    <div className="tp-page">
      <PageHead title="My trip">{b.cohort.title}. {dateRange(b.cohort.departureDate, b.cohort.returnDate, 'long')}, {trip?.info?.departureCity && `from ${trip.info.departureCity} `}with {b.cohort.operatorName}.</PageHead>
      <Photo className="tp-photo" src="/brand/madinah.webp" alt="The Prophet’s Mosque in Madinah" />
      <SampleNote show={trip?.info?.sample} />
      <div className="tp-two" style={{ '--r': '1.25fr' } as React.CSSProperties}>
        <div>
          <Panel title="Your visa">
            {!b.stage && <p>{b.nextAction}</p>}
            <Steps
              label="Visa progress"
              current={b.stage === 'READY_TO_TRAVEL' ? steps.length : reached}
              items={steps.map((s, i) => ({ title: STAGE_LABELS[s], text: at.has(s) && i <= reached ? dayOf(at.get(s)!) : undefined }))}
            />
          </Panel>
          {!over && !isOn && (
            <Panel title="Give up your seat">
              <p>We’ll show what you’d get back before anything is cancelled.</p>
              <Link href={`/bookings/${b.id}/cancel`} className="tp-b tp-pale">See my refund</Link>
              <details>
                <summary className="tp-link">What if I cancel later?</summary>
                <RefundTerms booking={b} />
              </details>
            </Panel>
          )}
        </div>
        <div>
          {!!trip?.info?.days.length && (
            <Panel title={`${trip.info.days.length} days together`}>
              <ol className="tp-list">
                {trip.info.days.map((d, i) => <li key={i} className="tp-item" aria-current={isOn && i + 1 === tripDay(b) ? 'date' : undefined}><div><span className="tp-soft">Day {i + 1}</span><br /><strong className="font-semibold">{d.title}</strong>{d.text && <><br />{d.text}</>}</div></li>)}
              </ol>
            </Panel>
          )}
          {!!cohort?.inclusions?.length && (
            <Panel title="What’s included">
              <ul className="tp-list">
                {cohort.inclusions.map((i) => <li key={i.label} className="tp-item"><div><strong className="font-semibold">{i.label}</strong>{i.detail && <><br /><span className="tp-soft">{i.detail}</span></>}</div></li>)}
              </ul>
            </Panel>
          )}
          <Panel title="Your group">
            {cohort && <SeatsTaken cohort={cohort} />}
            <p>{trip?.group.hellos ? `${trip.group.hellos} ${trip.group.hellos === 1 ? 'person has' : 'people have'} said hello. ` : ''}WhatsApp groups open once your visa is approved.</p>
            <Link href={`/bookings/${b.id}/group`} className="tp-b">Meet your group</Link>
          </Panel>
          {!over && (
            <Panel title="Before you fly">
              <p>Your travel pack has flight times, hotel addresses, a packing list and emergency numbers.</p>
              <Link href={`/bookings/${b.id}/pack`} className="tp-b tp-pale">See what’s in it</Link>
            </Panel>
          )}
          <Panel title="Umrah, step by step">
            <p>Learn each step at your own pace, with audio.</p>
            <Link href={`/bookings/${b.id}/guide`} className="tp-b tp-pale">Open the guide</Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
