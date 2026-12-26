'use client';

import type { BookingView, MoveOption } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { cohortName, dateRange, longDate, naira } from '@/lib/format';
import { batchOf, messageLink, mustChoose, mustConfirm } from '@/lib/traveller';
import { GiveUpSeat } from './give-up-seat';
import { kobo, PlanPicker, usePlan } from './plan';
import { errorText, Facts, Loading, PageHead, Panel } from './ui';

/** After a missed payment, or because they want to: agree the new dates, or pick another trip. */
export function MoveView({ booking: b, onDone }: { booking: BookingView; onDone: (b: BookingView) => void }) {
  const choosing = mustChoose(b);
  const options = useQuery({ queryKey: ['booking', b.id, 'move-options'], queryFn: () => api<MoveOption[]>(`/bookings/${b.id}/move-options`), refetchInterval: 60_000 });
  const [picked, setPicked] = useState<string>();
  const trips = options.data ?? [];
  const trip = trips.find((t) => t.cohortId === picked) ?? trips[0];
  // Nothing was missed: they came here to look, and their seat is safe until they say yes.
  const looking = !choosing && !mustConfirm(b);
  const missed = b.move?.missedDate ? `Your ${longDate(b.move.missedDate, false)} payment` : 'A payment';

  return (
    <div className="tp-page">
      {looking ? (
        <PageHead title="Move to another trip">Your seat in {b.cohort.title} stays yours unless you choose a new one. Everything you’ve paid{b.visaCost.amountMinor !== '0' && ', less the visa cost,'} goes with you, and there’s no fee.</PageHead>
      ) : choosing ? (
        <PageHead title="Choose your next trip">{missed} didn’t come through, and there’s no seat in the next batch for {b.cohort.title}. Everything you’ve paid goes towards the trip you pick.</PageHead>
      ) : (
        <PageHead title={`Your seat moved to ${batchOf(b)}`}>{missed} didn’t come through, so your place in {b.move?.fromTitle} is open to someone else. Everything you’ve paid moved with you.</PageHead>
      )}
      {options.error && <Notice tone="error">{errorText(options.error, 'We couldn’t load the trips. Refresh the page to try again.')}</Notice>}
      {options.isLoading && <Loading />}
      {trip && (
        <>
          {(choosing || looking) && <Trips title="Trips with a seat for you" trips={trips} value={trip.cohortId} onPick={setPicked} />}
          <Terms key={trip.cohortId} booking={b} trip={trip} onDone={onDone} onGone={() => { setPicked(undefined); void options.refetch(); }} />
          {!choosing && !looking && trips.length > 1 && <Trips title="Would another trip suit you better?" trips={trips} value={trip.cohortId} onPick={setPicked} />}
        </>
      )}
      {options.data && !trip && (
        <Panel title="No trip has a seat right now">
          <p>{looking ? 'Your seat here is safe. We’ll show new trips as they open.' : 'What you’ve paid stays yours. We’ll show new trips here as they open, or you can take your refund now.'}</p>
          <Link href={messageLink('move', b.id)} className="tp-b tp-pale">Message us</Link>
        </Panel>
      )}
      {looking ? <Link href={`/bookings/${b.id}/pay`} className="tp-link">Keep my seat here</Link> : <GiveUpSeat booking={b} title="None of these suit you?" />}
    </div>
  );
}

function Trips({ title, trips, value, onPick }: { title: string; trips: MoveOption[]; value: string; onPick: (id: string) => void }) {
  return (
    <Panel title={title}>
      <div className="tp-batches" role="group" aria-label="Trips">
        {trips.map((t) => (
          <button key={t.cohortId} type="button" aria-pressed={t.cohortId === value} onClick={() => onPick(t.cohortId)}>
            <strong>{cohortName(t.communityTag)}</strong>
            <span>{t.batchName ? `${t.batchName}, ` : ''}{dateRange(t.departureDate, t.returnDate)}</span>
            <span>{t.current ? 'Your seat is held here' : `${t.seatsLeft} of ${t.capacity} seats left`}</span>
            <span>{naira(t.total)}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

export function Terms({ booking: b, trip: t, onDone, onGone }: { booking: BookingView; trip: MoveOption; onDone: (b: BookingView) => void; onGone: () => void }) {
  // The price of the seat they are leaving, or of the one they missed a payment on.
  const old = b.move && b.move.state !== 'DONE' ? b.move.previousTotal : b.price.total;
  const [total, before, paidIn, visa] = [t.total, old, b.plan.paid, b.visaCost].map((m) => Number(m.amountMinor)) as [number, number, number, number];
  // A visa already applied for can't be moved, unless it was us who cancelled the trip.
  const spent = t.current || b.move?.reason === 'COHORT_CANCELLED' ? 0 : Math.min(visa, paidIn);
  const paid = paidIn - spent;
  const left = Math.max(0, total - paid);
  const back = Math.max(0, paid - total);
  const state = usePlan(left, t.firstPaymentDate, t.finalPaymentDate, 4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const confirm = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const moved = await api<BookingView>(`/bookings/${b.id}/move`, { method: 'POST', body: { cohortId: t.cohortId, termsVersion: t.termsVersion, plan: left ? state.plan.choice : { payments: 1 } } });
      onDone(moved);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      if (err instanceof ApiClientError && err.status === 409) onGone();
    }
  };

  return (
    <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
      <Panel title={left ? `Your new dates, by ${longDate(t.finalPaymentDate, false)}` : 'Nothing more to pay'}>
        {left ? <PlanPicker state={state} label="How many payments for what’s left?" max={6} /> : <p>What you’ve paid covers this trip.{back > 0 && ` We’ll send ${kobo(back)} back to the card or account you paid from.`}</p>}
        <p>By going ahead you accept this trip’s price, dates and terms. <Link href={`/cohorts/${t.slug}`} className="font-semibold underline">Read about the trip</Link></p>
        {error && <Notice tone="error">{error}</Notice>}
        <Button loading={busy} onClick={confirm}>{!t.current ? 'Take this seat' : left ? 'Confirm my new dates' : 'Confirm my seat'}</Button>
      </Panel>
      <Panel title="What it costs">
        <Facts
          rows={[
            ['New trip', naira(t.total)],
            ['Old trip', naira(old)],
            ['Difference', total === before ? 'None' : `${kobo(Math.abs(total - before))} ${total > before ? 'more' : 'less'}`],
            ['Already paid', naira(b.plan.paid)],
            ...(spent ? [['Visa cost, already spent', kobo(spent)] as [string, string]] : []),
          ]}
          total={back ? ['Coming back to you', kobo(back)] : ['Left to pay', kobo(left)]}
        />
        <p className="tp-soft">{t.title}, {dateRange(t.departureDate, t.returnDate)}, with {t.operatorName}.</p>
        <p className="tp-soft">No interest and no fee for moving.{left > 0 && ' A transaction charge is added to each payment.'}</p>
      </Panel>
    </div>
  );
}

export function MoveDone({ booking: b, onClose }: { booking: BookingView; onClose: () => void }) {
  const next = b.plan.instalments.find((i) => !i.paidAt);
  return (
    <div className="tp-page">
      <PageHead title="You’re set">{b.cohort.title}, {dateRange(b.cohort.departureDate, b.cohort.returnDate, 'long')}.</PageHead>
      <Panel title={next ? `Your next payment is on ${longDate(next.dueDate, false)}` : 'Nothing more to pay'}>
        <p>{next ? `It’s ${naira(next.amount)}. We’ll remind you 7, 3 and 1 day before each one.` : 'Any difference goes back to the card or account you paid from.'}</p>
        <div className="tp-row">
          <Link href={`/bookings/${b.id}/pay`} className="tp-b" onClick={onClose}>See my payments</Link>
          <Link href={`/bookings/${b.id}/documents`} className="tp-link" onClick={onClose}>Check my documents</Link>
        </div>
      </Panel>
    </div>
  );
}
