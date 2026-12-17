'use client';

import type { CohortSummary, Page } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { communityLabel, formatDate, money, nights } from '@/lib/format';

interface OverviewUser {
  email?: string | null;
  emailVerified?: boolean;
  firstName?: string | null;
  lastName?: string | null;
  profession?: string | null;
  city?: string | null;
  communityTags?: string[];
  onboardedAt?: string | null;
}

type SortMode = 'soonest' | 'price' | 'seats';

function daysUntil(iso: string): number {
  return Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));
}

function monthShort(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(iso));
}

export function TravellerDiscoveryOverview({ user }: { user: OverviewUser }) {
  const [selectedCommunity, setSelectedCommunity] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortMode>('soonest');
  const [chartMetric, setChartMetric] = useState<'seats' | 'price'>('seats');

  const cohortsQuery = useQuery({
    queryKey: ['cohorts', 'discovery'],
    queryFn: () => api<Page<CohortSummary>>('/cohorts'),
  });

  const allCohorts = useMemo(() => cohortsQuery.data?.items ?? [], [cohortsQuery.data]);
  const openCohorts = useMemo(() => allCohorts.filter((c) => c.seatsLeft > 0), [allCohorts]);

  // --- Traveller Readiness Analytics ---
  const readinessItems = useMemo(
    () => [
      { label: 'Email verified', done: !!user.emailVerified || !!user.email, href: '/account' },
      { label: 'Full name & city', done: !!(user.firstName && user.lastName && user.city), href: '/account' },
      { label: 'Profession & communities', done: !!(user.profession && (user.communityTags?.length ?? 0) > 0), href: '/account' },
      { label: 'Privacy notice accepted', done: !!user.onboardedAt, href: '/onboarding' },
      { label: 'Cohort seat reserved', done: false, href: '/cohorts' },
    ],
    [user],
  );
  const doneCount = readinessItems.filter((i) => i.done).length;
  const readinessPct = Math.round((doneCount / readinessItems.length) * 100);
  const readinessDeg = Math.round((readinessPct / 100) * 360);

  // --- Cohort Market Analytics ---
  const analytics = useMemo(() => {
    const totalSeats = allCohorts.reduce((acc, c) => acc + c.capacity, 0);
    const totalLeft = allCohorts.reduce((acc, c) => acc + c.seatsLeft, 0);
    const totalBooked = Math.max(0, totalSeats - totalLeft);
    const fillRatePct = totalSeats > 0 ? Math.round((totalBooked / totalSeats) * 100) : 0;

    const prices = openCohorts.map((c) => BigInt(c.price.total.amountMinor));
    const minPrice = prices.length ? prices.reduce((a, b) => (a < b ? a : b)) : null;
    const maxPrice = prices.length ? prices.reduce((a, b) => (a > b ? a : b)) : null;
    const avgPrice = prices.length ? prices.reduce((a, b) => a + b, 0n) / BigInt(prices.length) : null;
    const currency = openCohorts[0]?.price.total.currency ?? 'NGN';

    const soonest = [...openCohorts].sort((a, b) => Date.parse(a.departureDate) - Date.parse(b.departureDate))[0] ?? null;

    // Monthly departure counts
    const monthMap = new Map<string, { label: string; count: number; seatsLeft: number }>();
    for (const c of [...allCohorts].sort((a, b) => Date.parse(a.departureDate) - Date.parse(b.departureDate))) {
      const key = c.departureDate.slice(0, 7);
      const existing = monthMap.get(key);
      if (existing) {
        existing.count += 1;
        existing.seatsLeft += c.seatsLeft;
      } else {
        monthMap.set(key, { label: monthShort(c.departureDate), count: 1, seatsLeft: c.seatsLeft });
      }
    }
    const byMonth = Array.from(monthMap.values()).slice(0, 6);
    const maxMonthCount = Math.max(1, ...byMonth.map((m) => m.count));

    return {
      totalSeats,
      totalLeft,
      totalBooked,
      fillRatePct,
      minPrice,
      maxPrice,
      avgPrice,
      currency,
      soonest,
      byMonth,
      maxMonthCount,
    };
  }, [allCohorts, openCohorts]);

  const communities = useMemo(() => {
    const tags = Array.from(new Set(allCohorts.map((c) => c.communityTag).filter((t): t is NonNullable<typeof t> => !!t)));
    return ['ALL', ...tags];
  }, [allCohorts]);

  const filteredCohorts = useMemo(() => {
    const base = selectedCommunity === 'ALL' ? allCohorts : allCohorts.filter((c) => c.communityTag === selectedCommunity);
    return [...base].sort((a, b) => {
      if (sortBy === 'price') return Number(BigInt(a.price.total.amountMinor) - BigInt(b.price.total.amountMinor));
      if (sortBy === 'seats') return b.seatsLeft - a.seatsLeft;
      return Date.parse(a.departureDate) - Date.parse(b.departureDate);
    });
  }, [allCohorts, selectedCommunity, sortBy]);

  const chartCohorts = useMemo(() => {
    const list = [...allCohorts].sort((a, b) =>
      chartMetric === 'price'
        ? Number(BigInt(a.price.total.amountMinor) - BigInt(b.price.total.amountMinor))
        : b.seatsLeft - a.seatsLeft,
    );
    return list.slice(0, 5);
  }, [allCohorts, chartMetric]);

  const maxChartPrice = useMemo(() => {
    if (!chartCohorts.length) return 1n;
    return chartCohorts.reduce((max, c) => {
      const p = BigInt(c.price.total.amountMinor);
      return p > max ? p : max;
    }, 1n);
  }, [chartCohorts]);

  const nextStep = readinessItems.find((i) => !i.done);

  return (
    <div className="mt-5 flex flex-col gap-5">
      {/* Row 1: 4 Live KPI Analytics Cards */}
      <section aria-label="Pilgrimage analytics overview" className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Readiness Score */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e4ebe6] bg-white p-4 shadow-[0_1px_2px_rgba(17,36,28,0.03)]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Readiness score</p>
            <p className="mt-1 text-2xl font-bold text-[#11241c]">{readinessPct}%</p>
            <p className="mt-1 text-xs text-[#52645d]">
              {doneCount} of {readinessItems.length} milestones complete
            </p>
          </div>
          <div
            className="relative flex size-14 shrink-0 items-center justify-center rounded-full"
            style={{ background: `conic-gradient(#0d6b47 0 ${readinessDeg}deg, #e7eee9 ${readinessDeg}deg 360deg)` }}
            aria-hidden="true"
          >
            <div className="flex size-10 items-center justify-center rounded-full bg-white text-xs font-bold text-[#0d6b47]">
              {doneCount}/{readinessItems.length}
            </div>
          </div>
        </div>

        {/* KPI 2: Open Cohorts & Fill Rate */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#e4ebe6] bg-white p-4 shadow-[0_1px_2px_rgba(17,36,28,0.03)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Open seats</p>
              <p className="mt-1 text-2xl font-bold text-[#11241c]">{analytics.totalLeft}</p>
            </div>
            <span className="rounded-full bg-[#eaf6f0] px-2.5 py-0.5 text-[11px] font-semibold text-[#0d6b47]">
              {openCohorts.length} {openCohorts.length === 1 ? 'cohort' : 'cohorts'}
            </span>
          </div>
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-[#52645d]">
              <span>Overall demand</span>
              <span className="font-semibold text-[#11241c]">{analytics.fillRatePct}% filled</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e9efe9]">
              <div
                className="h-full rounded-full bg-[#0d6b47] transition-all"
                style={{ width: `${Math.max(4, analytics.fillRatePct)}%` }}
              />
            </div>
          </div>
        </div>

        {/* KPI 3: Price Range */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#e4ebe6] bg-white p-4 shadow-[0_1px_2px_rgba(17,36,28,0.03)]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Lowest upfront total</p>
            <p className="mt-1 text-2xl font-bold text-[#11241c]">
              {analytics.minPrice ? money({ amountMinor: analytics.minPrice.toString(), currency: analytics.currency }) : '—'}
            </p>
          </div>
          <p className="mt-2 text-xs text-[#52645d]">
            {analytics.avgPrice ? `Avg ${money({ amountMinor: analytics.avgPrice.toString(), currency: analytics.currency })} across open cohorts` : 'Includes package + Hajjly fee'}
          </p>
        </div>

        {/* KPI 4: Next Departure Countdown */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#e4ebe6] bg-white p-4 shadow-[0_1px_2px_rgba(17,36,28,0.03)]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Next departure</p>
            <p className="mt-1 text-2xl font-bold text-[#11241c]">
              {analytics.soonest ? `${daysUntil(analytics.soonest.departureDate)} days` : '—'}
            </p>
          </div>
          <p className="mt-2 truncate text-xs text-[#52645d]">
            {analytics.soonest
              ? `${formatDate(analytics.soonest.departureDate)} · ${analytics.soonest.title}`
              : 'New dates announced soon'}
          </p>
        </div>
      </section>

      {/* Row 2: Visual Analytics Charts */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left Chart (7 cols): Cohort Capacity & Price Comparison */}
        <section className="rounded-2xl border border-[#e4ebe6] bg-white p-5 shadow-[0_1px_2px_rgba(17,36,28,0.03)] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#11241c]">Cohort comparison</h2>
              <p className="text-xs text-[#52645d]">
                {chartMetric === 'seats'
                  ? 'Seat occupancy and remaining capacity across upcoming cohorts'
                  : 'Upfront total price comparison (package + service fee)'}
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[#e4ebe6] bg-[#f7faf8] p-0.5" role="group" aria-label="Chart metric">
              <button
                type="button"
                onClick={() => setChartMetric('seats')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  chartMetric === 'seats' ? 'bg-white text-[#0d6b47] shadow-xs' : 'text-[#52645d] hover:text-[#11241c]'
                }`}
              >
                Seats
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('price')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  chartMetric === 'price' ? 'bg-white text-[#0d6b47] shadow-xs' : 'text-[#52645d] hover:text-[#11241c]'
                }`}
              >
                Price
              </button>
            </div>
          </div>

          {cohortsQuery.isLoading ? (
            <div className="mt-5 space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-9 animate-pulse rounded-lg bg-[#f2f6f3]" />
              ))}
            </div>
          ) : chartCohorts.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-[#dce5df] p-6 text-center text-xs text-[#52645d]">
              No published cohorts to compare yet.
            </div>
          ) : (
            <div className="mt-5 space-y-3.5">
              {chartCohorts.map((c) => {
                const booked = Math.max(0, c.capacity - c.seatsLeft);
                const fillPct = c.capacity > 0 ? Math.round((booked / c.capacity) * 100) : 0;
                const pricePct = Number((BigInt(c.price.total.amountMinor) * 100n) / maxChartPrice);
                const barWidth = chartMetric === 'seats' ? Math.max(6, fillPct) : Math.max(12, pricePct);
                return (
                  <Link
                    key={c.id}
                    href={`/cohorts/${c.slug}`}
                    className="group block rounded-xl p-2 -mx-2 transition-colors hover:bg-[#f7faf8]"
                  >
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="truncate font-semibold text-[#11241c] group-hover:text-[#0d6b47]">
                        {c.title}
                        <span className="ml-2 font-normal text-[#52645d]">{formatDate(c.departureDate)}</span>
                      </span>
                      <span className="shrink-0 font-semibold text-[#11241c]">
                        {chartMetric === 'seats' ? `${c.seatsLeft} / ${c.capacity} left` : money(c.price.total)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-[#edf2ee]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          chartMetric === 'seats' && c.seatsLeft <= 3 ? 'bg-[#c97a00]' : 'bg-[#0d6b47]'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}

          {/* Monthly departure distribution bar strip */}
          {analytics.byMonth.length > 0 && (
            <div className="mt-6 border-t border-[#eef2ef] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#52645d]">Departures by month</span>
                <span className="text-[11px] text-[#52645d]">{allCohorts.length} scheduled</span>
              </div>
              <div className="mt-3 grid grid-cols-6 items-end gap-2">
                {analytics.byMonth.map((m) => {
                  const hPct = Math.max(18, Math.round((m.count / analytics.maxMonthCount) * 100));
                  return (
                    <div key={m.label} className="flex flex-col items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#11241c]">{m.count}</span>
                      <div className="flex h-14 w-full items-end rounded-lg bg-[#f3f6f4] p-1">
                        <div className="w-full rounded-md bg-[#0d6b47]/85" style={{ height: `${hPct}%` }} />
                      </div>
                      <span className="text-[10px] font-medium text-[#52645d]">{m.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Right Card (5 cols): Readiness Breakdown & Next Action */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#e4ebe6] bg-white p-5 shadow-[0_1px_2px_rgba(17,36,28,0.03)] lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#11241c]">Pilgrimage readiness</h2>
                <p className="text-xs text-[#52645d]">Complete these steps to book in under 2 minutes</p>
              </div>
              <span className="rounded-full bg-[#eaf6f0] px-2.5 py-1 text-xs font-bold text-[#0d6b47]">{readinessPct}%</span>
            </div>

            <ul className="mt-4 divide-y divide-[#eff3f0]">
              {readinessItems.map((item) => (
                <li key={item.label} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex items-center gap-2.5 text-xs font-medium text-[#11241c]">
                    <span
                      className={`inline-flex size-5 items-center justify-center rounded-full text-[11px] font-bold ${
                        item.done ? 'bg-[#0d6b47] text-white' : 'border border-[#cdd9d1] bg-[#f7faf8] text-[#52645d]'
                      }`}
                    >
                      {item.done ? '✓' : '·'}
                    </span>
                    <span className={item.done ? 'text-[#52645d] line-through' : 'text-[#11241c]'}>{item.label}</span>
                  </span>
                  {item.done ? (
                    <span className="text-[11px] font-semibold text-[#0d6b47]">Done</span>
                  ) : (
                    <Link href={item.href} className="text-xs font-semibold text-[#0d6b47] hover:underline">
                      Start →
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-5 flex flex-col gap-2 border-t border-[#eef2ef] pt-4">
            {nextStep && (
              <Link
                href={nextStep.href}
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0d6b47] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#095638]"
              >
                Next: {nextStep.label} →
              </Link>
            )}
            <Link
              href="/support"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#dce5df] bg-white px-4 text-xs font-semibold text-[#11241c] transition-colors hover:bg-[#f4f8f5]"
            >
              Ask Hajjly Support
            </Link>
          </div>
        </section>
      </div>

      {/* Row 3: Filterable & Sortable Cohort Explorer Table */}
      <section aria-label="Explore cohorts" className="rounded-2xl border border-[#e4ebe6] bg-white p-5 shadow-[0_1px_2px_rgba(17,36,28,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#11241c]">Upcoming curated cohorts</h2>
            <p className="text-xs text-[#52645d]">Licensed NAHCON operators · Direct Paystack split settlement</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {communities.length > 2 && (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by community">
                {communities.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedCommunity(tag)}
                    aria-pressed={selectedCommunity === tag}
                    className={`min-h-8 rounded-full px-3 text-xs font-semibold transition-colors ${
                      selectedCommunity === tag
                        ? 'bg-[#0d6b47] text-white'
                        : 'border border-[#dce5df] bg-white text-[#2f443a] hover:bg-[#f4f8f5]'
                    }`}
                  >
                    {tag === 'ALL' ? 'All' : communityLabel(tag as CohortSummary['communityTag'])}
                  </button>
                ))}
              </div>
            )}

            <label className="inline-flex items-center gap-1.5 text-xs text-[#52645d]">
              <span className="sr-only">Sort cohorts</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                className="min-h-8 rounded-lg border border-[#dce5df] bg-white px-2.5 text-xs font-semibold text-[#11241c]"
              >
                <option value="soonest">Soonest departure</option>
                <option value="price">Lowest price</option>
                <option value="seats">Most seats left</option>
              </select>
            </label>
          </div>
        </div>

        {filteredCohorts.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#dce5df] p-6 text-center text-xs text-[#52645d]">
            No cohorts match this filter.{' '}
            <button type="button" onClick={() => setSelectedCommunity('ALL')} className="font-semibold text-[#0d6b47] underline">
              Reset filter
            </button>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto" tabIndex={0}>
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e9efe9] text-[11px] font-bold uppercase tracking-wider text-[#52645d]">
                  <th className="py-2.5 pr-4">Cohort</th>
                  <th className="py-2.5 pr-4">Dates</th>
                  <th className="py-2.5 pr-4">Seats</th>
                  <th className="py-2.5 pr-4">Total price</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f4f1]">
                {filteredCohorts.map((c) => {
                  const full = c.seatsLeft === 0;
                  return (
                    <tr key={c.id} className="transition-colors hover:bg-[#f8fbf9]">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[#11241c]">{c.title}</div>
                        <div className="mt-0.5 text-[11px] text-[#52645d]">
                          {communityLabel(c.communityTag)} · {c.operatorName}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-[#2f443a]">
                        <div>{formatDate(c.departureDate)}</div>
                        <div className="text-[11px] text-[#52645d]">{nights(c.departureDate, c.returnDate)} nights</div>
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            full
                              ? 'bg-[#fff2f2] text-[#a32620]'
                              : c.seatsLeft <= 4
                                ? 'bg-[#fff6e5] text-[#8a5200]'
                                : 'bg-[#eaf6f0] text-[#0d6b47]'
                          }`}
                        >
                          {full ? 'Full' : `${c.seatsLeft} / ${c.capacity} left`}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-bold text-[#11241c]">{money(c.price.total)}</td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/cohorts/${c.slug}`}
                          className="inline-flex min-h-8 items-center rounded-lg bg-[#0d6b47] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#095638]"
                        >
                          {c.access === 'APPLICATION' ? 'Apply' : 'Reserve'} →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
