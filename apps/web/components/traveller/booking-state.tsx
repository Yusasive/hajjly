'use client';

import type { BookingView } from '@hajjly/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { dateRange, dayAndTime } from '@/lib/format';
import { useMe } from '@/lib/session';
import { messageLink, mustChoose, mustConfirm, useCohort, visaRefused, wasPaid } from '@/lib/traveller';
import { toast } from '@/lib/toast';
import { TripCancelled, VisaRefused } from './choose';
import { MoveDone, MoveView } from './move';
import { PayPanel } from './pay-panel';
import { RefundView, useRefunds } from './refund';
import { WaitingForSeat } from './waiting';
import { ConfirmAction, errorText, PageHead, Panel, SeatsTaken, Steps } from './ui';

const OtherTrips = () => (
  <Panel title="Other trips">
    <p>See who else is going, and when. Open cohorts don’t need an application.</p>
    <Link href="/cohorts" className="tp-b tp-pale">Look at other trips</Link>
  </Panel>
);

/** "2 h 5 min left", updated every half minute. */
function useCountdown(iso: string | null): string {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const minutes = iso ? Math.floor((Date.parse(iso) - now) / 60_000) : 0;
  if (minutes <= 0) return 'Ending now';
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min left` : `${minutes} min left`;
}

/** Whether something needs their answer before anything else on this booking. */
export const needsMove = (b: BookingView) => mustChoose(b) || mustConfirm(b) || visaRefused(b);

export function Moving({ booking }: { booking: BookingView }) {
  const queryClient = useQueryClient();
  const [done, setDone] = useState<BookingView>();
  if (!done) {
    const View = visaRefused(booking) ? VisaRefused : booking.move?.reason === 'COHORT_CANCELLED' && mustChoose(booking) ? TripCancelled : MoveView;
    return <View booking={booking} onDone={setDone} />;
  }
  return (
    <MoveDone
      booking={done}
      onClose={() => {
        queryClient.setQueryData(['booking', done.id], done);
        void queryClient.invalidateQueries({ queryKey: ['booking', booking.id] });
        void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      }}
    />
  );
}

/** A booking that isn’t a settled seat: in review, held, declined, released, cancelled or moved. */
export function BookingState({ booking: b }: { booking: BookingView }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const cohort = useCohort(b.cohort.slug);
  const countdown = useCountdown(b.holdExpiresAt);
  const trip = `${b.cohort.title}, ${dateRange(b.cohort.departureDate, b.cohort.returnDate, 'long')}, with ${b.cohort.operatorName}.`;
  const cohortLink = `/cohorts/${b.cohort.slug}`;

  if (needsMove(b)) return <Moving booking={b} />;

  const cancel = async () => {
    try {
      queryClient.setQueryData(['booking', b.id], await api<BookingView>(`/bookings/${b.id}/cancel`, { method: 'POST', body: {} }));
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  if (b.status === 'HELD') {
    const offered = b.fromWaitingList;
    return (
      <div className="tp-page">
        <PageHead title={offered ? 'A seat has come up' : b.application?.status === 'APPROVED' ? `You’re in${me.data?.firstName ? `, ${me.data.firstName}` : ''}` : 'Your seat is held'}>{trip}</PageHead>
        <section className="tp-hero hb-harbour" aria-label="Your hold">
          <div>
            <span className="tp-soft">{offered ? 'It’s yours until' : 'We’re holding your seat until'}</span>
            {b.holdExpiresAt && <span className="tp-big tp-when">{dayAndTime(b.holdExpiresAt)}</span>}
            <span>{countdown}</span>
          </div>
          <div>
            <p>Your first payment confirms it. After then, {offered ? 'it goes to the next person on the list' : 'the seat opens up to someone else'}.</p>
            {cohort && <SeatsTaken cohort={cohort} />}
          </div>
        </section>
        <PayPanel booking={b} />
        <ConfirmAction label={offered ? 'No, thank you' : 'Let my seat go'} question={offered ? 'Pass on this seat? It goes to the next person, and you leave the list.' : 'Release your seat? Someone else may take it.'} yes="Yes, let it go" no="Keep my seat" onConfirm={cancel} />
      </div>
    );
  }

  if (b.status === 'PENDING_APPROVAL' && b.waiting) return <WaitingForSeat booking={b} trip={trip} onLeave={cancel} />;

  if (b.status === 'PENDING_APPROVAL') {
    const waitlisted = b.application?.status === 'WAITLISTED';
    return (
      <div className="tp-page">
        <PageHead title={waitlisted ? 'You’re on the waiting list' : 'We’re reading your application'}>{trip}</PageHead>
        <section className="tp-hero hb-harbour" aria-label="Your application">
          <div>
            <Steps
              label="Application progress"
              current={waitlisted ? 2 : 1}
              items={[
                { title: 'Sent', text: 'We’ve got it.' },
                { title: waitlisted ? 'Read' : 'Being read', text: 'Someone at Hajjly reads every application.' },
                { title: waitlisted ? 'Waiting for a seat' : 'Decision', text: waitlisted ? 'The cohort is full right now. We’ll write to you if a seat opens.' : 'Usually within two working days. We’ll email you.' },
              ]}
            />
          </div>
        </section>
        <div className="tp-two">
          <Panel title="While you wait">
            <ul className="tp-list">
              <li className="tp-item"><div><strong className="font-semibold">Check your passport’s expiry date</strong><br />Make sure it has at least six months left after you’re back.</div></li>
              <li className="tp-item"><div><strong className="font-semibold">Find your yellow fever card</strong><br />If you’ve lost it, start replacing it now.</div></li>
            </ul>
          </Panel>
          <Panel title="Nothing to pay yet">
            <p>You haven’t paid anything, and nothing is due unless you’re accepted.</p>
            <Link href={cohortLink} className="tp-link">Look at the trip again</Link>
            <ConfirmAction label="Take back my application" question="Take back your application? You can apply again later." yes="Yes, take it back" no="Leave it in" onConfirm={cancel} />
          </Panel>
        </div>
      </div>
    );
  }

  if (b.cancelReason === 'WAITLIST_CLOSED') {
    return (
      <div className="tp-page">
        <PageHead title="No seat came up this time">{trip}</PageHead>
        <div className="tp-two">
          <Panel title="The waiting list has closed"><p>This trip has stopped taking bookings, and nobody gave up a seat in time. You haven’t been charged, and you can join another trip.</p></Panel>
          <OtherTrips />
        </div>
      </div>
    );
  }

  if (b.application?.status === 'DECLINED') {
    return (
      <div className="tp-page">
        <PageHead title="This isn’t the right group this time">We read your application to {b.cohort.title}, and we’ve said no to this one. You haven’t been charged.</PageHead>
        <div className="tp-two">
          <Panel title="Why we said no">
            <p>{b.application.reviewNote ? `“${b.application.reviewNote}”` : 'We didn’t leave a note. Message us and we’ll explain.'}</p>
            <div className="tp-row">
              <Link href={messageLink('application', b.id)} className="tp-b">Message us</Link>
              <Link href={cohortLink} className="tp-link">See the cohort again</Link>
            </div>
          </Panel>
          <OtherTrips />
        </div>
      </div>
    );
  }

  if (b.status === 'EXPIRED') {
    return (
      <div className="tp-page">
        <PageHead title="Your seat has been released">
          {b.holdExpiresAt ? `We held it until ${dayAndTime(b.holdExpiresAt)}, and your payment didn’t reach us.` : 'The hold ended, and your payment didn’t reach us.'}
        </PageHead>
        <div className="tp-two">
          <Panel title={cohort?.seatsLeft === 0 ? 'The cohort is full now' : 'You can try again'}>
            {!!cohort?.seatsLeft && <p>{b.cohort.title} has {cohort.seatsLeft} of {cohort.capacity} seats left.</p>}
            <p>If you did pay, don’t pay again. Send us the receipt from your bank and we’ll trace it.</p>
            <div className="tp-row">
              {cohort?.seatsLeft !== 0 && <Link href={cohortLink} className="tp-b">Get a seat again</Link>}
              <Link href={messageLink('paid', b.id)} className="tp-b tp-pale">I already paid</Link>
            </div>
          </Panel>
          <OtherTrips />
        </div>
      </div>
    );
  }

  if (b.status === 'CANCELLED') return <Cancelled booking={b} trip={trip} />;

  return (
    <div className="tp-page">
      <PageHead title="This seat moved to another trip">{trip}</PageHead>
      <Link href={b.movedToId ? `/bookings/${b.movedToId}` : '/bookings'} className="tp-b">See my new trip</Link>
    </div>
  );
}

/** Shows the refund whenever there is one, even if the payment arrived after the seat was gone. */
function Cancelled({ booking: b, trip }: { booking: BookingView; trip: string }) {
  const refunds = useRefunds(b.id);
  if (wasPaid(b) || refunds.data?.length) return <RefundView booking={b} />;
  return (
    <div className="tp-page">
      <PageHead title={b.cancelReason === 'COHORT_CANCELLED' ? 'This cohort isn’t going ahead' : 'This booking is cancelled'}>{trip}</PageHead>
      <OtherTrips />
    </div>
  );
}
