'use client';

import type { QueueRow } from '@hajjly/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AgentTravellersTabs } from '@/components/agent/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type Filter = 'chasing' | 'todo' | 'operator' | 'all';

export default function StaffTravellersPage() {
  const [filter, setFilter] = useState<Filter>('chasing');
  const [chasedMsg, setChasedMsg] = useState<string>();
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'queue', 'all'],
    queryFn: () => api<QueueRow[]>('/staff/queue'),
  });

  const bulkChase = useMutation({
    mutationFn: (bookingIds: string[]) => api<{ sent: number }>('/staff/travellers/chase-bulk', { method: 'POST', body: { bookingIds } }),
    onSuccess: (res) => {
      setErr(undefined);
      setChasedMsg(`Sent missing-papers reminders to ${res.sent} ${res.sent === 1 ? 'traveller' : 'travellers'}.`);
    },
    onError: (e) => setErr(errorText(e)),
  });

  const rows = query.data ?? [];
  const groups = useMemo(
    () => ({
      chasing: rows.filter((r) => r.missing.length > 0 || r.needsFixing.length > 0),
      todo: rows.filter((r) => r.awaitingReview > 0 || r.operatorDecision === 'REJECTED' || r.stage === 'VISA_REFUSED'),
      operator: rows.filter((r) => r.stage === 'SENT_TO_OPERATOR' || r.stage === 'VISA_PROCESSING'),
      all: rows,
    }),
    [rows],
  );

  const visible = groups[filter];

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Travellers">
        Everyone you look after, and what’s holding each of them up.
      </PageHead>

      <AgentTravellersTabs />

      <Panel>
        <div className="tp-pills" role="group" aria-label="Filter travellers">
          <button type="button" aria-pressed={filter === 'chasing'} onClick={() => setFilter('chasing')}>
            Needs chasing {groups.chasing.length}
          </button>
          <button type="button" aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>
            For you to do {groups.todo.length}
          </button>
          <button type="button" aria-pressed={filter === 'operator'} onClick={() => setFilter('operator')}>
            With the operator {groups.operator.length}
          </button>
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            Everyone {groups.all.length}
          </button>
        </div>

        {filter === 'chasing' && groups.chasing.length > 0 && (
          <div className="tp-item tp-hot">
            <div>
              <strong>Send each person an email with only what they’re missing.</strong>
              {chasedMsg && <p className="font-medium">{chasedMsg}</p>}
              {err && <p className="tp-error">{err}</p>}
            </div>
            <button
              type="button"
              className="tp-b tp-dark"
              disabled={bulkChase.isPending}
              onClick={() => bulkChase.mutate(groups.chasing.map((r) => r.bookingId))}
            >
              {bulkChase.isPending ? 'Sending…' : `Email all ${groups.chasing.length}`}
            </button>
          </div>
        )}

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Traveller</th>
                <th>Trip</th>
                <th>What’s next</th>
                <th>Paid on</th>
                <th>Stage</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={5} className="tp-soft">
                    No travellers in this view right now.
                  </td>
                </tr>
              ) : (
                visible.map((r) => (
                  <tr key={r.bookingId}>
                    <td>
                      <Link href={`/staff/bookings/${r.bookingId}`} className="tp-link">
                        {r.traveller.name}
                      </Link>
                      <div className="tp-soft text-[15px]">{r.reference}</div>
                    </td>
                    <td>{r.cohort.title}</td>
                    <td>{r.nextAction}</td>
                    <td>{r.paidAt ? formatDate(r.paidAt) : '—'}</td>
                    <td>
                      <Tag tone={r.awaitingReview > 0 || r.stage === 'VISA_REFUSED' ? 'warn' : r.stage === 'VISA_APPROVED' || r.stage === 'READY_TO_TRAVEL' ? 'good' : undefined}>
                        {r.stage ? r.stage.toLowerCase().replaceAll('_', ' ') : 'Sending papers'}
                      </Tag>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
