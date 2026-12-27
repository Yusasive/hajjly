'use client';

import type { BookingView } from '@hajjly/shared';
import Link from 'next/link';
import { dayOf } from '@/lib/format';
import { ConfirmAction, PageHead, Panel } from './ui';

const PLACE = ['', 'You’re next in line', 'You’re second in line', 'You’re third in line'];

export const WaitingRules = () => (
  <Panel title="What you should know">
    <ul className="tp-dots">
      <li>Nobody can pay to move up the list.</li>
      <li>When a seat comes up, we hold it for you and email you. Then you choose how to pay.</li>
      <li>You pay nothing until you take a seat.</li>
      <li>You can keep another trip while you wait.</li>
    </ul>
  </Panel>
);

/** In line for a seat on a full trip. */
export function WaitingForSeat({ booking: b, trip, onLeave }: { booking: BookingView; trip: string; onLeave: () => Promise<void> }) {
  const w = b.waiting!;
  return (
    <div className="tp-page">
      <PageHead title="You’re on the waiting list">{trip}</PageHead>
      <section className="tp-hero hb-harbour" aria-label="Your place on the list">
        <div>
          <span className="tp-soft">{PLACE[w.position] ?? 'Your number'}</span>
          <span className="tp-big">{w.position}</span>
          <span>{w.of === 1 ? 'Nobody else is waiting.' : `${w.of} people are waiting.`}</span>
        </div>
        <div>
          <p>We’ll email you when a seat comes up. You don’t need to do anything.</p>
          <p className="tp-soft">You joined on {dayOf(w.since)}.{b.application && ' You’ve already been accepted, so you won’t apply again.'}</p>
        </div>
      </section>
      <div className="tp-two">
        <WaitingRules />
        <div>
          <Panel title="Can’t wait?">
            <p>Other trips may have seats now.</p>
            <Link href="/cohorts" className="tp-b tp-pale">See other trips</Link>
          </Panel>
          <Panel title="Changed your mind?">
            <ConfirmAction label="Leave the list" question="Leave the list? You can join again, but you’d go to the back." yes="Yes, leave it" no="Stay on the list" onConfirm={onLeave} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
