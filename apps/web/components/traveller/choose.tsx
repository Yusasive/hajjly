'use client';

import { daysBeforeDeparture, VISA_RETRY_DAYS, type BookingView, type MoveOption, type RefundQuote, type TravellerDocumentsView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cohortName, dateRange, longDate, naira, weekday } from '@/lib/format';
import { useMe } from '@/lib/session';
import { messageLink, useDocuments } from '@/lib/traveller';
import { toast } from '@/lib/toast';
import { GiveUpSeat } from './give-up-seat';
import { Terms } from './move';
import { kobo } from './plan';
import { errorText, Facts, Loading, PageHead, Panel } from './ui';

interface Option { key: string; title: string; text: string; trip?: MoveOption }

const useMoveOptions = (b: BookingView) => useQuery({ queryKey: ['booking', b.id, 'move-options'], queryFn: () => api<MoveOption[]>(`/bookings/${b.id}/move-options`), refetchInterval: 60_000 });
const useQuote = (b: BookingView) => useQuery({ queryKey: ['booking', b.id, 'refund-quote'], queryFn: () => api<RefundQuote>(`/bookings/${b.id}/refund-quote`) });
const back = (q: RefundQuote) => naira({ amountMinor: q.calculation.amountMinor, currency: q.paid.currency });

/** Pick one, then do it: the same shape for a cancelled trip and a refused visa. */
function Choices({ booking: b, options, topic, onDone, onRetry, onGone }: { booking: BookingView; options: Option[]; topic: 'cancelled' | 'visa'; onDone: (b: BookingView) => void; onRetry?: () => Promise<void>; onGone: () => void }) {
  const [picked, setPicked] = useState<string>();
  const [going, setGoing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const option = options.find((o) => o.key === picked);

  if (going && option?.trip) {
    return (
      <div className="ui-rise flex flex-col gap-4">
        <Terms booking={b} trip={option.trip} onDone={onDone} onGone={() => { setGoing(false); setPicked(undefined); onGone(); }} />
        <button type="button" className="tp-link" onClick={() => setGoing(false)}>Back to my choices</button>
      </div>
    );
  }
  if (going && option?.key === 'refund') return <GiveUpSeat booking={b} title="Take my refund" now={{ yes: 'Start my refund', no: 'Back to my choices', onNo: () => setGoing(false) }} />;

  const go = async () => {
    if (!option) return setError('Pick one first.');
    if (option.key !== 'retry') return setGoing(true);
    setBusy(true);
    try {
      await onRetry!();
    } catch (err) {
      toast.error(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Panel title="What would you like to do?">
      <div className="tp-options" role="group" aria-label="Your choices">
        {options.map((o) => (
          <button key={o.key} type="button" aria-pressed={o.key === picked} onClick={() => { setPicked(o.key); setError(undefined); }}>
            <strong>{o.title}</strong>
            <span>{o.text}</span>
          </button>
        ))}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="tp-row">
        <Button loading={busy} onClick={go}>Choose this</Button>
        <Link href={messageLink(topic, b.id)} className="tp-link">Talk to us first</Link>
      </div>
    </Panel>
  );
}

function tripOption(b: BookingView, t: MoveOption, carried: number): Option {
  const left = Number(t.total.amountMinor) - carried;
  const cost = left > 0 ? `${naira(t.total)}, so ${kobo(left)} left to pay.` : left < 0 ? `${naira(t.total)}, so ${kobo(-left)} comes back to you.` : `${naira(t.total)}, with nothing more to pay.`;
  return { key: t.cohortId, trip: t, title: `Move to ${cohortName(t.communityTag)}, ${longDate(t.departureDate, false).replace(/^\d+ /, '')}`, text: `${dateRange(t.departureDate, t.returnDate, 'long')}, with ${t.operatorName}. ${t.seatsLeft} of ${t.capacity} seats left. ${cost}` };
}

/** The operator or Hajjly called the trip off: another trip, or everything back. */
export function TripCancelled({ booking: b, onDone }: { booking: BookingView; onDone: (b: BookingView) => void }) {
  const trips = useMoveOptions(b);
  const quote = useQuote(b).data;
  if (trips.isLoading) return <Loading />;
  const paid = Number(b.plan.paid.amountMinor);
  const options: Option[] = [
    ...(trips.data ?? []).slice(0, 6).map((t) => tripOption(b, t, paid)),
    { key: 'refund', title: 'Take my refund', text: `${quote ? `${back(quote)}, to` : 'To'} the card or account you paid from.` },
  ];
  return (
    <div className="tp-page">
      <PageHead title="Your trip isn’t going ahead">{b.cohort.title}, {dateRange(b.cohort.departureDate, b.cohort.returnDate, 'long')}, was cancelled. We’re sorry. This isn’t anything you did.</PageHead>
      <Panel title="What this means">
        <p>You won’t lose what you paid for your seat. You can move to another trip, or take your money back.</p>
      </Panel>
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <div>
          {trips.error && <Notice tone="error">{errorText(trips.error, 'We couldn’t load other trips. Refresh the page to try again.')}</Notice>}
          <Choices booking={b} options={options} topic="cancelled" onDone={onDone} onGone={() => void trips.refetch()} />
        </div>
        <Panel title="Your money">
          <Facts
            rows={[['You paid for your seat', naira(b.plan.paid)], ['Fee for moving', 'None'], ...(quote && quote.charges.amountMinor !== '0' ? [['Transaction charges', 'Not refunded'] as [string, string]] : [])]}
            total={quote ? ['If you take a refund', back(quote)] : undefined}
          />
          <p>If the trip you move to costs more, you pay the difference. If it costs less, the difference comes back to you.</p>
          {b.move?.chooseBy && <p><strong className="font-semibold">Choose by {weekday(b.move.chooseBy)}.</strong> If we don’t hear from you, we’ll start your refund.</p>}
        </Panel>
      </div>
    </div>
  );
}

export function VisaRefused({ booking: b, onDone }: { booking: BookingView; onDone: (b: BookingView) => void }) {
  const queryClient = useQueryClient();
  const me = useMe();
  const trips = useMoveOptions(b);
  const quote = useQuote(b).data;
  const docs = useDocuments(b.id).data;
  const news = docs?.history.find((h) => h.stage === 'VISA_REFUSED');
  const month = longDate(b.cohort.departureDate, false).replace(/^\d+ /, '');
  const time = daysBeforeDeparture(b.cohort.departureDate.slice(0, 10), new Date()) >= VISA_RETRY_DAYS;
  const carried = Math.max(0, Number(b.plan.paid.amountMinor) - Number(b.visaCost.amountMinor));
  const spent = b.visaCost.amountMinor !== '0';

  const retry = async () => {
    queryClient.setQueryData(['documents', b.id], await api<TravellerDocumentsView>(`/bookings/${b.id}/visa-retry`, { method: 'POST', body: {} }));
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['booking', b.id] }), queryClient.invalidateQueries({ queryKey: ['bookings'] })]);
  };
  const options: Option[] = [
    ...(time ? [{ key: 'retry', title: `Try again for ${month}`, text: 'Send new papers, like a new photograph, and we’ll apply again. There’s time, but no promise.' }] : []),
    ...(trips.data ?? []).slice(0, 5).map((t) => tripOption(b, t, carried)),
    { key: 'refund', title: 'Take my refund', text: `${quote ? `${back(quote)}: what` : 'What'} you’ve paid, less our service fee${spent ? ' and what the operator has already spent' : ''}.` },
  ];
  return (
    <div className="tp-page">
      <PageHead title="Your visa was refused">We’re sorry{b.traveller.mine && me.data?.firstName ? `, ${me.data.firstName}` : ''}. We know how much you were looking forward to this.{news && ` We got the news on ${weekday(news.at.slice(0, 10))}.`}</PageHead>
      <Panel title="What we know">
        {news?.note ? <p>The reason given was: <strong className="font-semibold">{news.note}</strong></p> : <p>We weren’t given a reason we can show here. Message us and we’ll tell you what we know.</p>}
        <p>A refusal doesn’t stop you applying again.</p>
      </Panel>
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <Choices booking={b} options={options} topic="visa" onDone={onDone} onRetry={retry} onGone={() => void trips.refetch()} />
        <Panel title="Your money">
          {!quote ? <Loading /> : (
            <Facts
              rows={[
                ['You paid for your seat', naira(b.plan.paid)],
                ['Visa cost so far', spent ? naira(b.visaCost) : 'None recorded'],
                ['Kept if you take a refund', naira({ amountMinor: quote.calculation.keptMinor ?? '0', currency: quote.paid.currency })],
                ['Transaction charges', 'Not refunded'],
              ]}
              total={['If you take a refund', back(quote)]}
            />
          )}
          <p>Nothing is taken until you choose.</p>
        </Panel>
      </div>
    </div>
  );
}
