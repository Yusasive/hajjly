import type { CohortDetail } from '@hajjly/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CheckItem } from '@/components/brand/blocks';
import { PublicPage } from '@/components/brand/public-page';
import { SimpleMarkdown } from '@/components/simple-markdown';
import { cohortPhoto } from '@/lib/cohort-photo';
import { cohortName, dateRange, formatDateTime, money, nights } from '@/lib/format';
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

  const photo = cohortPhoto(cohort.communityTag);
  const days = nights(cohort.departureDate, cohort.returnDate) + 1;

  return (
    <PublicPage>
      <section className="hb-harbour">
        <div className="hb-in hb-hero">
          <div className="hb-hero-copy">
            <Link href="/cohorts" className="hb-link self-start">
              All cohorts
            </Link>
            <h1 className="hb-h1">{cohort.title}</h1>
            <p className="hb-lede">
              {dateRange(cohort.departureDate, cohort.returnDate, 'long')}, with {cohort.operator.name}, a licensed operator (licence {cohort.operator.licenceNumber})
            </p>
          </div>
          <div className="w-full max-w-[520px] justify-self-center">
            <img className="hb-photo rounded-t-[28px]" src={photo.src} alt={photo.alt} style={{ aspectRatio: '4 / 3', objectPosition: photo.position }} />
          </div>
        </div>
      </section>

      <div className="hb-in hb-two hb-two-start hb-wide-left pb-[clamp(64px,7.2vw,104px)] pt-[72px]">
        <div className="hb-stack gap-[72px]">
          <section aria-labelledby="together" className="hb-stack gap-6">
            <h2 id="together" className="hb-h2-sm">
              {days} days together
            </h2>
            <p className="hb-big hb-soft">
              {cohort.packageName}. One group of {cohort.capacity}, {cohort.communityTag ? `with ${cohortName(cohort.communityTag).toLowerCase()} at its heart` : 'open to anyone, from any background'}.
            </p>
            <div className="grid gap-6 sm:grid-cols-2">
              <img className="hb-photo h-[220px] rounded-[22px]" src="/brand/makkah.webp" alt="Hands raised in prayer before the Kaaba in Makkah" loading="lazy" style={{ objectPosition: 'center 30%' }} />
              <img className="hb-photo h-[220px] rounded-[22px]" src="/brand/madinah.webp" alt="Worshippers under the umbrellas at the Prophet’s Mosque in Madinah" loading="lazy" style={{ objectPosition: 'center 70%' }} />
            </div>
          </section>

          <section aria-labelledby="included" className="hb-stack gap-6">
            <h2 id="included" className="hb-h2-sm">
              What’s included
            </h2>
            <ul className="hb-checks sm:grid-cols-2">
              {cohort.inclusions.map((inc) => (
                <CheckItem key={inc.label}>
                  {inc.label}
                  {inc.detail && <span className="hb-soft block text-[17px]">{inc.detail}</span>}
                </CheckItem>
              ))}
            </ul>
          </section>

          <section aria-labelledby="refunds" className="hb-stack gap-6">
            <h2 id="refunds" className="hb-h2-sm">
              If plans change
            </h2>
            <ul className="hb-terms">
              {cohort.refundPolicy.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="documents" className="hb-stack gap-6">
            <h2 id="documents" className="hb-h2-sm">
              Papers to have ready
            </h2>
            <ul className="hb-checks sm:grid-cols-2">
              {cohort.documentChecklist.map((d) => (
                <CheckItem key={d.type}>
                  {d.label}
                  {!d.required && <span className="hb-soft"> (if needed)</span>}
                  {d.notes && <span className="hb-soft block text-[17px]">{d.notes}</span>}
                </CheckItem>
              ))}
            </ul>
          </section>

          <section aria-labelledby="terms" className="hb-stack gap-6">
            <h2 id="terms" className="hb-h2-sm">
              Terms
            </h2>
            <div className="rounded-[18px] bg-[#eff4f5] p-6">
              <SimpleMarkdown source={cohort.termsMarkdown} />
              <p className="hb-soft mt-6 text-base">Terms version {cohort.termsVersion}</p>
            </div>
          </section>
        </div>

        <aside aria-label="Your seat" className="hb-first-mobile hb-panel hb-raised hb-stack sticky top-6 gap-5">
          <SeatsLeft cohortId={cohort.id} initial={{ cohortId: cohort.id, status: cohort.status, capacity: cohort.capacity, seatsLeft: cohort.seatsLeft }} />
          <dl className="hb-stack gap-5">
            <div className="hb-row">
              <dt>Package</dt>
              <dd>{money(cohort.price.packagePrice)}</dd>
            </div>
            <div className="hb-row">
              <dt>Hajjly service fee</dt>
              <dd>{money(cohort.price.serviceFee)}</dd>
            </div>
            <div className="hb-row hb-total">
              <dt>Total</dt>
              <dd>{money(cohort.price.total)}</dd>
            </div>
          </dl>
          <BookAction cohortId={cohort.id} slug={cohort.slug} access={cohort.access} bookable={bookable || (cohort.access === 'APPLICATION' && cohort.status === 'FULL')} />
          <p className="hb-soft text-[17px]">
            {cohort.access === 'APPLICATION'
              ? `No payment yet. An agent reads every application, and if you’re approved we hold your seat for ${cohort.holdHours} hours.`
              : `Reserving holds your seat for ${cohort.holdHours} hours while you pay.`}
          </p>
          <ul className="hb-soft hb-stack gap-1 text-[17px]">
            {cohort.applicationDeadline && <li>Apply by {formatDateTime(cohort.applicationDeadline)}</li>}
            <li>Pay all at once, or in instalments with no interest. Everything is due by {formatDateTime(cohort.paymentDeadline)}.</li>
            <li>You pay the operator through Paystack. Hajjly never holds your money.</li>
          </ul>
        </aside>
      </div>
    </PublicPage>
  );
}
