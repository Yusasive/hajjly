'use client';

import { STAGE_LABELS, TRACKER_STEPS, type BookingView, type NeedsView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { cohortPhoto } from '@/lib/cohort-photo';
import { longDate, naira, weekday } from '@/lib/format';
import { T } from '@/lib/prefs';
import { daysToGo, hotelOn, isPaidUp, lagosToday, nextPayment, outstanding, telLink, tripDay, useCohort, useDocuments, useTrip } from '@/lib/traveller';
import { Journey } from './journey';
import { Photo } from './photo';
import { Guides, PACK_SIZE, SaveToPhone } from './phone-pack';
import { Doors } from './plan';
import { Loading, PageHead, Panel, SampleNote, SeatsTaken } from './ui';

interface Props { booking: BookingView; greeting: string }
const wide = { '--l': '1.25fr' } as CSSProperties;
const untilFly = (b: BookingView) => {
  const days = daysToGo(b);
  return `${days} ${days === 1 ? 'day' : 'days'} until you fly with ${b.cohort.title}, ${longDate(b.cohort.departureDate)}.`;
};

function Todo({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return <li className="tp-item"><div><strong className="font-semibold">{title}</strong><br /><span className="tp-soft">{text}</span></div>{children}</li>;
}

function NeedFromYou({ booking: b }: { booking: BookingView }) {
  const docs = useDocuments(b.id).data;
  const base = `/bookings/${b.id}/documents`;
  const todo = docs ? outstanding(docs) : [];
  return (
    <Panel title="What we need from you">
      {!docs ? <Loading /> : todo.length === 0 ? <p>Nothing right now. We’ll email you if that changes.</p> : (
        <ul className="tp-list">
          {todo.slice(0, 4).map((d) => {
            const fix = d.document?.status === 'NEEDS_FIXING';
            const why = fix ? d.document?.rejectionReason : d.notes;
            return (
              <li key={d.type} className={`tp-item${fix ? ' tp-hot' : ''}`}>
                <div><strong className="font-semibold">{d.label}</strong>{why && <><br /><span className="tp-soft">{why}</span></>}</div>
                <Link href={base} className="tp-link" aria-label={`${fix ? 'Fix' : 'Add'}: ${d.label}`}>{fix ? 'Fix it' : 'Add it'}</Link>
              </li>
            );
          })}
        </ul>
      )}
      {todo.length > 4 && <Link href={base} className="tp-link">See all {todo.length}</Link>}
    </Panel>
  );
}

function VisaPanel({ booking: b }: { booking: BookingView }) {
  const stage = b.stage ? TRACKER_STEPS.indexOf(b.stage) : -1;
  return (
    <Panel title="Your visa">
      <p><strong className="font-semibold">{b.stage ? STAGE_LABELS[b.stage] : 'Not started yet'}.</strong> {!b.stage && 'It starts once your documents are in.'}</p>
      <div className="tp-bars" role="img" aria-label={stage < 0 ? 'Not started, 6 stages' : `Stage ${stage + 1} of 6`}>
        {TRACKER_STEPS.map((s, i) => <span key={s} className={i < stage || (i === stage && b.stage === 'READY_TO_TRAVEL') ? 'tp-done' : i === stage ? 'tp-now' : undefined} />)}
      </div>
      <Link href={`/bookings/${b.id}`} className="tp-link">See every stage</Link>
    </Panel>
  );
}

function CohortCard({ booking: b }: { booking: BookingView }) {
  const cohort = useCohort(b.cohort.slug);
  const hellos = useTrip(b.id).data?.group.hellos ?? 0;
  const photo = cohortPhoto(cohort?.communityTag ?? b.cohort.communityTag);
  return (
    <section className="tp-card tp-cohort">
      <Photo src={photo.src} alt={photo.alt} style={{ objectPosition: photo.position }} />
      <div>
        <h2>Your cohort</h2>
        {cohort && <SeatsTaken cohort={cohort} />}
        <p>{hellos === 0 ? 'Say hello before the airport.' : `${hellos} ${hellos === 1 ? 'person has' : 'people have'} said hello.`}</p>
        <Link href={`/bookings/${b.id}/group`} className="tp-b tp-pale"><T>Meet your group</T></Link>
      </div>
    </section>
  );
}

/** Step 1: the next payment comes first. */
export function PayingHome({ booking: b, greeting }: Props) {
  const next = nextPayment(b);
  return (
    <>
      <PageHead title={greeting}>{untilFly(b)}</PageHead>
      <Journey booking={b} />
      {next && (
        <section className="tp-hero hb-harbour" aria-label="Your next payment">
          <div>
            <span className="tp-soft">Next payment, {weekday(next.dueDate)}</span>
            <span className="tp-big">{naira(next.amount)}</span>
            <Link href={`/bookings/${b.id}/pay`} className="tp-b"><T>Pay now</T></Link>
          </div>
          <div><Doors booking={b} /></div>
        </section>
      )}
      <div className="tp-two" style={wide}><NeedFromYou booking={b} /><VisaPanel booking={b} /></div>
      <CohortCard booking={b} />
    </>
  );
}

/** Step 2: paid, and waiting for the visa. */
export function VisaHome({ booking: b, greeting }: Props) {
  const base = `/bookings/${b.id}`;
  const docs = useDocuments(b.id).data;
  const trip = useTrip(b.id).data;
  const needs = useQuery({ queryKey: ['booking', b.id, 'needs'], queryFn: () => api<NeedsView>(`${base}/needs`) }).data;
  const hellos = trip?.group.hellos ?? 0;
  const room = trip?.room ? `Room ${trip.room.replace(/^room /i, '')}.` : needs?.needs?.shareWith ? `You asked to share with ${needs.needs.shareWith}.` : 'Say who you’d like to share with, or what you need.';
  return (
    <>
      <PageHead title={greeting}>{untilFly(b)}</PageHead>
      <Journey booking={b} />
      <section className="tp-hero hb-harbour" aria-label="Your visa">
        <div>
          <span className="tp-soft"><T>Your visa</T></span>
          <span className="tp-big tp-when">{b.stage ? STAGE_LABELS[b.stage] : 'Waiting for your documents'}</span>
          <Link href={base} className="tp-b">See every stage</Link>
        </div>
        <div>
          <p className="text-[21px]">{b.nextAction}</p>
        </div>
      </section>
      {docs && outstanding(docs).length > 0 && <NeedFromYou booking={b} />}
      <div className="tp-two" style={wide}>
        <Panel title="Good to do now">
          <ul className="tp-list">
            <Todo title="Learn the steps of Umrah" text="A few minutes a day, with audio."><Link href={`${base}/guide`} className="tp-link" aria-label="Start the Umrah guide">Start</Link></Todo>
            <Todo title="Meet your group" text={hellos === 0 ? 'Be the first to say hello.' : `${hellos} ${hellos === 1 ? 'person has' : 'people have'} said hello.`}><Link href={`${base}/group`} className="tp-link">Meet them</Link></Todo>
            <Todo title="Check your room" text={room}><Link href={`/account/support?booking=${b.id}`} className="tp-link" aria-label="See your room and support">See it</Link></Todo>
          </ul>
        </Panel>
        <Panel title="Your payments">
          <p><strong className="font-semibold">{naira(b.plan.paid)} paid.</strong> Nothing more to pay.</p>
          <Link href={`${base}/pay`} className="tp-link">See receipts</Link>
        </Panel>
      </div>
    </>
  );
}

/** Step 3: the visa is approved, so what is left is the bag. */
export function PackingHome({ booking: b, greeting }: Props) {
  const base = `/bookings/${b.id}`;
  const trip = useTrip(b.id).data;
  const docs = useDocuments(b.id).data;
  const days = daysToGo(b);
  const packed = trip?.packing.length ?? 0;
  const g = trip?.group;
  return (
    <>
      <PageHead title={greeting}>{packed >= PACK_SIZE ? 'Everything’s ready, and your bag is packed.' : 'Your visa is approved. Now for your bag.'}</PageHead>
      <Journey booking={b} />
      <section className="tp-hero hb-harbour" aria-label="Your flight">
        <div>
          <span className="tp-soft">You fly {days === 0 ? '' : 'in'}</span>
          <span className="tp-big">{days === 0 ? 'Today' : `${days} ${days === 1 ? 'day' : 'days'}`}</span>
          <Link href={`${base}/pack`} className="tp-b">Open my travel pack</Link>
        </div>
        <div>
          <p className="text-[21px]">{weekday(b.cohort.departureDate.slice(0, 10))}.</p>
          <p>{trip?.info?.meetAt ? `Meet at: ${trip.info.meetAt}.` : 'We’ll show where and when to meet here.'}</p>
        </div>
      </section>
      <SampleNote show={trip?.info?.sample} />
      {docs && outstanding(docs).length > 0 && <NeedFromYou booking={b} />}
      <div className="tp-two" style={wide}>
        <Panel title="Before you fly">
          <ul className="tp-list">
            <Todo title="Join your WhatsApp group" text={g?.ready ? 'Your visa is approved, so it’s open.' : 'It’s up to you. Everyone in it can see your number.'}><Link href={`${base}/group`} className="tp-link" aria-label="Join your WhatsApp group">Join</Link></Todo>
            <Todo title="Pack your bag" text={`${packed} of ${PACK_SIZE} things ticked.`}><Link href={`${base}/pack`} className="tp-link"><T>Packing list</T></Link></Todo>
            <Todo title="Save the pack to your phone" text="So it opens without internet."><SaveToPhone bookingId={b.id} compact /></Todo>
          </ul>
        </Panel>
        {trip?.info?.guides.length ? <Guides info={trip.info} /> : <Panel title="Umrah, step by step"><p>With a counter for tawaf and sa’i.</p><Link href={`${base}/guide`} className="tp-link">Open the guide</Link></Panel>}
      </div>
    </>
  );
}

/** Step 4: on the trip. Works without internet once the pack is saved. */
export function TodayHome({ booking: b }: Props) {
  const base = `/bookings/${b.id}`;
  const trip = useTrip(b.id);
  const [lost, setLost] = useState(false);
  const info = trip.data?.info;
  const day = tripDay(b);
  const today = info?.days[day - 1];
  const hotel = info && hotelOn(info, day);
  const room = trip.data?.room;
  const callable = [...(info?.guides ?? []).filter((g) => g.phone).map((g) => ({ name: g.name, phone: g.phone })), ...(info?.hajjlyPhone ? [{ name: 'Hajjly', phone: info.hajjlyPhone }] : [])];
  return (
    <>
      <PageHead title={weekday(lagosToday())}>Day {day}{today ? `. ${today.title}.` : ` of your trip with ${b.cohort.title}.`}</PageHead>
      <Journey booking={b} />
      <SampleNote show={info?.sample} />
      {trip.error && !trip.data && <Notice tone="error">We couldn’t load today’s plan. Check your connection, or ask your guide.</Notice>}
      {!lost ? (
        <button type="button" className="tp-b tp-dark w-full" onClick={() => setLost(true)}><T>I’m lost</T></button>
      ) : (
        <section className="tp-hero hb-harbour tp-lost ui-rise" aria-label="If you are lost">
          <div>
            <h2 className="text-[27px]">Stay where you are. Show this to someone in uniform.</h2>
            <p className="tp-arabic" lang="ar" dir="rtl">أنا تائه. من فضلك ساعدني في الوصول إلى فندقي.</p>
            <p>I’m lost. Please help me get to my hotel.</p>
            {hotel && <p className="tp-arabic" lang="ar" dir="rtl">{[hotel.nameArabic, hotel.addressArabic].filter(Boolean).join('، ')}</p>}
            {hotel && <p>{[hotel.name, hotel.address].filter(Boolean).join(', ')}</p>}
            <div className="tp-row">
              {callable.map((p) => <a key={p.name} href={telLink(p.phone)} className="tp-b">Call {p.name}</a>)}
              <button type="button" className="tp-link" onClick={() => setLost(false)}>I’m okay now</button>
            </div>
          </div>
        </section>
      )}
      <div className="tp-two" style={wide}>
        <div>
          <Panel title="Today’s plan">
            {today?.text && <p>{today.text}</p>}
            {today?.plan.length ? (
              <ol>{today.plan.map((p) => <li key={p.time + p.title} className="tp-hour"><span>{p.time}</span><div><strong className="font-semibold">{p.title}</strong>{p.text && <><br /><span className="tp-soft">{p.text}</span></>}</div></li>)}</ol>
            ) : trip.isLoading ? <Loading /> : <p>Your guide will share today’s plan with the group.</p>}
            <Link href={base} className="tp-link">See the whole trip</Link>
          </Panel>
          {!isPaidUp(b) && <Panel title="Your payments"><p>{naira(b.plan.left)} is still to pay.</p><Link href={`${base}/pay`} className="tp-link">See my payments</Link></Panel>}
        </div>
        <div>
          {info?.meetingPoint && <Panel title="If you get separated"><p>Meet at <strong className="font-semibold">{info.meetingPoint}</strong>.</p></Panel>}
          <Panel title="Umrah, step by step"><p>With a counter for tawaf and sa’i.</p><Link href={`${base}/guide`} className="tp-b tp-pale">Open the guide</Link></Panel>
          {hotel && <Panel title="Your hotel"><p><strong className="font-semibold">{hotel.name}</strong>{room && `, room ${room.replace(/^room /i, '')}`}</p>{hotel.address && <p>{hotel.address}</p>}<Link href={`${base}/pack`} className="tp-link">Open my travel pack</Link></Panel>}
          <SaveToPhone bookingId={b.id} />
        </div>
      </div>
    </>
  );
}
