'use client';

import type { OperatorHomeView, OperatorReadinessView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { DepartureTabs } from '@/components/operator/ui';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function OperatorReadinessPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [selectedKey, setSelectedKey] = useState<string>('VISAS');
  const [dropouts, setDropouts] = useState(0);

  const readiness = useQuery({
    queryKey: ['operator', 'readiness', id],
    queryFn: () => api<OperatorReadinessView>(`/operator/cohorts/${id}/readiness`),
  });
  const home = useQuery({
    queryKey: ['operator', 'home'],
    queryFn: () => api<OperatorHomeView>('/operator/home'),
  });

  if (readiness.isLoading) return <Loading />;
  if (!readiness.data) return <p className="tp-soft">Could not load readiness for this departure.</p>;

  const r = readiness.data;
  const activeDim = r.dimensions.find((d) => d.key === selectedKey) ?? r.dimensions[0]!;
  const maxDropouts = r.stillPaying;
  const clampedDropouts = Math.min(dropouts, maxDropouts);
  const projectedPaid = r.fullyPaid + Math.max(0, r.stillPaying - clampedDropouts);
  const willGoAhead = projectedPaid >= r.minimumSize;
  const cushion = projectedPaid - r.minimumSize;
  const paidPct = Math.round((r.fullyPaid / Math.max(1, r.capacity)) * 100);
  const payingPct = Math.round((Math.max(0, r.stillPaying - clampedDropouts) / Math.max(1, r.capacity)) * 100);

  const otherDepartures = (home.data?.departures ?? []).filter((d) => d.status !== 'DRAFT' && d.status !== 'CANCELLED');

  return (
    <div className="tp-page">
      <PageHead title={r.cohortTitle}>
        How close this trip is to flying on {formatDate(r.departureDate)}. {r.daysToGo} {r.daysToGo === 1 ? 'day' : 'days'} to go.
      </PageHead>

      <DepartureTabs cohortId={id} />

      <section className="tp-card hb-harbour">
        <div className="tp-rd" role="group" aria-label="Trip readiness areas">
          {r.dimensions.map((d) => {
            const pct = Math.min(100, Math.max(8, Math.round((d.done / Math.max(1, d.total)) * 100)));
            return (
              <button
                key={d.key}
                type="button"
                aria-pressed={activeDim.key === d.key}
                onClick={() => setSelectedKey(d.key)}
              >
                <span className="tp-rd-col hb-arch" aria-hidden="true">
                  <span className="tp-rd-fill" style={{ height: `${pct}%` }} />
                </span>
                <strong>{d.label}</strong>
                <span>
                  {d.done}/{d.total}
                </span>
              </button>
            );
          })}
        </div>

        <div className="tp-item" style={{ background: '#134e5d', color: '#fcfdfd' }}>
          <div>
            <strong>{activeDim.label}</strong>
            <p className="text-[#d5e1e4]">{activeDim.note}</p>
          </div>
          <Link href={activeDim.href} className="tp-b">
            {activeDim.actionLabel}
          </Link>
        </div>
      </section>

      <Panel title="Will it go ahead?">
        {otherDepartures.length > 1 && (
          <div className="tp-pills" role="group" aria-label="Switch departure">
            {otherDepartures.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-pressed={d.id === id}
                onClick={() => {
                  setDropouts(0);
                  router.push(`/operator/departures/${d.id}/readiness`);
                }}
              >
                {d.title}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <div className="tp-stack" role="img" aria-label={`${r.fullyPaid} paid in full, ${Math.max(0, r.stillPaying - clampedDropouts)} still paying, ${r.minimumSize} needed`}>
            <span style={{ width: `${paidPct}%`, background: '#0b3c49' }} />
            <span style={{ width: `${payingPct}%`, background: '#e27d26' }} />
          </div>
          <div className="tp-row tp-soft text-[15px]">
            <span>{r.fullyPaid} paid in full</span>
            <span>·</span>
            <span>{Math.max(0, r.stillPaying - clampedDropouts)} still paying</span>
            <span>·</span>
            <span>{r.minimumSize} needed by {formatDate(r.paymentDeadline)}</span>
          </div>
        </div>

        <div className="tp-item">
          <div>
            <strong>If this many stop paying:</strong>
            <p className="tp-soft">Test what happens if travellers on instalment plans don’t finish paying.</p>
          </div>
          <div className="tp-row">
            <button
              type="button"
              className="tp-b tp-pale"
              disabled={clampedDropouts <= 0}
              onClick={() => setDropouts((n) => Math.max(0, n - 1))}
            >
              − One fewer
            </button>
            <strong className="min-w-8 text-center text-[22px]">{clampedDropouts}</strong>
            <button
              type="button"
              className="tp-b tp-pale"
              disabled={clampedDropouts >= maxDropouts}
              onClick={() => setDropouts((n) => Math.min(maxDropouts, n + 1))}
            >
              + One more
            </button>
          </div>
        </div>

        <div className={willGoAhead ? 'tp-item' : 'tp-item tp-hot'}>
          <div>
            <strong>{willGoAhead ? 'Yes, if they keep paying' : 'Not yet — below minimum'}</strong>
            <p className="tp-soft">
              {willGoAhead
                ? `${projectedPaid} people would finish by ${formatDate(r.paymentDeadline)}. You can lose ${cushion} more and still go.`
                : `Only ${projectedPaid} people would finish by ${formatDate(r.paymentDeadline)}, and this departure needs ${r.minimumSize}.`}
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
