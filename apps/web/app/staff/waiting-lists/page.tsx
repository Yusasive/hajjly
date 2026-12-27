'use client';

import type { AdminWaitingListCohort } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { AdminTripsTabs } from '@/components/admin/ui';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function AdminWaitingListsPage() {
  const [selectedCohort, setSelectedCohort] = useState<string | null>(null);
  const [offerHours, setOfferHours] = useState<24 | 48 | 72>(48);

  const query = useQuery({
    queryKey: ['staff', 'admin', 'waiting-lists'],
    queryFn: () => api<AdminWaitingListCohort[]>('/staff/admin/waiting-lists'),
  });

  if (query.isLoading) return <Loading />;
  const cohorts = query.data ?? [];
  const active = cohorts.find((c) => c.cohortId === selectedCohort) ?? cohorts[0];

  return (
    <div className="tp-page">
      <PageHead title="Waiting lists">
        First come, first served. When a seat opens on a full trip, offer it to position #1.
      </PageHead>

      <AdminTripsTabs />

      {!active ? (
        <Panel>
          <p className="tp-soft">Nobody is on a waiting list right now.</p>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '1.3fr', '--r': '0.9fr' } as React.CSSProperties}>
          <Panel>
            <div className="tp-pills" role="group" aria-label="Full trips with waiting lists">
              {cohorts.map((c) => (
                <button key={c.cohortId} type="button" aria-pressed={c.cohortId === active.cohortId} onClick={() => setSelectedCohort(c.cohortId)}>
                  {c.cohortTitle} ({c.waiting.length})
                </button>
              ))}
            </div>

            <div className="tp-list">
              {active.waiting.map((w) => (
                <div key={w.bookingId} className={w.position === 1 ? 'tp-item tp-hot' : 'tp-item'}>
                  <div>
                    <strong>
                      #{w.position} · {w.travellerName}
                    </strong>
                    <p className="tp-soft">
                      {w.email ?? '—'} · Waiting since {formatDate(w.waitingSince)}
                    </p>
                  </div>
                  <div className="tp-row">
                    {w.position === 1 && <Tag tone="warn">Next in line</Tag>}
                    <Link href={`/staff/bookings/${w.bookingId}`} className="tp-link">
                      Open
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Offer expiry">
            <p className="tp-soft">How long a waitlisted traveller has to confirm and pay once a seat opens.</p>
            <div className="tp-pills" role="group" aria-label="Offer expiry">
              {([24, 48, 72] as const).map((h) => (
                <button key={h} type="button" aria-pressed={offerHours === h} onClick={() => setOfferHours(h)}>
                  {h} hours
                </button>
              ))}
            </div>
            <p className="tp-soft">Passing over someone requires a recorded reason in the audit log so the queue stays fair.</p>
          </Panel>
        </div>
      )}
    </div>
  );
}
