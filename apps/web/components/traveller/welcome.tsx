'use client';

import type { BatchView, CohortSummary, Page } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { BookAction } from '@/app/cohorts/[slug]/book-action';
import { seatsText, SeatMeter } from '@/components/brand/seat-meter';
import { api } from '@/lib/api';
import { cohortPhoto } from '@/lib/cohort-photo';
import { cohortName, dateRange, longDate, monthName, naira } from '@/lib/format';
import { Photo } from './photo';
import { Loading, Panel } from './ui';

function Trip({ cohort: c }: { cohort: CohortSummary }) {
  const photo = cohortPhoto(c.communityTag);
  return (
    <section className="tp-card ui-rise">
      <Photo src={photo.src} alt="" style={{ objectPosition: photo.position }} />
      <div>
        <h2>{cohortName(c.communityTag)}</h2>
        <p className="font-medium">{dateRange(c.departureDate, c.returnDate)}</p>
      </div>
      <div className="flex flex-col gap-2">
        <SeatMeter capacity={c.capacity} seatsLeft={c.seatsLeft} />
        <span>{seatsText(c.capacity, c.seatsLeft)}</span>
      </div>
      <p className="tp-soft">{c.title}, with {c.operatorName}.</p>
      <div className="flex flex-col gap-3">
        <div className="tp-row justify-between">
          <strong className="text-[22px] font-semibold">{naira(c.price.total)}</strong>
          <Link href={`/cohorts/${c.slug}`} className="tp-link" aria-label={`What’s included, ${c.title}`}>What’s included</Link>
        </div>
        {c.seatsLeft > 0 ? <BookAction cohortId={c.id} slug={c.slug} access={c.access} bookable /> : <p className="font-medium">Full for now.</p>}
      </div>
    </section>
  );
}

/** Home before someone has a seat: pick when, then who with. */
export function Welcome() {
  const batches = useQuery({ queryKey: ['batches'], queryFn: () => api<BatchView[]>('/batches') });
  const cohorts = useQuery({ queryKey: ['cohorts', 'open'], queryFn: () => api<Page<CohortSummary>>('/cohorts?limit=50') });
  const [picked, setPicked] = useState<string>();

  if (batches.isLoading || cohorts.isLoading) return <Loading />;
  if (cohorts.error) return <Notice tone="error">We couldn’t load the trips. Refresh the page to try again.</Notice>;

  const all = cohorts.data?.items ?? [];
  const groups = (batches.data ?? []).map((b) => ({ id: b.id, title: monthName(b.month), text: `${b.name}, last payment by ${longDate(b.finalPaymentDate, false)}`, trips: all.filter((c) => c.batch?.id === b.id) }));
  const rest = all.filter((c) => !groups.some((g) => g.id === c.batch?.id));
  if (rest.length) groups.push({ id: 'other', title: groups.length ? 'Other dates' : 'All trips', text: 'Trips outside the yearly batches', trips: rest });
  const group = groups.find((g) => g.id === picked) ?? groups.find((g) => g.trips.length) ?? groups[0];

  if (!group) return <Panel title="New trips are on the way"><p>There’s nothing to book right now. We’ll add new cohorts here as soon as they open.</p></Panel>;
  return (
    <>
      <div className="tp-batches" role="group" aria-label="When you’d like to go">
        {groups.map((g) => (
          <button key={g.id} type="button" aria-pressed={g === group} onClick={() => setPicked(g.id)}>
            <strong>{g.title}</strong>
            <span>{g.text}</span>
          </button>
        ))}
      </div>
      {group.trips.length ? (
        <div className="tp-trips">{group.trips.map((c) => <Trip key={c.id} cohort={c} />)}</div>
      ) : (
        <Panel title="Cohorts are on the way"><p>Nothing is open in this batch yet. Try another one.</p></Panel>
      )}
    </>
  );
}
