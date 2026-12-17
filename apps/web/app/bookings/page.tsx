'use client';

import type { BookingView, Stage, TravellerDocumentsView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, money } from '@/lib/format';
import { useMe } from '@/lib/session';

const STAGE_STEPS: Array<{ key: Stage; label: string }> = [
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'UNDER_REVIEW', label: 'Under review' },
  { key: 'SENT_TO_OPERATOR', label: 'Sent to operator' },
  { key: 'VISA_PROCESSING', label: 'Visa processing' },
  { key: 'VISA_APPROVED', label: 'Visa approved' },
  { key: 'READY_TO_TRAVEL', label: 'Ready to travel' },
];

function stageIndexFor(stage: Stage | null): number {
  if (!stage) return -1;
  if (stage === 'VISA_REFUSED') return 3;
  return STAGE_STEPS.findIndex((s) => s.key === stage);
}

function statusPillFor(b: BookingView): { label: string; tone: '' | 'tp-pill-amber' | 'tp-pill-grey' } {
  if (b.status === 'PAID') {
    if (b.stage === 'READY_TO_TRAVEL' || b.stage === 'VISA_APPROVED') return { label: b.stage === 'READY_TO_TRAVEL' ? 'Ready to travel' : 'Visa approved', tone: '' };
    if (b.stage === 'VISA_REFUSED') return { label: 'Visa refused', tone: 'tp-pill-amber' };
    if (b.stage) return { label: STAGE_STEPS.find((s) => s.key === b.stage)?.label ?? 'In progress', tone: 'tp-pill-amber' };
    return { label: 'Paid', tone: '' };
  }
  if (b.status === 'HELD') return { label: 'Seat held', tone: 'tp-pill-amber' };
  if (b.status === 'PENDING_APPROVAL') return { label: b.application?.status === 'WAITLISTED' ? 'Waitlisted' : 'Under review', tone: 'tp-pill-amber' };
  return { label: b.status.replaceAll('_', ' ').toLowerCase(), tone: 'tp-pill-grey' };
}

export default function TravellerDashboardPage() {
  const router = useRouter();
  const me = useMe();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const bookings = useQuery({
    queryKey: ['bookings'],
    queryFn: () => api<BookingView[]>('/bookings'),
    enabled: me.data?.role === 'TRAVELLER',
  });

  useEffect(() => {
    if (me.data === null) router.replace('/auth?next=/bookings');
  }, [me.data, router]);

  const list = bookings.data ?? [];
  const active =
    list.find((b) => b.id === selectedId) ??
    list.find((b) => b.status === 'PAID' || b.status === 'HELD' || b.status === 'PENDING_APPROVAL') ??
    list[0] ??
    null;

  const docs = useQuery({
    queryKey: ['documents', active?.id],
    queryFn: () => api<TravellerDocumentsView>(`/bookings/${active!.id}/documents`),
    enabled: !!active && active.status === 'PAID' && me.data?.role === 'TRAVELLER',
  });

  const firstName = me.data?.firstName || 'Traveller';

  // Compute document counts for the conic-gradient ring
  const checklist = docs.data?.checklist ?? [];
  const totalDocs = checklist.length;
  const approvedDocs = checklist.filter((c) => c.document?.status === 'APPROVED').length;
  const needsFixingDocs = checklist.filter((c) => c.document?.status === 'NEEDS_FIXING').length;
  const underReviewDocs = checklist.filter(
    (c) => c.document && c.document.status !== 'APPROVED' && c.document.status !== 'NEEDS_FIXING',
  ).length;

  const approvedDeg = totalDocs ? Math.round((approvedDocs / totalDocs) * 360) : 0;
  const reviewEndDeg = totalDocs ? approvedDeg + Math.round((underReviewDocs / totalDocs) * 360) : 0;
  const fixEndDeg = totalDocs ? reviewEndDeg + Math.round((needsFixingDocs / totalDocs) * 360) : 0;
  const ringBg = totalDocs
    ? `conic-gradient(#11745a 0 ${approvedDeg}deg, #e7b354 ${approvedDeg}deg ${reviewEndDeg}deg, #cd654d ${reviewEndDeg}deg ${fixEndDeg}deg, #e9ede7 ${fixEndDeg}deg 360deg)`
    : '#e9ede7';

  if (me.isLoading || !me.data || bookings.isLoading) {
    return (
      <div className="tp-dash">
        <p className="tp-mut" aria-busy>
          Loading your dashboard…
        </p>
      </div>
    );
  }

  return (
    <div className="tp-dash">
      <div className="tp-row">
        <div>
          <h1>Assalamu alaikum, {firstName}</h1>
          <p className="tp-mut">
            {active
              ? 'Track your Umrah booking, documents and visa progress in one place.'
              : 'Find a curated Umrah cohort and plan your journey with clarity.'}
          </p>
        </div>
        {active && <span className="tp-pill tp-pill-grey">Ref · {active.reference}</span>}
      </div>

      {!active ? (
        <div className="mt-6">
          <div className="tp-banner">
            <div className="tp-banner-over">UMRAH GROUP TRAVEL FROM NIGERIA</div>
            <h2>Ready to begin your journey?</h2>
            <div className="tp-banner-meta">
              <span>Browse curated cohorts with upfront pricing and licensed operators.</span>
            </div>
            <Link href="/cohorts" className="tp-banner-cta">
              Explore Umrah cohorts
            </Link>
          </div>

          <div className="tp-grid">
            <div className="tp-panel">
              <h2>Getting started</h2>
              <div className="tp-item">
                <div>
                  <strong className="block text-[#153a30]">1. Choose a cohort</strong>
                  <span className="text-[13px] text-[#60716c]">Compare dates, communities, inclusions and refund terms.</span>
                </div>
                <Link href="/cohorts" className="tp-link">
                  Browse
                </Link>
              </div>
              <div className="tp-item">
                <div>
                  <strong className="block text-[#153a30]">2. Complete your profile</strong>
                  <span className="text-[13px] text-[#60716c]">Keep your details and notification preferences up to date.</span>
                </div>
                <Link href="/account" className="tp-link">
                  Profile
                </Link>
              </div>
            </div>

            <div className="tp-panel">
              <h2>Your Hajjly support</h2>
              <div className="mt-4 flex items-center gap-3">
                <div className="tp-avatar">HS</div>
                <div>
                  <strong className="block text-[#153a30]">Hajjly Traveller Support</strong>
                  <span className="text-[13px] text-[#60716c]">Questions before you book?</span>
                </div>
              </div>
              <Link href="/support" className="tp-act mt-5 w-full">
                Message support
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6">
          {/* Hero Makkah Banner */}
          <div className="tp-banner">
            <div className="tp-banner-over">
              UMRAH · {new Date(active.cohort.departureDate).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </div>
            <h2>{active.cohort.title}</h2>
            <div className="tp-banner-meta">
              <span>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M16 3v4M8 3v4M3 10h18" />
                </svg>
                {formatDate(active.cohort.departureDate)} – {formatDate(active.cohort.returnDate)}
              </span>
              <span>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0Z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
                Operated by {active.cohort.operatorName}
              </span>
            </div>
            <Link href={active.status === 'HELD' ? `/bookings/${active.id}/pay` : `/bookings/${active.id}`} className="tp-banner-cta">
              {active.status === 'HELD' ? 'Complete payment' : 'View trip details'}
            </Link>
          </div>

          {/* Two-Column Dashboard Grid */}
          <div className="tp-grid">
            {/* Left Column */}
            <div className="tp-stack">
              {/* Application progress */}
              <div className="tp-panel">
                <div className="tp-row">
                  <h2>Application progress</h2>
                  {(() => {
                    const pill = statusPillFor(active);
                    return <span className={`tp-pill ${pill.tone}`}>{pill.label}</span>;
                  })()}
                </div>

                <div className="tp-steps">
                  {STAGE_STEPS.map((step, i) => {
                    const currentIdx = stageIndexFor(active.stage);
                    const isDone = currentIdx > i || (currentIdx === STAGE_STEPS.length - 1 && i === currentIdx);
                    const isNow = currentIdx === i && !isDone;
                    return (
                      <div key={step.key} className={`tp-step${isDone ? ' tp-done' : isNow ? ' tp-now' : ''}`}>
                        <b>{isDone ? '✓' : i + 1}</b>
                        {step.label}
                      </div>
                    );
                  })}
                </div>

                <div className="tp-note">
                  {needsFixingDocs > 0
                    ? `${needsFixingDocs} document${needsFixingDocs === 1 ? '' : 's'} need fixing before your agent can finish reviewing your file.`
                    : active.nextAction}
                </div>
              </div>

              {/* Next steps */}
              <div className="tp-panel">
                <h2>Next steps</h2>

                {active.status === 'HELD' && (
                  <div className="tp-item">
                    <div className="flex items-center gap-3">
                      <div className="tp-tile tp-tile-warn">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" />
                        </svg>
                      </div>
                      <div>
                        <strong className="block text-[#153a30]">Complete your booking payment</strong>
                        <span className="text-[13px] text-[#60716c]">
                          Seat held until {active.holdExpiresAt ? formatDateTime(active.holdExpiresAt) : 'expiry'}.
                        </span>
                      </div>
                    </div>
                    <Link href={`/bookings/${active.id}/pay`} className="tp-act">
                      Pay now
                    </Link>
                  </div>
                )}

                {needsFixingDocs > 0 && (
                  <div className="tp-item">
                    <div className="flex items-center gap-3">
                      <div className="tp-tile tp-tile-warn">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M6 3h8l4 4v14H6Z" />
                          <path d="M14 3v5h5M9 13h6m-6 4h6" />
                        </svg>
                      </div>
                      <div>
                        <strong className="block text-[#153a30]">Replace flagged document</strong>
                        <span className="text-[13px] text-[#60716c]">Your agent left a note on your checklist.</span>
                      </div>
                    </div>
                    <Link href={`/bookings/${active.id}/documents`} className="tp-act">
                      Fix now
                    </Link>
                  </div>
                )}

                <div className="tp-item">
                  <div className="flex items-center gap-3">
                    <div className="tp-tile">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M6 3h8l4 4v14H6Z" />
                        <path d="M14 3v5h5M9 13h6m-6 4h6" />
                      </svg>
                    </div>
                    <div>
                      <strong className="block text-[#153a30]">Documents &amp; checklist</strong>
                      <span className="text-[13px] text-[#60716c]">
                        {active.status === 'PAID'
                          ? `${approvedDocs} of ${totalDocs || 6} items approved`
                          : 'Unlocks as soon as your booking is paid'}
                      </span>
                    </div>
                  </div>
                  <Link href={active.status === 'PAID' ? `/bookings/${active.id}/documents` : `/bookings/${active.id}`} className="tp-link">
                    View details
                  </Link>
                </div>

                <div className="tp-item">
                  <div className="flex items-center gap-3">
                    <div className="tp-tile">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M16 3.2a4 4 0 0 1 0 7.6" />
                      </svg>
                    </div>
                    <div>
                      <strong className="block text-[#153a30]">View your cohort details</strong>
                      <span className="text-[13px] text-[#60716c]">Package inclusions, dates and refund policy.</span>
                    </div>
                  </div>
                  <Link href={`/cohorts/${active.cohort.slug}`} className="tp-link">
                    View cohort
                  </Link>
                </div>
              </div>

              {/* Additional bookings switcher if user has more than 1 */}
              {list.length > 1 && (
                <div className="tp-panel">
                  <h2>All your bookings ({list.length})</h2>
                  {list.map((b) => {
                    const pill = statusPillFor(b);
                    const isCurrent = b.id === active.id;
                    return (
                      <div key={b.id} className="tp-item">
                        <div>
                          <strong className="block text-[#153a30]">{b.cohort.title}</strong>
                          <span className="text-[13px] text-[#60716c]">
                            {b.reference} · departs {formatDate(b.cohort.departureDate)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={`tp-pill ${pill.tone}`}>{pill.label}</span>
                          {isCurrent ? (
                            <span className="text-xs font-bold text-[#09634f]">Viewing</span>
                          ) : (
                            <button type="button" onClick={() => setSelectedId(b.id)} className="tp-link">
                              Switch
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column */}
            <div className="tp-stack">
              {/* Documents donut ring */}
              <div className="tp-panel">
                <h2>Documents</h2>
                <div className="my-5 flex items-center gap-5">
                  <div className="tp-ring" style={{ background: ringBg }}>
                    <div className="tp-ring-inner">
                      <strong>
                        {approvedDocs}/{totalDocs || 6}
                      </strong>
                      Approved
                    </div>
                  </div>
                  <div className="tp-legend">
                    <div className="tp-row">
                      <span>
                        <i className="tp-legend-dot" style={{ background: '#11745a' }} />
                        Approved
                      </span>
                      <strong>{approvedDocs}</strong>
                    </div>
                    <div className="tp-row">
                      <span>
                        <i className="tp-legend-dot" style={{ background: '#e7b354' }} />
                        Under review
                      </span>
                      <strong>{underReviewDocs}</strong>
                    </div>
                    <div className="tp-row">
                      <span>
                        <i className="tp-legend-dot" style={{ background: '#cd654d' }} />
                        Needs fixing
                      </span>
                      <strong>{needsFixingDocs}</strong>
                    </div>
                  </div>
                </div>
                <Link href={active.status === 'PAID' ? `/bookings/${active.id}/documents` : `/bookings/${active.id}`} className="tp-link">
                  Manage documents
                </Link>
              </div>

              {/* Booking payment */}
              <div className="tp-panel">
                <div className="tp-row">
                  <h2>Booking payment</h2>
                  <span className={`tp-pill ${active.status === 'PAID' ? '' : 'tp-pill-amber'}`}>
                    {active.status === 'PAID' ? 'Paid' : active.status === 'HELD' ? 'Held' : 'Pending'}
                  </span>
                </div>
                <div className="mt-2">
                  <div className="tp-item">
                    <span className="text-[#60716c]">Operator package</span>
                    <span>{money(active.price.packagePrice)}</span>
                  </div>
                  <div className="tp-item">
                    <span className="text-[#60716c]">Hajjly service fee</span>
                    <span>{money(active.price.serviceFee)}</span>
                  </div>
                  <div className="tp-item">
                    <strong className="text-[#153a30]">Total per person</strong>
                    <strong className="text-[#153a30]">{money(active.price.total)}</strong>
                  </div>
                </div>
                <div className="mt-4">
                  {active.status === 'HELD' ? (
                    <Link href={`/bookings/${active.id}/pay`} className="tp-act w-full">
                      Review &amp; pay
                    </Link>
                  ) : (
                    <Link href={`/bookings/${active.id}`} className="tp-link">
                      {active.receiptAvailable ? 'View receipt & payment details' : 'View booking details'}
                    </Link>
                  )}
                </div>
              </div>

              {/* Your Hajjly agent */}
              <div className="tp-panel">
                <h2>Your Hajjly agent</h2>
                <div className="my-4 flex items-center gap-3">
                  <div className="tp-avatar">HS</div>
                  <div>
                    <strong className="block text-[#153a30]">Hajjly Traveller Support</strong>
                    <span className="text-[13px] text-[#60716c]">Documents, visas &amp; cohort guidance</span>
                  </div>
                </div>
                <Link href="/support" className="tp-act w-full">
                  Message your agent
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
