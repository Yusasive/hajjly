import type { CohortSummary } from '@hajjly/shared';
import Link from 'next/link';
import { SeatMeter, seatsText } from '@/components/brand/seat-meter';
import { cohortPhoto } from '@/lib/cohort-photo';
import { cohortName, dateRange, money } from '@/lib/format';

export function CohortCard({ cohort, headingLevel: Heading = 'h2', payBy }: { cohort: CohortSummary; headingLevel?: 'h2' | 'h3'; payBy?: string }) {
  const photo = cohortPhoto(cohort.communityTag);
  const name = cohortName(cohort.communityTag);
  const dates = dateRange(cohort.departureDate, cohort.returnDate);
  return (
    <article className="hb-card">
      <img className="hb-photo" src={photo.src} alt="" loading="lazy" style={{ objectPosition: photo.position }} />
      <div className="hb-card-body">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <Heading className="hb-card-title">{name}</Heading>
          <span className="font-medium">{dates}</span>
        </div>
        <div className="hb-stack gap-2.5">
          <SeatMeter capacity={cohort.capacity} seatsLeft={cohort.seatsLeft} />
          <span>{seatsText(cohort.capacity, cohort.seatsLeft)}</span>
        </div>
        <p className="hb-soft">
          {cohort.title}, with {cohort.operatorName}.
        </p>
        <p className="font-medium">{cohort.seatsLeft === 0 ? (payBy ? 'Full for now. Try the next batch.' : 'Full for now') : payBy ? `Pay at once or in instalments, by ${payBy}` : cohort.access === 'OPEN' ? 'Reserve straight away' : 'Short application'}</p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
          <span className="text-[22px] font-semibold">{money(cohort.price.total)}</span>
          <Link className="hb-btn" href={`/cohorts/${cohort.slug}`} aria-label={`View cohort: ${name}, ${dates}`}>
            View cohort
          </Link>
        </div>
      </div>
    </article>
  );
}
