'use client';

import type { CohortSummary } from '@hajjly/shared';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { FinalCta, MarketingFooter, TrustStrip } from './footer';
import { LandingIcon } from './icons';

interface DisplayCohort {
  id: string;
  href: string;
  monthKey: string;
  monthLabel: string;
  communityKey: string;
  tag: string;
  title: string;
  description: string;
  image: string;
  alt: string;
  dates: string;
  nights: number;
  operatorOrCity: string;
  capacity: number;
  seatsLeft: number;
  totalNaira: number;
  isLive: boolean;
}

const PREVIEW_COHORTS: DisplayCohort[] = [
  {
    id: 'tech',
    href: '/cohorts',
    monthKey: '2027-02',
    monthLabel: 'February 2027',
    communityKey: 'TECH',
    tag: 'Tech & creatives',
    title: 'The Tech & Creatives cohort',
    description: 'For developers, designers, founders and creative minds.',
    image: '/images/community.webp',
    alt: 'Pilgrims together in Madinah',
    dates: '12–23 Feb 2027',
    nights: 11,
    operatorOrCity: 'Lagos',
    capacity: 24,
    seatsLeft: 8,
    totalNaira: 3_850_000,
    isLive: false,
  },
  {
    id: 'open',
    href: '/cohorts',
    monthKey: '2027-03',
    monthLabel: 'March 2027',
    communityKey: 'OPEN',
    tag: 'Open to everyone',
    title: 'The Open cohort',
    description: 'A welcoming group for pilgrims from all walks of life.',
    image: '/images/makkah.webp',
    alt: 'View of the Kaaba and Masjid al-Haram',
    dates: '18–29 Mar 2027',
    nights: 11,
    operatorOrCity: 'Abuja',
    capacity: 30,
    seatsLeft: 12,
    totalNaira: 3_450_000,
    isLive: false,
  },
  {
    id: 'health',
    href: '/cohorts',
    monthKey: '2027-04',
    monthLabel: 'April 2027',
    communityKey: 'DOCTORS',
    tag: 'Healthcare professionals',
    title: 'The Healthcare cohort',
    description: 'A shared spiritual journey for healthcare professionals.',
    image: '/images/madinah.webp',
    alt: "View of the Prophet's Mosque in Madinah",
    dates: '9–19 Apr 2027',
    nights: 10,
    operatorOrCity: 'Lagos',
    capacity: 20,
    seatsLeft: 6,
    totalNaira: 4_200_000,
    isLive: false,
  },
];

const COMMUNITY_LABELS: Record<string, string> = {
  TECH: 'Tech & creatives',
  DOCTORS: 'Healthcare professionals',
  STUDENTS: 'Students & graduates',
  OPEN: 'Open to everyone',
};

function imageForCohort(tag: string | null, index: number): { image: string; alt: string } {
  if (tag === 'TECH') return { image: '/images/community.webp', alt: 'Pilgrims together in Madinah' };
  if (tag === 'DOCTORS') return { image: '/images/madinah.webp', alt: "View of the Prophet's Mosque in Madinah" };
  if (!tag) return { image: '/images/makkah.webp', alt: 'View of the Kaaba and Masjid al-Haram' };
  const pool = [
    { image: '/images/makkah.webp', alt: 'View of the Kaaba and Masjid al-Haram' },
    { image: '/images/community.webp', alt: 'Pilgrims together in Madinah' },
    { image: '/images/madinah.webp', alt: "View of the Prophet's Mosque in Madinah" },
  ];
  return pool[index % pool.length]!;
}

function mapLiveCohort(c: CohortSummary, index: number): DisplayCohort {
  const dep = new Date(c.departureDate);
  const ret = new Date(c.returnDate);
  const nights = Math.max(1, Math.round((ret.getTime() - dep.getTime()) / 86_400_000));
  const monthKey = c.departureDate.slice(0, 7);
  const monthLabel = dep.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const startDay = dep.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC' });
  const endFmt = ret.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const communityKey = c.communityTag ?? 'OPEN';
  const totalNaira = Math.floor(Number(c.price.total.amountMinor) / 100);
  const img = imageForCohort(c.communityTag, index);

  return {
    id: c.id,
    href: `/cohorts/${c.slug}`,
    monthKey,
    monthLabel,
    communityKey,
    tag: COMMUNITY_LABELS[communityKey] ?? c.communityTag ?? 'Open to everyone',
    title: c.title,
    description: `${c.packageName} · Operated by ${c.operatorName}.`,
    image: img.image,
    alt: img.alt,
    dates: `${startDay}–${endFmt}`,
    nights,
    operatorOrCity: c.operatorName,
    capacity: c.capacity,
    seatsLeft: c.seatsLeft,
    totalNaira,
    isLive: true,
  };
}

function formatNaira(n: number): string {
  return `₦${n.toLocaleString('en-NG')}`;
}

export function HomeLanding({ liveCohorts }: { liveCohorts: CohortSummary[] }) {
  const hasLive = liveCohorts.length > 0;
  const allCohorts = useMemo(
    () => (hasLive ? liveCohorts.map(mapLiveCohort) : PREVIEW_COHORTS),
    [hasLive, liveCohorts],
  );

  const monthOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCohorts) map.set(c.monthKey, c.monthLabel);
    return [...map.entries()];
  }, [allCohorts]);

  const communityOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCohorts) map.set(c.communityKey, c.tag);
    return [...map.entries()];
  }, [allCohorts]);

  const [month, setMonth] = useState('all');
  const [community, setCommunity] = useState('all');
  const [budget, setBudget] = useState('all');

  const matches = useMemo(
    () =>
      allCohorts.filter(
        (c) =>
          (month === 'all' || c.monthKey === month) &&
          (community === 'all' || c.communityKey === community) &&
          (budget === 'all' || c.totalNaira <= Number(budget)),
      ),
    [allCohorts, month, community, budget],
  );

  const resetFilters = () => {
    setMonth('all');
    setCommunity('all');
    setBudget('all');
  };

  return (
    <div className="lp" id="top">
      <section className="lp-hero-section">
        <div className="lp-wrap lp-hero">
          <div className="lp-hero-copy">
            <div className="lp-location-tag">
              <span className="lp-mini-circle" /> UMRAH GROUP TRAVEL FROM NIGERIA
            </div>
            <h1>
              A sacred journey.
              <br />A shared <span>purpose.</span>
            </h1>
            <p>
              Experience Umrah with people who share your values. Find your cohort, know exactly what you&apos;re paying for, and feel supported every step of the way.
            </p>
            <div className="lp-hero-actions">
              <Link className="lp-btn" href="/cohorts">
                Explore Umrah cohorts
              </Link>
              <Link className="lp-btn lp-btn-outline" href="/how-it-works">
                <span className="lp-play-icon" aria-hidden="true">
                  ▷
                </span>{' '}
                How it works
              </Link>
            </div>
            <div className="lp-hero-note">
              <span className="lp-check-circle" aria-hidden="true">
                ✓
              </span>{' '}
              Built for first-time and returning Nigerian pilgrims
            </div>
          </div>

          <div className="lp-hero-visual">
            <img className="lp-hero-img" src="/images/hero-haram.webp" alt="View of Masjid al-Haram in Makkah" />
            <div className="lp-image-caption">
              <span className="lp-pin-icon" aria-hidden="true">
                ◎
              </span>
              <span>
                <strong>Masjid al-Haram</strong>
                <small>Makkah, Saudi Arabia</small>
              </span>
            </div>
          </div>
        </div>

        <div className="lp-wrap lp-finder-wrap" id="find">
          <form
            className="lp-finder"
            onSubmit={(e) => {
              e.preventDefault();
              document.getElementById('cohorts')?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            <div className="lp-field">
              <label htmlFor="lp-month">
                <LandingIcon name="calendar" /> Departure month
              </label>
              <select id="lp-month" value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="all">Any month</option>
                {monthOptions.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lp-field">
              <label htmlFor="lp-community">
                <LandingIcon name="users" /> Community
              </label>
              <select id="lp-community" value={community} onChange={(e) => setCommunity(e.target.value)}>
                <option value="all">All communities</option>
                {communityOptions.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lp-field">
              <label htmlFor="lp-budget">
                <LandingIcon name="tag" /> Budget per person
              </label>
              <select id="lp-budget" value={budget} onChange={(e) => setBudget(e.target.value)}>
                <option value="all">Any budget</option>
                <option value="3500000">Up to ₦3.5M</option>
                <option value="4000000">Up to ₦4.0M</option>
                <option value="4500000">Up to ₦4.5M</option>
                <option value="5000000">Up to ₦5.0M</option>
              </select>
            </div>

            <button className="lp-btn lp-find-button" type="submit">
              <LandingIcon name="search" /> Find my cohort
            </button>
          </form>
        </div>

        <TrustStrip />
      </section>

      <section id="cohorts" className="lp-cohorts lp-section">
        <div className="lp-wrap">
          <div className="lp-section-intro lp-cohort-intro">
            <div>
              <span className="lp-kicker">Find your people</span>
              <h2>Your Umrah, your cohort.</h2>
              <p>Choose a departure that fits your dates, budget and community.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(month !== 'all' || community !== 'all' || budget !== 'all') && (
                <button type="button" className="lp-btn lp-btn-outline lp-reset-button" onClick={resetFilters}>
                  Reset filters
                </button>
              )}
              <Link className="lp-btn lp-btn-outline lp-reset-button" href="/cohorts">
                View all cohorts
              </Link>
            </div>
          </div>

          <div className="lp-listing-info">
            <span className="lp-example-tag">
              <span className="lp-mini-circle" /> {hasLive ? 'Live departures' : 'Pilot preview'}
            </span>
            <p>
              {hasLive
                ? 'Showing published cohorts with full pricing, inclusions and refund terms shown before payment.'
                : 'Illustrative packages, dates, prices and seat counts. Browse the catalogue for live departures.'}
            </p>
            <span>
              {matches.length} {matches.length === 1 ? 'cohort' : 'cohorts'}
            </span>
          </div>

          {matches.length > 0 ? (
            <div className="lp-cards">
              {matches.slice(0, 3).map((c) => {
                const takenPct = Math.min(100, Math.max(0, Math.round(((c.capacity - c.seatsLeft) / Math.max(1, c.capacity)) * 100)));
                return (
                  <article className="lp-card" key={c.id}>
                    <div className="lp-card-image">
                      <img src={c.image} alt={c.alt} loading="lazy" />
                      <span className="lp-group-tag">
                        <LandingIcon name="users" /> {c.tag}
                      </span>
                    </div>
                    <div className="lp-card-body">
                      <h3>{c.title}</h3>
                      <p className="lp-card-description">{c.description}</p>
                      <div className="lp-card-meta">
                        <span className="lp-wide">
                          <LandingIcon name="calendar" /> {c.dates}
                        </span>
                        <span>
                          <LandingIcon name="clock" /> {c.nights} nights
                        </span>
                        <span>
                          <LandingIcon name="pin" /> {c.operatorOrCity}
                        </span>
                      </div>
                      <div className="lp-seats">
                        <span>Seats remaining</span>
                        <strong>
                          {c.seatsLeft} of {c.capacity} left
                        </strong>
                      </div>
                      <div className="lp-seat-bar">
                        <span style={{ width: `${takenPct}%` }} />
                      </div>
                      <div className="lp-card-bottom">
                        <div className="lp-price">
                          <small>Total per person</small>
                          <strong>{formatNaira(c.totalNaira)}</strong>
                        </div>
                        <Link className="lp-btn lp-details-button" href={c.href}>
                          {c.isLive ? 'View details' : 'Browse cohorts'}
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="lp-empty-state">
              <LandingIcon name="search" />
              <h3>No matching cohorts</h3>
              <p>Try a different month, community or budget.</p>
              <button type="button" className="lp-btn lp-btn-outline" onClick={resetFilters}>
                Show all cohorts
              </button>
            </div>
          )}
        </div>
      </section>

      <FinalCta />
      <MarketingFooter />
    </div>
  );
}
