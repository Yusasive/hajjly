'use client';

import type { AgentVisasView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AgentTravellersTabs } from '@/components/agent/ui';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';

type VisaFilter = 'ALL' | 'REFUSED' | 'WAITING' | 'READY' | 'APPROVED';

export default function StaffVisasPage() {
  const [filter, setFilter] = useState<VisaFilter>('ALL');

  const query = useQuery({
    queryKey: ['staff', 'agent', 'visas'],
    queryFn: () => api<AgentVisasView>('/staff/agent/visas'),
  });

  const data = query.data;
  const visible = useMemo(() => {
    if (!data) return [];
    if (filter === 'ALL') return data.rows;
    return data.rows.filter((r) => r.statusGroup === filter);
  }, [data, filter]);

  if (query.isLoading) return <Loading />;
  if (!data) return <p className="tp-soft">Could not load visa tracker.</p>;

  return (
    <div className="tp-page">
      <PageHead title="Visas">
        Track every paid traveller from approved papers to visa in hand.
      </PageHead>

      <AgentTravellersTabs />

      <section className="tp-card hb-harbour">
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <strong className="tp-big text-[#fcfdfd]">{data.summary.papersFirst}</strong>
            <p className="text-[#d5e1e4]">Papers first</p>
          </div>
          <div>
            <strong className="tp-big text-[#e27d26]">{data.summary.ready}</strong>
            <p className="text-[#d5e1e4]">Ready to apply</p>
          </div>
          <div>
            <strong className="tp-big text-[#fcfdfd]">{data.summary.waiting}</strong>
            <p className="text-[#d5e1e4]">Waiting</p>
          </div>
          <div>
            <strong className="tp-big text-[#fcfdfd]">{data.summary.approved}</strong>
            <p className="text-[#d5e1e4]">Approved</p>
          </div>
        </div>
      </section>

      {data.longestWaiting && data.longestWaiting.daysInStage >= 10 && (
        <div className="tp-item tp-hot">
          <div>
            <strong>
              {data.longestWaiting.travellerName} has waited {data.longestWaiting.daysInStage} days
            </strong>
            <p className="tp-soft">Longer than anyone else waiting on {data.longestWaiting.operatorName}.</p>
          </div>
          <Link href="/staff/support" className="tp-b tp-dark">
            Ask {data.longestWaiting.operatorName}
          </Link>
        </div>
      )}

      <Panel>
        <div className="tp-pills" role="group" aria-label="Filter visas">
          <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>
            Everyone {data.rows.length}
          </button>
          <button type="button" aria-pressed={filter === 'REFUSED'} onClick={() => setFilter('REFUSED')}>
            Refused {data.summary.refused}
          </button>
          <button type="button" aria-pressed={filter === 'WAITING'} onClick={() => setFilter('WAITING')}>
            Waiting {data.summary.waiting}
          </button>
          <button type="button" aria-pressed={filter === 'READY'} onClick={() => setFilter('READY')}>
            Ready to apply {data.summary.ready}
          </button>
          <button type="button" aria-pressed={filter === 'APPROVED'} onClick={() => setFilter('APPROVED')}>
            Approved {data.summary.approved}
          </button>
        </div>

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Traveller</th>
                <th>Trip</th>
                <th>What’s happening</th>
                <th>How long</th>
                <th>Visa</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={5} className="tp-soft">
                    No travellers in this visa stage.
                  </td>
                </tr>
              ) : (
                visible.map((r) => (
                  <tr key={r.bookingId}>
                    <td>
                      <Link href={r.statusGroup === 'REFUSED' ? '/staff/cases' : `/staff/bookings/${r.bookingId}`} className="tp-link">
                        {r.travellerName}
                      </Link>
                    </td>
                    <td>{r.cohortTitle}</td>
                    <td>{r.detail}</td>
                    <td>{r.daysInStage}d</td>
                    <td>
                      <Tag tone={r.statusGroup === 'APPROVED' ? 'good' : r.statusGroup === 'REFUSED' || r.statusGroup === 'READY' ? 'warn' : undefined}>
                        {r.statusGroup.toLowerCase().replaceAll('_', ' ')}
                      </Tag>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="tp-two">
        <Panel title="What to tell people">
          <ul className="tp-dots">
            <li>Operators apply only after Hajjly has approved every document.</li>
            <li>Never promise an exact embassy approval date.</li>
            <li>Travellers receive an email automatically when the operator updates the visa stage.</li>
          </ul>
        </Panel>
        <Panel title="If it’s refused">
          <p className="tp-soft">Help the traveller either retry with fresh papers or move to another batch, or escalate for a refund.</p>
          <Link href="/staff/cases" className="tp-link">
            Open cases needing help
          </Link>
        </Panel>
      </div>
    </div>
  );
}
