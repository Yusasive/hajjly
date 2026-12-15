'use client';

import { STAGE_LABELS, STAGES, type QueueRow } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const NEEDS = [
  { value: '', label: 'Everyone' },
  { value: 'REVIEW', label: 'Waiting for review' },
  { value: 'FIXING', label: 'Traveller fixing' },
  { value: 'MISSING', label: 'Documents missing' },
  { value: 'OPERATOR', label: 'Rejected or refused' },
];

/** A-04: every paid traveller with stage, missing documents and next action. Files to review come first. */
export default function Queue() {
  const [needs, setNeeds] = useState('');
  const [stage, setStage] = useState('');
  const [mine, setMine] = useState(false);
  const qs = new URLSearchParams({ ...(needs && { needs }), ...(stage && { stage }), ...(mine && { mine: 'true' }) }).toString();
  const rows = useQuery({ queryKey: ['staff', 'queue', qs], queryFn: () => api<QueueRow[]>(`/staff/queue${qs ? `?${qs}` : ''}`), refetchInterval: 60_000 });

  const select = 'min-h-10 rounded-lg border border-ink/20 bg-white px-3';
  return (
    <>
      <PageHeader title="Traveller queue" subtitle="Paid travellers, with what is missing and who has to act next." />
      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          Show
          <select value={needs} onChange={(e) => setNeeds(e.target.value)} className={select}>
            {NEEDS.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Stage
          <select value={stage} onChange={(e) => setStage(e.target.value)} className={select}>
            <option value="">Any</option>
            <option value="NONE">No stage yet</option>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4" /> Assigned to me
        </label>
      </div>
      <Table head={['Traveller', 'Cohort', 'Stage', 'Missing or to fix', 'Next action']} empty={rows.data?.length === 0}>
        {rows.data?.map((r) => (
          <tr key={r.bookingId} className="align-top">
            <td className="px-4 py-3">
              <Link href={`/staff/bookings/${r.bookingId}`} className="font-medium text-pine underline">{r.traveller.name}</Link>
              <p className="text-xs text-ink/60">{r.reference}{r.assignedAgent && ` · ${r.assignedAgent.name}`}</p>
            </td>
            <td className="px-4 py-3">{r.cohort.title}<p className="text-xs text-ink/60">{formatDate(r.cohort.departureDate)}</p></td>
            <td className="px-4 py-3"><StatusBadge status={r.operatorDecision === 'REJECTED' ? 'REJECTED' : (r.stage ?? 'MISSING')} /></td>
            <td className="px-4 py-3 text-sm">
              {r.missing.length === 0 && r.needsFixing.length === 0 ? <span className="text-ink/50">Nothing</span> : (
                <ul>
                  {r.missing.map((m) => <li key={m}>{m}</li>)}
                  {r.needsFixing.map((m) => <li key={m} className="text-clay">{m} (fixing)</li>)}
                </ul>
              )}
            </td>
            <td className="px-4 py-3 font-medium">{r.nextAction}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
