'use client';

import type { AgentAfterTripView, CohortAdminView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const BAR_COLORS = ['#0b3c49', '#3f7583', '#d3dee1', '#e27d26'];

export default function StaffAfterTripPage() {
  const cohorts = useQuery({ queryKey: ['staff', 'cohorts'], queryFn: () => api<CohortAdminView[]>('/staff/cohorts') });
  const [cohortId, setCohortId] = useState<string>('');
  const chosenId = cohortId || cohorts.data?.[0]?.id || '';

  const after = useQuery({
    queryKey: ['staff', 'agent', 'after', chosenId],
    queryFn: () => api<AgentAfterTripView>(`/staff/agent/after/${chosenId}`),
    enabled: !!chosenId,
  });

  if (cohorts.isLoading) return <Loading />;
  if (!chosenId) return <p className="tp-soft">No departures yet.</p>;

  const data = after.data;

  return (
    <div className="tp-page">
      <div className="tp-row justify-between items-start">
        <PageHead title={data ? `Welcome back, ${data.cohortTitle}` : 'After a trip'}>
          {data ? `Returned ${formatDate(data.returnDate)}. ${data.respondedCount} of ${data.totalTravellers} told us how it went.` : 'Review traveller feedback and follow up.'}
        </PageHead>
        {cohorts.data && cohorts.data.length > 1 && (
          <select aria-label="Choose departure" value={chosenId} onChange={(e) => setCohortId(e.target.value)} className="max-w-xs">
            {cohorts.data.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {after.isLoading || !data ? (
        <Loading />
      ) : (
        <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
          <div className="flex flex-col gap-6">
            <Panel title="Reply to these people first">
              {data.contactMe.length === 0 ? (
                <p className="tp-soft">Nobody asked for a follow-up reply on this trip.</p>
              ) : (
                <div className="tp-list">
                  {data.contactMe.map((c) => (
                    <div key={c.id} className="tp-item tp-hot flex-col items-stretch">
                      <strong>{c.travellerName}</strong>
                      <p>“{c.comment}”</p>
                      {c.email && (
                        <a href={`mailto:${c.email}`} className="tp-link">
                          Email {c.email}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="They’d like to travel again">
              <p className="tp-soft">
                {data.travelAgainCount} {data.travelAgainCount === 1 ? 'person' : 'people'} opted in to hear about upcoming departures.
              </p>
            </Panel>
          </div>

          <div className="flex flex-col gap-6">
            <Panel title="Scores">
              {data.respondedCount === 0 ? (
                <p className="tp-soft">No scores submitted yet.</p>
              ) : (
                <div className="flex flex-col gap-4">
                  {data.scores.map((s) => {
                    const total = Math.max(1, s.distribution.reduce((a, b) => a + b, 0));
                    return (
                      <div key={s.key} className="flex flex-col gap-1">
                        <div className="tp-row justify-between">
                          <strong>{s.label}</strong>
                          <strong>{s.average.toFixed(1)}</strong>
                        </div>
                        <div className="tp-stack">
                          {s.distribution.map((cnt, i) => (
                            <span key={i} style={{ width: `${(cnt / total) * 100}%`, background: BAR_COLORS[i] }} />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>

            <Panel title="What gets deleted">
              <p className="tp-soft">
                Private support and room needs for this departure are automatically deleted on <strong>{formatDate(data.deleteNeedsOn)}</strong> (90 days after return).
              </p>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
