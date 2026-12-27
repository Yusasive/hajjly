'use client';

import type { AdminEscalationView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AgentTravellersTabs } from '@/components/agent/ui';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type Filter = 'ALL' | 'WAITING' | 'ANSWERED';

export default function StaffSentToAdminPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('ALL');

  const query = useQuery({
    queryKey: ['staff', 'escalations'],
    queryFn: () => api<AdminEscalationView[]>('/staff/escalations'),
  });

  const markUrgent = useMutation({
    mutationFn: (id: string) => api(`/staff/escalations/${id}/urgent`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['staff', 'escalations'] }),
  });

  const rows = query.data ?? [];
  const counts = useMemo(
    () => ({
      ALL: rows.length,
      WAITING: rows.filter((r) => r.status === 'WAITING').length,
      ANSWERED: rows.filter((r) => r.status !== 'WAITING').length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    if (filter === 'WAITING') return rows.filter((r) => r.status === 'WAITING');
    if (filter === 'ANSWERED') return rows.filter((r) => r.status !== 'WAITING');
    return rows;
  }, [rows, filter]);

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Sent to an admin">
        Track every move, refund, extra-time or complaint escalation waiting on an admin.
      </PageHead>

      <AgentTravellersTabs />

      <Panel>
        <div className="tp-pills" role="group" aria-label="Filter escalations">
          <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>
            Everything {counts.ALL}
          </button>
          <button type="button" aria-pressed={filter === 'WAITING'} onClick={() => setFilter('WAITING')}>
            Waiting {counts.WAITING}
          </button>
          <button type="button" aria-pressed={filter === 'ANSWERED'} onClick={() => setFilter('ANSWERED')}>
            Answered {counts.ANSWERED}
          </button>
        </div>

        {visible.length === 0 ? (
          <p className="tp-soft">Nothing sent to an admin in this view yet.</p>
        ) : (
          <div className="tp-list">
            {visible.map((e) => (
              <div key={e.id} className={e.urgent && e.status === 'WAITING' ? 'tp-item tp-hot' : 'tp-item'}>
                <div>
                  <strong>
                    {e.travellerName ? `${e.travellerName} · ` : ''}
                    {e.kind.toLowerCase().replaceAll('_', ' ')}
                  </strong>
                  <p className="tp-soft">
                    {e.reason} · Sent {formatDate(e.createdAt)}
                  </p>
                  {e.decisionNote && <p className="mt-1 font-medium">Admin note: {e.decisionNote}</p>}
                </div>
                <div className="tp-row">
                  <Tag tone={e.status === 'APPROVED' ? 'good' : e.status === 'DECLINED' || e.urgent ? 'warn' : undefined}>
                    {e.status === 'WAITING' ? (e.urgent ? 'Urgent' : 'Waiting') : e.status === 'APPROVED' ? 'Yes' : 'No'}
                  </Tag>
                  {e.status === 'WAITING' && !e.urgent && (
                    <button type="button" className="tp-link" disabled={markUrgent.isPending} onClick={() => markUrgent.mutate(e.id)}>
                      Mark as urgent
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="tp-two">
        <Panel title="What goes to an admin">
          <ul className="tp-dots">
            <li>Any refund or payment dispute.</li>
            <li>Moving a seat between departures or batches.</li>
            <li>Cancelling a paid seat.</li>
            <li>Extra time to pay beyond a due date.</li>
          </ul>
        </Panel>
        <Panel title="When it can’t wait">
          <p className="tp-soft">If a payment deadline is within 48 hours, mark the request as urgent or check extra time requests.</p>
          <Link href="/staff/time-requests" className="tp-link">
            Suggest extra time
          </Link>
        </Panel>
      </div>
    </div>
  );
}
