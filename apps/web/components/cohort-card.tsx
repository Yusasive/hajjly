import type { CohortSummary } from '@hajjly/shared';
import Link from 'next/link';
import { communityLabel, formatDate, money, nights } from '@/lib/format';

export function CohortCard({ cohort }: { cohort: CohortSummary }) {
  const full = cohort.seatsLeft === 0;
  return (
    <Link href={`/cohorts/${cohort.slug}`} className="group flex flex-col rounded-2xl border border-ink/10 bg-white p-6 shadow-sm transition hover:border-pine/40 hover:shadow-md">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="rounded-full bg-sand-100 px-3 py-1 font-medium text-ink/80">{communityLabel(cohort.communityTag)}</span>
        <span className={full ? 'font-medium text-clay' : 'font-medium text-pine'}>{full ? 'Full' : `${cohort.seatsLeft} of ${cohort.capacity} seats left`}</span>
      </div>
      <h3 className="mt-4 text-xl font-semibold group-hover:text-pine">{cohort.title}</h3>
      <p className="mt-1 text-sm text-ink/75">
        {formatDate(cohort.departureDate)} · {nights(cohort.departureDate, cohort.returnDate)} nights · {cohort.operatorName}
      </p>
      <div className="mt-6 flex items-end justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-ink/75">Total price</p>
          <p className="text-2xl font-semibold">{money(cohort.price.total)}</p>
        </div>
        {cohort.access === 'APPLICATION' && <span className="text-xs text-ink/75">Short application</span>}
      </div>
    </Link>
  );
}
