'use client';

import { PACKING_LIST, type TripInfo, type TripView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useSavedTrip } from '@/lib/offline';
import { telLink } from '@/lib/traveller';
import { errorText, Panel } from './ui';

export const PACK_SIZE = PACKING_LIST.reduce((n, g) => n + g.items.length, 0);

/** Keeps the pack on this phone, or takes it off again. */
export function SaveToPhone({ bookingId, compact }: { bookingId: string; compact?: boolean }) {
  const [state, save, remove] = useSavedTrip(bookingId);
  if (state === 'unsupported') return compact ? null : <p className="tp-soft">This browser can’t save the pack. Take a screenshot of the hotels and phone numbers instead.</p>;
  if (state === 'saved') {
    return compact ? <span className="font-semibold">Saved</span> : (
      <Panel title="Saved to this phone">
        <p>It opens without internet: just come back to this page or to Home. We’ll update it each time you open it online. Signing out takes it off this phone.</p>
        <button type="button" className="tp-link" onClick={remove}>Take it off this phone</button>
      </Panel>
    );
  }
  const button = <Button loading={state === 'saving'} onClick={save} className={compact ? 'tp-pale' : undefined}>{compact ? 'Save it' : 'Save to my phone'}</Button>;
  if (compact) return state === 'failed' ? <span>We couldn’t save it. {button}</span> : button;
  return (
    <Panel title="Save it before you travel">
      <p>Then it opens at the airport, on the coach and in the hotel, even without internet. Only save it on your own phone.</p>
      {state === 'failed' && <Notice tone="error">We couldn’t save it. Check your connection and try again.</Notice>}
      {button}
    </Panel>
  );
}

export function PackingList({ trip }: { trip: TripView }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  // Ticked here first: the shared copy updates a moment later, and the box would flicker.
  const [mine, setMine] = useState<string[]>();
  const ticked = mine ?? trip.packing;
  const key = ['trip', trip.bookingId];
  const tick = async (item: string, on: boolean) => {
    const before = queryClient.getQueryData<TripView>(key) ?? trip;
    const items = on ? [...before.packing, item] : before.packing.filter((x) => x !== item);
    setError(undefined);
    setMine(items);
    queryClient.setQueryData(key, { ...before, packing: items });
    try {
      await api(`/bookings/${trip.bookingId}/packing`, { method: 'PUT', body: { items } });
    } catch (err) {
      setMine(before.packing);
      queryClient.setQueryData(key, before);
      setError(errorText(err, 'We couldn’t save that tick. Try again.'));
    }
  };
  return (
    <Panel title="Packing list">
      <p aria-live="polite">{ticked.length} of {PACK_SIZE} ticked</p>
      {PACKING_LIST.map((g) => (
        <fieldset key={g.title} className="flex flex-col gap-3">
          <legend className="mb-3 font-semibold">{g.title}</legend>
          <div className="tp-ticks">
            {g.items.map(([k, text]) => (
              <label key={k}>
                <input type="checkbox" checked={ticked.includes(k)} onChange={(e) => void tick(k, e.target.checked)} />
                <span>{text}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
  );
}

export const Phone = ({ number, label }: { number: string; label: string }) => (number ? <a href={telLink(number)} className="tp-link" aria-label={`Call ${label}, ${number}`}>{number}</a> : <span className="tp-soft">Number to follow</span>);

export function Guides({ info }: { info: TripInfo }) {
  if (!info.guides.length) return null;
  return (
    <Panel title="Your guides">
      <ul className="tp-list">
        {info.guides.map((g) => <li key={g.name} className="tp-item"><div><strong className="font-semibold">{g.name}</strong>{g.role && <><br /><span className="tp-soft">{g.role}</span></>}</div></li>)}
      </ul>
    </Panel>
  );
}
