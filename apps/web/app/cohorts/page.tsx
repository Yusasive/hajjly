import { COMMUNITY_TAGS, parseNairaToMinor, type BatchView, type CohortSummary, type Page } from '@hajjly/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/brand/public-page';
import { CohortCard } from '@/components/cohort-card';
import { cohortName, monthName, nextMonths } from '@/lib/format';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Find a cohort', description: 'Umrah cohorts leaving from Nigeria. Every price is the full amount: package plus Hajjly service fee.' };

type Search = { batch?: string; month?: string; community?: string; maxPrice?: string; hasSeats?: string; sort?: string; cursor?: string };

const total = (c: CohortSummary) => Number(c.price.total.amountMinor);
const SORTS: Record<string, (a: CohortSummary, b: CohortSummary) => number> = {
  price: (a, b) => total(a) - total(b),
  seats: (a, b) => b.seatsLeft - a.seatsLeft,
};

function hrefWith(sp: Search, change: Partial<Search>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, cursor: undefined, ...change })) if (v) q.set(k, v);
  return q.size ? `/cohorts?${q}` : '/cohorts';
}

/** T-03: list with filters for month, community, price and seats. Works without JavaScript (links and a GET form). */
export default async function CohortsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const query = new URLSearchParams({ limit: '50' });
  if (sp.batch) query.set('batch', sp.batch);
  if (sp.month) query.set('month', sp.month);
  if (sp.community) query.set('community', sp.community);
  const maxMinor = sp.maxPrice ? parseNairaToMinor(sp.maxPrice) : null;
  if (maxMinor) query.set('maxPrice', maxMinor);
  if (sp.hasSeats === 'true') query.set('hasSeats', 'true');
  if (sp.cursor) query.set('cursor', sp.cursor);

  const [page, batches] = await Promise.all([serverGet<Page<CohortSummary>>(`/cohorts?${query.toString()}`, 30), serverGet<BatchView[]>('/batches')]);
  const items = page?.items ?? [];
  // The API lists soonest first. Other orders are only honest when every match is on this page.
  const sortable = !!page && !page.nextCursor && !sp.cursor;
  const order = sortable && sp.sort ? SORTS[sp.sort] : undefined;
  const list = order ? [...items].sort(order) : items;

  return (
    <PublicPage>
      <section className="hb-harbour">
        <div className="hb-in hb-stack gap-[22px] py-20">
          <h1 className="hb-h1 max-w-[900px]">Find your people, then your dates</h1>
          <p className="hb-lede">Every cohort is one group, on one departure, with a set number of seats.</p>
        </div>
      </section>

      <section className="hb-mist">
        <div className="hb-in hb-stack gap-8 pb-[clamp(64px,7.2vw,104px)] pt-10">
          <nav aria-label="Community" className="flex flex-wrap gap-2.5">
            {[undefined, ...COMMUNITY_TAGS].map((tag) => (
              <Link key={tag ?? 'all'} href={hrefWith(sp, { community: tag })} scroll={false} aria-current={(sp.community || undefined) === tag ? 'true' : undefined} className="hb-chip">
                {tag ? cohortName(tag) : 'All'}
              </Link>
            ))}
          </nav>

          <form method="get" className="flex flex-wrap items-center gap-x-5 gap-y-4 font-medium">
            {sp.community && <input type="hidden" name="community" value={sp.community} />}
            {!!batches?.length && (
              <label className="flex items-center gap-3">
                Batch
                <select name="batch" defaultValue={sp.batch ?? ''} className="hb-input hb-input-sm">
                  <option value="">Any</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}, {monthName(b.month)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center gap-3">
              Month
              <select name="month" defaultValue={sp.month ?? ''} className="hb-input hb-input-sm">
                <option value="">Any</option>
                {nextMonths(12).map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            {sortable && (
              <label className="flex items-center gap-3">
                Sort by
                <select name="sort" defaultValue={sp.sort ?? ''} className="hb-input hb-input-sm">
                  <option value="">Soonest</option>
                  <option value="price">Lowest price</option>
                  <option value="seats">Most seats left</option>
                </select>
              </label>
            )}
            <label className="flex items-center gap-3">
              Up to ₦
              <input name="maxPrice" inputMode="numeric" placeholder="5,000,000" defaultValue={sp.maxPrice ?? ''} className="hb-input hb-input-sm max-w-40" />
            </label>
            <label className="flex min-h-12 items-center gap-3">
              <input type="checkbox" name="hasSeats" value="true" defaultChecked={sp.hasSeats === 'true'} className="size-5 accent-pine" />
              Seats available
            </label>
            <button className="hb-btn">Show cohorts</button>
          </form>

          {page === null ? (
            <p role="alert" className="hb-panel">
              We couldn’t load cohorts right now. Please try again shortly.
            </p>
          ) : list.length === 0 ? (
            <div className="hb-panel hb-stack items-start gap-2">
              <p>No cohorts match yet. Try another month or community.</p>
              <Link href="/cohorts" className="hb-link">
                See every cohort
              </Link>
            </div>
          ) : (
            <>
              <p className="font-medium">
                {list.length} {list.length === 1 ? 'cohort' : 'cohorts'}
                {page.nextCursor || sp.cursor ? ' on this page' : ''}
              </p>
              <div className="hb-cards">
                {list.map((c) => (
                  <CohortCard key={c.id} cohort={c} />
                ))}
              </div>
            </>
          )}

          {page?.nextCursor && (
            <div className="text-center">
              <Link href={hrefWith(sp, { cursor: page.nextCursor })} className="hb-link">
                More cohorts
              </Link>
            </div>
          )}
        </div>
      </section>
    </PublicPage>
  );
}
