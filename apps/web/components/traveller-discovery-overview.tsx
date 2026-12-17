'use client';

import type { CohortSummary, Page } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { communityLabel, formatDate, money, nights } from '@/lib/format';

const DOC_PREP_ITEMS = [
  {
    title: 'International passport',
    detail: 'Valid for at least 6 months past your planned return date.',
  },
  {
    title: 'Passport photograph',
    detail: 'Clear, recent colour photo on a plain white background.',
  },
  {
    title: 'Vaccination certificates',
    detail: 'Yellow Fever and Meningitis (ACWY) cards required for Saudi entry.',
  },
  {
    title: 'Next-of-kin details',
    detail: 'Emergency contact name, relationship, and reachable phone number.',
  },
] as const;

export function TravellerDiscoveryOverview({ user }: { user: { onboardedAt?: string | null } }) {
  const [selectedCommunity, setSelectedCommunity] = useState<string>('ALL');

  const cohortsQuery = useQuery({
    queryKey: ['cohorts', 'discovery'],
    queryFn: () => api<Page<CohortSummary>>('/cohorts?hasSeats=true'),
  });

  const allCohorts = useMemo(() => cohortsQuery.data?.items ?? [], [cohortsQuery.data]);
  const communities = useMemo(() => {
    const tags = Array.from(new Set(allCohorts.map((c) => c.communityTag).filter((t): t is NonNullable<typeof t> => !!t)));
    return ['ALL', ...tags];
  }, [allCohorts]);

  const filteredCohorts = useMemo(() => {
    const list = selectedCommunity === 'ALL' ? allCohorts : allCohorts.filter((c) => c.communityTag === selectedCommunity);
    return list.slice(0, 6);
  }, [allCohorts, selectedCommunity]);

  const profileComplete = !!user.onboardedAt;

  const readinessSteps = [
    {
      num: '1',
      title: 'Complete profile',
      desc: profileComplete ? 'Details and privacy consent saved.' : 'Add your phone, passport name and consent.',
      done: profileComplete,
      active: !profileComplete,
      href: profileComplete ? '/account' : '/onboarding',
      cta: profileComplete ? 'View profile' : 'Finish now',
    },
    {
      num: '2',
      title: 'Choose a cohort',
      desc: 'Compare departure dates, hotels, inclusions and refund rules.',
      done: false,
      active: profileComplete,
      href: '/cohorts',
      cta: 'Explore all',
    },
    {
      num: '3',
      title: 'Reserve & pay',
      desc: '24-hour seat hold. Paystack settles directly to the operator.',
      done: false,
      active: false,
      href: null,
      cta: null,
    },
    {
      num: '4',
      title: 'Documents & visa',
      desc: 'Encrypted uploads with live 6-stage tracking to departure.',
      done: false,
      active: false,
      href: null,
      cta: null,
    },
  ];

  return (
    <div className="mt-5 flex flex-col gap-6">
      {/* Action bar / quick status strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e4ebe6] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(17,36,28,0.03)]">
        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              profileComplete
                ? 'bg-[#eaf6f0] text-[#0d6b47]'
                : 'bg-[#fff6e5] text-[#8a5200]'
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${profileComplete ? 'bg-[#0d6b47]' : 'bg-[#c97a00]'}`}
              aria-hidden="true"
            />
            {profileComplete ? 'Profile ready' : 'Profile incomplete'}
          </span>
          <span className="text-[#52645d]">
            {allCohorts.length > 0
              ? `${allCohorts.length} curated ${allCohorts.length === 1 ? 'cohort' : 'cohorts'} open for booking right now`
              : 'Browse curated Umrah cohorts with transparent pricing'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!profileComplete && (
            <Link
              href="/onboarding"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#d6e2db] bg-white px-4 text-xs font-semibold text-[#11241c] transition-colors hover:bg-[#f4f8f5]"
            >
              Finish profile
            </Link>
          )}
          <Link
            href="/cohorts"
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0d6b47] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#095638]"
          >
            Browse all cohorts
          </Link>
        </div>
      </div>

      {/* 4-Step Journey Readiness Strip */}
      <section aria-label="Journey readiness">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#52645d]">Your journey checklist</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {readinessSteps.map((step) => (
            <div
              key={step.num}
              className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                step.active
                  ? 'border-[#0d6b47]/40 bg-[#f6fbf8]'
                  : 'border-[#e4ebe6] bg-white'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex size-6 items-center justify-center rounded-full text-xs font-bold ${
                      step.done
                        ? 'bg-[#0d6b47] text-white'
                        : step.active
                          ? 'bg-[#eaf6f0] text-[#0d6b47] ring-1 ring-[#0d6b47]/30'
                          : 'bg-[#eff3f0] text-[#52645d]'
                    }`}
                  >
                    {step.done ? '✓' : step.num}
                  </span>
                  {step.done && (
                    <span className="text-[11px] font-semibold text-[#0d6b47]">Done</span>
                  )}
                  {step.active && !step.done && (
                    <span className="text-[11px] font-semibold text-[#0d6b47]">Next step</span>
                  )}
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[#11241c]">{step.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#52645d]">{step.desc}</p>
              </div>
              {step.href && step.cta && (
                <Link
                  href={step.href}
                  className="mt-3 inline-flex items-center text-xs font-semibold text-[#0d6b47] hover:underline"
                >
                  {step.cta} →
                </Link>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Live Upcoming Cohorts Discovery Grid */}
      <section aria-label="Upcoming cohorts">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#11241c]">Upcoming Umrah cohorts</h2>
            <p className="text-xs text-[#52645d]">Every price shown is the full total: operator package plus Hajjly service fee.</p>
          </div>
          {communities.length > 2 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by community">
              {communities.map((tag) => {
                const isSelected = selectedCommunity === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedCommunity(tag)}
                    aria-pressed={isSelected}
                    className={`min-h-8 rounded-full px-3 text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'bg-[#0d6b47] text-white'
                        : 'border border-[#dce5df] bg-white text-[#2f443a] hover:bg-[#f4f8f5]'
                    }`}
                  >
                    {tag === 'ALL' ? 'All communities' : communityLabel(tag as CohortSummary['communityTag'])}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {cohortsQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-52 animate-pulse rounded-2xl border border-[#e4ebe6] bg-white p-5" />
            ))}
          </div>
        ) : filteredCohorts.length === 0 ? (
          <div className="rounded-2xl border border-[#e4ebe6] bg-white p-6 text-center">
            <p className="text-sm font-medium text-[#11241c]">No open cohorts match that filter yet.</p>
            <p className="mt-1 text-xs text-[#52645d]">Explore all departures or message support to be notified when the next cohort opens.</p>
            <div className="mt-4 flex justify-center gap-2">
              {selectedCommunity !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedCommunity('ALL')}
                  className="inline-flex min-h-10 items-center rounded-xl border border-[#dce5df] bg-white px-4 text-xs font-semibold text-[#11241c] hover:bg-[#f4f8f5]"
                >
                  Show all
                </button>
              )}
              <Link
                href="/cohorts"
                className="inline-flex min-h-10 items-center rounded-xl bg-[#0d6b47] px-4 text-xs font-semibold text-white hover:bg-[#095638]"
              >
                Explore cohorts
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredCohorts.map((c) => {
              const full = c.seatsLeft === 0;
              return (
                <article
                  key={c.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#e4ebe6] bg-white p-5 shadow-[0_1px_2px_rgba(17,36,28,0.03)] transition-all hover:border-[#0d6b47]/40 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-[#f2f5f2] px-2.5 py-1 text-[11px] font-semibold text-[#2f443a]">
                        {communityLabel(c.communityTag)}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          full ? 'text-[#a32620]' : 'text-[#0d6b47]'
                        }`}
                      >
                        {full ? 'Full' : `${c.seatsLeft} of ${c.capacity} seats left`}
                      </span>
                    </div>

                    <h3 className="mt-3 font-serif text-lg font-semibold leading-snug text-[#11241c]">
                      {c.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-[#52645d]">
                      {formatDate(c.departureDate)} – {formatDate(c.returnDate)} · {nights(c.departureDate, c.returnDate)} nights
                    </p>
                    <p className="mt-1 text-xs text-[#52645d]">
                      Operated by <span className="font-medium text-[#2f443a]">{c.operatorName}</span>
                    </p>
                  </div>

                  <div className="mt-5 flex items-end justify-between gap-3 border-t border-[#eef2ef] pt-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#52645d]">Total price</p>
                      <p className="text-lg font-bold text-[#11241c]">{money(c.price.total)}</p>
                    </div>
                    <Link
                      href={`/cohorts/${c.slug}`}
                      className="inline-flex min-h-9 items-center justify-center rounded-xl bg-[#0d6b47] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#095638]"
                    >
                      {c.access === 'APPLICATION' ? 'Apply' : 'View & reserve'} →
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Two-Column Practical Strip: Document Prep + Trust & Support */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-[#e4ebe6] bg-white p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-[#11241c]">Documents to have ready</h2>
          <p className="mt-0.5 text-xs text-[#52645d]">
            You only upload these after your seat is confirmed. Files are stored encrypted and deleted 90 days after your return.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {DOC_PREP_ITEMS.map((item) => (
              <div key={item.title} className="rounded-xl border border-[#edf2ee] bg-[#fafbf9] p-3.5">
                <p className="text-xs font-semibold text-[#11241c]">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#52645d]">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[#e4ebe6] bg-white p-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0d6b47]">Licensed &amp; transparent</p>
            <h2 className="mt-1 text-base font-semibold text-[#11241c]">Need help choosing a cohort?</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52645d]">
              Every operator on Hajjly is NAHCON-licensed, and package payments settle directly to the operator through Paystack.
            </p>
          </div>
          <div className="mt-5 flex flex-col gap-2">
            <Link
              href="/support"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0d6b47] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#095638]"
            >
              Message Hajjly Support
            </Link>
            <Link
              href="/faq"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#dce5df] bg-white px-4 text-xs font-semibold text-[#11241c] transition-colors hover:bg-[#f4f8f5]"
            >
              Read frequently asked questions
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
