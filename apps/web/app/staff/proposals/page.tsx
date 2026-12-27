'use client';

import type { CohortAdminView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { AdminTripsTabs } from '@/components/admin/ui';
import { errorText, Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const CHECKS = [
  'Hotels and nights match the saved package',
  'Departure and return dates fit the batch window',
  'Operator licence is valid past the return date',
  'Hajjly service fee is set on the package',
  'Minimum paid seats and capacity are realistic',
  'Refund schedule is clear and fair',
];

export default function AdminProposalsPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ticks, setTicks] = useState<boolean[]>(CHECKS.map(() => false));
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'cohorts', 'DRAFT'],
    queryFn: () => api<CohortAdminView[]>('/staff/cohorts?status=DRAFT'),
  });

  const publish = useMutation({
    mutationFn: (id: string) => api(`/staff/cohorts/${id}/publish`, { method: 'POST' }),
    onSuccess: () => {
      setErr(undefined);
      setTicks(CHECKS.map(() => false));
      void qc.invalidateQueries({ queryKey: ['staff', 'cohorts'] });
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'home'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const drafts = query.data ?? [];
  const active = drafts.find((d) => d.id === selectedId) ?? drafts[0];

  return (
    <div className="tp-page">
      <PageHead title="Check a trip before it opens">
        Verify every operator proposal before travellers can book it.
      </PageHead>

      <AdminTripsTabs />

      {!active ? (
        <Panel>
          <p className="tp-soft">No draft proposals waiting to be checked right now.</p>
          <Link href="/staff/cohorts" className="tp-link">
            See all trips
          </Link>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
          <div className="flex flex-col gap-6">
            {drafts.length > 1 && (
              <div className="tp-pills" role="group" aria-label="Draft proposals">
                {drafts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={d.id === active.id}
                    onClick={() => {
                      setSelectedId(d.id);
                      setTicks(CHECKS.map(() => false));
                      setErr(undefined);
                    }}
                  >
                    {d.title}
                  </button>
                ))}
              </div>
            )}

            <Panel title="What they’re offering">
              <Facts
                rows={[
                  ['Trip', active.title],
                  ['Operator', active.operatorName],
                  ['Package', active.packageName],
                  ['Dates', `${formatDate(active.departureDate)} to ${formatDate(active.returnDate)}`],
                  ['Seats', `${active.capacity} capacity · ${active.minimumSize} minimum`],
                  ['Final payment', formatDate(active.paymentDeadline)],
                ]}
              />
              {active.publishBlockers.length > 0 && (
                <div className="tp-item tp-hot">
                  <div>
                    <strong>Publish blockers</strong>
                    <ul className="tp-dots mt-1">
                      {active.publishBlockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </Panel>

            <Panel title="Check these yourself">
              <div className="tp-ticks">
                {CHECKS.map((label, i) => (
                  <label key={label}>
                    <input
                      type="checkbox"
                      checked={ticks[i]}
                      onChange={() => setTicks((prev) => prev.map((v, idx) => (idx === i ? !v : v)))}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </Panel>
          </div>

          <Panel title="Price and publish">
            <Facts
              rows={[
                ['Operator package', formatMoney(active.price.packagePrice)],
                ['Hajjly service fee', formatMoney(active.price.serviceFee)],
              ]}
              total={['Travellers pay', formatMoney(active.price.total)]}
            />
            {err && <p className="tp-error">{err}</p>}
            <button
              type="button"
              className="tp-b w-full"
              disabled={!ticks.every(Boolean) || active.publishBlockers.length > 0 || publish.isPending}
              onClick={() => publish.mutate(active.id)}
            >
              {publish.isPending ? 'Opening…' : 'Open it to travellers'}
            </button>
            <div className="tp-row justify-between">
              <Link href={`/staff/cohorts/${active.id}`} className="tp-link">
                Edit trip details
              </Link>
              <Tag>{active.status}</Tag>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
