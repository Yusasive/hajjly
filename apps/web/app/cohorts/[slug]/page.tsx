import type { CohortDetail } from '@hajjly/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SimpleMarkdown } from '@/components/simple-markdown';
import { communityLabel, formatDate, formatDateTime, money, nights } from '@/lib/format';
import { serverGet } from '@/lib/server-api';
import { BookAction } from './book-action';
import { SeatsLeft } from './seats-left';

export const revalidate = 60;
export const dynamicParams = true;
export function generateStaticParams() {
  return []; // rendered on first request, then cached for 60 seconds
}

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const cohort = await serverGet<CohortDetail>(`/cohorts/${(await params).slug}`);
  return { title: cohort?.title ?? 'Cohort' };
}

/** T-04: package, operator, dates, inclusions, total price, terms and refund policy, before any button. */
export default async function CohortPage({ params }: Params) {
  const cohort = await serverGet<CohortDetail>(`/cohorts/${(await params).slug}`);
  if (!cohort) notFound();
  const bookable = cohort.status === 'OPEN' && cohort.seatsLeft > 0;

  return (
    <article className="mx-auto grid max-w-5xl gap-10 px-5 py-10 lg:grid-cols-[1fr_340px]">
      <div className="flex flex-col gap-10">
        <header>
          <p className="text-sm font-medium uppercase tracking-widest text-gold">{communityLabel(cohort.communityTag)} cohort</p>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">{cohort.title}</h1>
          <p className="mt-3 text-ink/70">
            {formatDate(cohort.departureDate)} to {formatDate(cohort.returnDate)} · {nights(cohort.departureDate, cohort.returnDate)} nights
          </p>
          <p className="mt-1 text-sm text-ink/60">
            Operated by <span className="font-medium text-ink">{cohort.operator.name}</span>, licence {cohort.operator.licenceNumber}
          </p>
        </header>

        <section aria-labelledby="included">
          <h2 id="included" className="text-2xl font-semibold">What is included</h2>
          <p className="mt-1 text-sm text-ink/60">{cohort.packageName}</p>
          <ul className="mt-4 divide-y divide-ink/10 rounded-2xl border border-ink/10 bg-white">
            {cohort.inclusions.map((inc) => (
              <li key={inc.label} className="px-5 py-4">
                <p className="font-medium">{inc.label}</p>
                {inc.detail && <p className="text-sm text-ink/60">{inc.detail}</p>}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="refunds">
          <h2 id="refunds" className="text-2xl font-semibold">If you need to cancel</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {cohort.refundPolicy.map((line) => (
              <li key={line} className="rounded-xl bg-white px-5 py-4 text-ink/80 ring-1 ring-ink/10">{line}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="documents">
          <h2 id="documents" className="text-2xl font-semibold">Documents you will need</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {cohort.documentChecklist.map((d) => (
              <li key={d.type} className="rounded-xl bg-white px-4 py-3 text-sm ring-1 ring-ink/10">
                <span className="font-medium">{d.label}</span>
                {!d.required && <span className="text-ink/50"> (if needed)</span>}
                {d.notes && <span className="block text-ink/60">{d.notes}</span>}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="terms">
          <h2 id="terms" className="text-2xl font-semibold">Terms</h2>
          <div className="mt-4 rounded-2xl bg-white p-6 ring-1 ring-ink/10">
            <SimpleMarkdown source={cohort.termsMarkdown} />
            <p className="mt-6 text-xs text-ink/50">Terms version {cohort.termsVersion}</p>
          </div>
        </section>
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-2xl border border-ink/10 bg-white p-6 shadow-sm">
          <SeatsLeft cohortId={cohort.id} initial={{ cohortId: cohort.id, status: cohort.status, capacity: cohort.capacity, seatsLeft: cohort.seatsLeft }} />
          <dl className="mt-5 flex flex-col gap-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink/70">Package price</dt><dd>{money(cohort.price.packagePrice)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink/70">Hajjly service fee</dt><dd>{money(cohort.price.serviceFee)}</dd></div>
            <div className="mt-2 flex justify-between border-t border-ink/10 pt-3 text-base font-semibold"><dt>Total</dt><dd>{money(cohort.price.total)}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-ink/60">You pay the operator through Paystack. Hajjly never holds your money.</p>

          <ul className="mt-5 flex flex-col gap-1 text-sm text-ink/70">
            {cohort.applicationDeadline && <li>Apply by {formatDateTime(cohort.applicationDeadline)}</li>}
            <li>Pay in full by {formatDateTime(cohort.paymentDeadline)}</li>
            <li>Seats are held for {cohort.holdHours} hours while you pay</li>
          </ul>

          <div className="mt-6">
            <BookAction cohortId={cohort.id} slug={cohort.slug} access={cohort.access} bookable={bookable || (cohort.access === 'APPLICATION' && cohort.status === 'FULL')} />
          </div>
          <p className="mt-2 text-center text-xs text-ink/60">
            {cohort.access === 'APPLICATION' ? 'Hajjly reviews each application. You pay only once a seat is held for you.' : `Reserving holds your seat for ${cohort.holdHours} hours while you pay.`}
          </p>
        </div>
      </aside>
    </article>
  );
}
