import type { BookingView } from '@hajjly/shared';
import { T } from '@/lib/prefs';
import { JOURNEY, journeyStep } from '@/lib/traveller';

/** Paying, Visa, Packing, Travelling, Back home: the same five steps on every Home. */
export function Journey({ booking }: { booking: BookingView }) {
  const now = journeyStep(booking);
  return (
    <ol className="tp-journey" aria-label="Your journey">
      {JOURNEY.map((name, i) => (
        <li key={name} className={i < now ? 'tp-done' : undefined} aria-current={i === now ? 'step' : undefined}>
          <span className="hb-arch" aria-hidden="true">{i < now ? '✓' : i + 1}</span>
          <span><T>{name}</T>{i < now && <span className="sr-only">, done</span>}</span>
        </li>
      ))}
    </ol>
  );
}
