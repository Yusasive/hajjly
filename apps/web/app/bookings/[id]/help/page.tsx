'use client';

import { URGENT_KINDS, URGENT_LABELS, type TripInfo, type UrgentKind } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { callable, Lost } from '@/components/traveller/lost';
import { Phone } from '@/components/traveller/phone-pack';
import { errorText, Facts, Loading, PageHead, Panel, Pills, SampleNote } from '@/components/traveller/ui';
import { useUrgentHelp } from '@/lib/care';
import { hotelOn, lagosToday, messageLink, telLink, tripDay, useBooking, useTrip } from '@/lib/traveller';

const shift = (date: string, days: number) => new Date(Date.parse(date.slice(0, 10)) + days * 86_400_000).toISOString().slice(0, 10);

const steps = (kind: UrgentKind, info?: TripInfo | null): string[] =>
  ({
    ILL: ['If it’s serious, call emergency services first.', 'Stay where you are and tell your room mate or your guide.', info?.insurer ? 'Keep your insurance number ready. It’s on this page.' : 'Keep any insurance papers you have ready.'],
    PASSPORT: ['Check your room, your bag and the coach.', 'Tell your guide. They’ll help you report it.', 'You’ll need the Nigerian mission for a new travel document. Hajjly has the scan you sent us.'],
    MISSING_PERSON: ['Call them, then the person they share a room with.', info?.meetingPoint ? `Go to the meeting point, ${info.meetingPoint}.` : 'Go to the place your group agreed to meet.', 'Tell your guide straight away. Don’t wait.'],
    UNSAFE: ['Go somewhere with other people, like the hotel lobby.', 'Call whichever guide you trust. You don’t have to say why.', 'You can ask us to move you to another room or group.'],
    OTHER: ['Tell your guide first, if you can.', 'Or tell us below.'],
  })[kind];

/** Urgent help on the trip. Saved with the travel pack, so it opens without internet. */
export default function HelpNowPage() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  const trip = useTrip(id);
  const { waiting, help, ask } = useUrgentHelp(id);
  const [kind, setKind] = useState<UrgentKind>();
  const [where, setWhere] = useState('');
  const [wantsWoman, setWantsWoman] = useState(false);
  const [again, setAgain] = useState<string>();
  const [lost, setLost] = useState(false);
  const b = booking.data;
  if (!b) return booking.error ? <Notice tone="error">{errorText(booking.error, 'We couldn’t load this. If it’s urgent, call your guide.')}</Notice> : <Loading />;

  const today = lagosToday();
  if (b.status !== 'PAID' || today < shift(b.cohort.departureDate, -1) || today > shift(b.cohort.returnDate, 1)) {
    return (
      <div className="tp-page">
        <PageHead title="Get help now">This page is for when you’re on the trip.</PageHead>
        <Panel title="Need us before or after?"><p>It opens the day before you fly. Until then, message us and we’ll reply there.</p><Link href={messageLink('support', id)} className="tp-b">Message us</Link></Panel>
      </div>
    );
  }

  const info = trip.data?.info;
  const day = tripDay(b);
  const hotel = info && hotelOn(info, day);
  const room = trip.data?.room;
  const people = callable(info);
  const sent = help && !help.closedAt && help.id !== again ? help : null;
  const form = !sent && (!waiting || !!waiting.refused);
  const send = () => {
    ask({ kind: kind!, where: where.trim(), wantsWoman });
    setKind(undefined);
    setWhere('');
  };

  return (
    <div className="tp-page">
      <PageHead title="Get help now">Calling is always quicker than typing.</PageHead>
      <SampleNote show={info?.sample} />
      <section className="tp-hero hb-harbour" aria-label="Call someone">
        <div>
          <h2 className="text-[27px]">In danger, or very ill?</h2>
          {info?.emergencyPhone ? <a href={telLink(info.emergencyPhone)} className="tp-b">Call emergency services, {info.emergencyPhone}</a> : <p>Ask anyone near you to call emergency services.</p>}
        </div>
        <div className="flex flex-col gap-3">
          {people.map((p) => <a key={p.name} href={telLink(p.phone)} className="tp-b tp-pale">Call {p.name}</a>)}
          {people.length === 0 && <p>Your guides’ numbers aren’t here yet. Ask for help below, or tell anyone from your group.</p>}
        </div>
      </section>

      <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
        <div>
          <div aria-live="assertive" className="contents">
            {waiting && !waiting.refused && !sent && (
              <Panel title="Sending it now">
                <p><strong className="font-semibold">Hajjly doesn’t have it yet.</strong> It sends by itself when you’re back online, as long as Hajjly is open on this phone. Please call as well.</p>
              </Panel>
            )}
            {sent && (
              <Panel title="We’re on it">
                <p>{sent.takenBy ? `${sent.takenBy} is looking after this.` : 'Your operator and the team at Hajjly have been told.'} {sent.wantsWoman && 'We’ve told them you’d like to talk to a woman.'}</p>
                <p>If nobody has called you in a few minutes, call one of the numbers above.</p>
                <button type="button" className="tp-link" onClick={() => setAgain(sent.id)}>Something else has happened</button>
              </Panel>
            )}
            {waiting?.refused && <Notice tone="error">We couldn’t send that: {waiting.refused} Please call one of the numbers above.</Notice>}
          </div>
          {form && (
            <Panel title="What’s happened?">
              <Pills label="What’s happened?" options={URGENT_KINDS.map((k) => [k, URGENT_LABELS[k]] as const)} on={(k) => k === kind} onPick={setKind} />
              {kind && (
                <div className="ui-rise flex flex-col gap-5">
                  <ol className="tp-dots">{steps(kind, info).map((s) => <li key={s}>{s}</li>)}</ol>
                  <label className="flex flex-col gap-2">Where are you? You can leave this empty.<textarea rows={2} maxLength={500} value={where} onChange={(e) => setWhere(e.target.value)} /></label>
                  <label className="tp-check"><input type="checkbox" checked={wantsWoman} onChange={(e) => setWantsWoman(e.target.checked)} /><span>I’d like to talk to a woman.</span></label>
                  <Button onClick={send}>Ask Hajjly for help</Button>
                  <p className="tp-soft">We tell your operator and the team at Hajjly. No internet? It sends when you’re back online, so please call as well.</p>
                </div>
              )}
            </Panel>
          )}
        </div>
        <div>
          <Panel title="Show this to someone">
            <p className="tp-arabic text-[30px] leading-relaxed" lang="ar" dir="rtl">أحتاج إلى مساعدة. من فضلك اتصل بمرشدي.</p>
            <p>I need help. Please call my guide.</p>
            {people[0] && <p className="text-[27px] font-semibold"><a href={telLink(people[0].phone)}>{people[0].phone}</a></p>}
            {!lost && <button type="button" className="tp-b tp-dark" onClick={() => setLost(true)}>I’m lost</button>}
          </Panel>
          {lost && <Lost info={info} day={day} onOkay={() => setLost(false)} />}
          <Panel title="Your details">
            <Facts
              rows={[
                ['Hotel', hotel ? `${hotel.name}${room ? `, room ${room.replace(/^room /i, '')}` : ''}` : 'To follow'],
                ['Travel insurance', info?.insurer ? [info.insurer, info.policyNumber].filter(Boolean).join(', ') : 'To follow'],
                ['Insurance helpline', <Phone key="i" number={info?.insurancePhone ?? ''} label="the insurance helpline" />],
                ['Nigerian mission', <Phone key="m" number={info?.missionPhone ?? ''} label="the Nigerian mission" />],
              ]}
            />
          </Panel>
        </div>
      </div>
    </div>
  );
}
