'use client';

import { REFUND_STATUSES, type RefundView } from '@hajjly/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { RefundCard } from '@/components/console/refunds';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';

const WORDS: Record<string, string> = { REQUESTED: 'Waiting for approval', APPROVED: 'Approved', PROCESSING: 'With Paystack', COMPLETED: 'Completed', FAILED: 'Failed', REJECTED: 'Rejected' };

/** P-06: every refund, starting with those waiting for approval. Failed refunds need an admin. */
export default function Refunds() {
  const me = useMe();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('REQUESTED');
  const refunds = useQuery({ queryKey: ['staff', 'refunds', { status }], queryFn: () => api<RefundView[]>(`/staff/refunds${status ? `?status=${status}` : ''}`), refetchInterval: 30_000 });
  const failed = useQuery({ queryKey: ['staff', 'refunds', { status: 'FAILED' }], queryFn: () => api<RefundView[]>('/staff/refunds?status=FAILED') });
  if (!me.data) return null;
  return (
    <>
      <PageHeader title="Refunds" subtitle="Above the approval threshold, the admin who started a refund cannot approve it." />
      {!!failed.data?.length && status !== 'FAILED' && (
        <button type="button" onClick={() => setStatus('FAILED')} className="mb-4 w-full rounded-xl bg-clay/10 p-4 text-left font-medium text-clay">
          {failed.data.length} refund{failed.data.length === 1 ? '' : 's'} failed and need{failed.data.length === 1 ? 's' : ''} an admin. Show them.
        </button>
      )}
      <label className="mb-4 flex items-center gap-2 text-sm">
        Show
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-10 rounded-lg border border-ink/20 bg-white px-3">
          <option value="">All</option>
          {REFUND_STATUSES.map((s) => <option key={s} value={s}>{WORDS[s]}</option>)}
        </select>
      </label>
      {refunds.data?.length === 0 && <p className="rounded-2xl bg-white p-6 text-ink/60 ring-1 ring-ink/10">Nothing here.</p>}
      <div className="flex flex-col gap-3">
        {refunds.data?.map((r) => <RefundCard key={r.id} refund={r} me={me.data!} showBooking onChange={() => queryClient.invalidateQueries({ queryKey: ['staff', 'refunds'] })} />)}
      </div>
    </>
  );
}
