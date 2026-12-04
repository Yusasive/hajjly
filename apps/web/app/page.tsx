import type { CohortSummary, Page } from '@hajjly/shared';
import Link from 'next/link';
import { CohortCard } from '@/components/cohort-card';
import { serverGet } from '@/lib/server-api';

export const revalidate = 60;

/** Server-rendered landing page with the next few cohorts. */
export default async function HomePage() {
  const featured = await serverGet<Page<CohortSummary>>('/cohorts?limit=3&hasSeats=true');
  return (
    <section className="mx-auto max-w-5xl px-5 py-16 sm:py-24">
      <p className="text-sm font-medium uppercase tracking-widest text-gold">Umrah, in good company</p>
      <h1 className="mt-4 max-w-2xl text-4xl font-semibold leading-tight text-ink sm:text-5xl">
        Travel for Umrah with a cohort of people like you.
      </h1>
      <p className="mt-6 max-w-xl text-lg text-ink/70">
        Pick a group of peers, see the full price and refund terms before you pay, and follow your application until the day you fly.
      </p>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/cohorts" className="inline-flex min-h-12 items-center rounded-xl bg-pine px-6 font-medium text-sand-50 shadow-sm hover:bg-pine-700">
          Browse cohorts
        </Link>
        <Link href="/auth" className="inline-flex min-h-12 items-center rounded-xl border border-ink/15 bg-white px-6 font-medium text-ink shadow-sm hover:bg-sand-100">
          Sign in
        </Link>
      </div>
      {featured && featured.items.length > 0 && (
        <div className="mt-16">
          <h2 className="text-2xl font-semibold">Departing soon</h2>
          <div className="mt-6 grid gap-5 sm:grid-cols-3">
            {featured.items.map((c) => <CohortCard key={c.id} cohort={c} />)}
          </div>
        </div>
      )}
      <ul className="mt-16 grid gap-6 sm:grid-cols-3">
        {[
          ['Curated cohorts', 'Travel with professionals, students or doctors, or join an open group.'],
          ['Every price up front', 'Package price, service fee and refund terms shown before any payment.'],
          ['Licensed operators', 'Your payment goes to the operator running your trip, never to a personal account.'],
        ].map(([title, body]) => (
          <li key={title} className="rounded-2xl border border-ink/10 bg-white p-6">
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="mt-2 text-ink/70">{body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
