import { COMMUNITY_TAGS, parseNairaToMinor, type CohortSummary, type Page } from '@hajjly/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CohortCard } from '@/components/cohort-card';
import { COMMUNITY_LABELS } from '@/lib/format';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Find a cohort' };

type Search = { month?: string; community?: string; maxPrice?: string; hasSeats?: string; cursor?: string };

function nextMonths(count: number): { value: string; label: string }[] {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    return { value: d.toISOString().slice(0, 7), label: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d) };
  });
}

/** T-03: list with filters for month, community, price and seats. Works without JavaScript (GET form). */
export default async function CohortsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const query = new URLSearchParams();
  if (sp.month) query.set('month', sp.month);
  if (sp.community) query.set('community', sp.community);
  const maxMinor = sp.maxPrice ? parseNairaToMinor(sp.maxPrice) : null;
  if (maxMinor) query.set('maxPrice', maxMinor);
  if (sp.hasSeats === 'true') query.set('hasSeats', 'true');
  if (sp.cursor) query.set('cursor', sp.cursor);

  const page = await serverGet<Page<CohortSummary>>(`/cohorts?${query.toString()}`, 30);
  const nextQuery = new URLSearchParams({ ...sp, cursor: page?.nextCursor ?? '' } as Record<string, string>);

  return (
    <div className="mx-auto max-w-5xl px-5 py-10">
      <h1 className="text-3xl font-semibold sm:text-4xl">Find your cohort</h1>
      <p className="mt-2 text-ink/70">Every price below is the full amount: package plus Hajjly service fee.</p>

      <form method="get" className="mt-8 grid gap-3 rounded-2xl bg-sand-100 p-4 sm:grid-cols-5 sm:items-end">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Month
          <select name="month" defaultValue={sp.month ?? ''} className="min-h-11 rounded-lg border border-ink/20 bg-white px-3">
            <option value="">Any month</option>
            {nextMonths(12).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Community
          <select name="community" defaultValue={sp.community ?? ''} className="min-h-11 rounded-lg border border-ink/20 bg-white px-3">
            <option value="">Any community</option>
            {COMMUNITY_TAGS.map((t) => <option key={t} value={t}>{COMMUNITY_LABELS[t]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Max price (₦)
          <input name="maxPrice" inputMode="numeric" placeholder="e.g. 5,000,000" defaultValue={sp.maxPrice ?? ''} className="min-h-11 rounded-lg border border-ink/20 bg-white px-3" />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="hasSeats" value="true" defaultChecked={sp.hasSeats === 'true'} className="size-5 accent-pine" />
          Seats available
        </label>
        <button className="min-h-11 rounded-lg bg-pine px-4 font-medium text-sand-50 hover:bg-pine-700">Show cohorts</button>
      </form>

      {page === null ? (
        <p role="alert" className="mt-10 rounded-xl bg-clay/10 p-4 text-clay">We could not load cohorts right now. Please try again shortly.</p>
      ) : page.items.length === 0 ? (
        <p className="mt-10 rounded-xl bg-white p-6 text-ink/70">No cohorts match these filters yet. Try another month or community.</p>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {page.items.map((c) => <CohortCard key={c.id} cohort={c} />)}
        </div>
      )}

      {page?.nextCursor && (
        <div className="mt-8 text-center">
          <Link href={`/cohorts?${nextQuery.toString()}`} className="font-medium text-pine underline underline-offset-4">More cohorts</Link>
        </div>
      )}
    </div>
  );
}
