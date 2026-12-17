'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** A-06: oldest waiting first. */
export default function SupportInbox() {
  const [view, setView] = useState('');
  const qs = { '': '', mine: '?mine=true', unassigned: '?unassigned=true', RESOLVED: '?status=RESOLVED' }[view] ?? '';
  const threads = useQuery({ queryKey: ['staff', 'support', view], queryFn: () => api<SupportThreadView[]>(`/staff/support/threads${qs}`), refetchInterval: 30_000 });
  return (
    <>
      <PageHeader title="Support" subtitle="Requests from travellers. Replying assigns the thread to you if nobody has it." />
      <label className="mb-4 flex items-center gap-2 text-sm">
        Show
        <select value={view} onChange={(e) => setView(e.target.value)} className="min-h-10 rounded-lg border border-ink/20 bg-white px-3">
          <option value="">Open and waiting</option>
          <option value="mine">Assigned to me</option>
          <option value="unassigned">Unassigned</option>
          <option value="RESOLVED">Resolved</option>
        </select>
      </label>
      <Table head={['Request', 'Traveller', 'Status', 'Assignee', 'Last message']} empty={threads.data?.length === 0}>
        {threads.data?.map((t) => (
          <tr key={t.id}>
            <td className="px-4 py-3">
              <Link href={`/staff/support/${t.id}`} className="font-medium text-pine underline">{t.subject}</Link>
              {t.awaitingStaff && <span className="ml-2 text-xs font-semibold text-clay">needs a reply</span>}
            </td>
            <td className="px-4 py-3">{t.traveller.name}</td>
            <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
            <td className="px-4 py-3">{t.assignee?.name ?? '—'}</td>
            <td className="px-4 py-3">{formatDateTime(t.lastMessageAt)}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
