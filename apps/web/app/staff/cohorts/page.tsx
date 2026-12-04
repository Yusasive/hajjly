'use client';

import { COHORT_STATUSES, type CohortAdminView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { linkButton, PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useIsAdmin } from '@/lib/use-role';

export default function StaffCohorts() {
  const isAdmin = useIsAdmin();
  const [status, setStatus] = useState('');
  const cohorts = useQuery({ queryKey: ['staff', 'cohorts', status], queryFn: () => api<CohortAdminView[]>(`/staff/cohorts${status ? `?status=${status}` : ''}`) });

  return (
    <>
      <PageHeader title="Cohorts" action={isAdmin && <Link href="/staff/cohorts/new" className={linkButton}>New cohort</Link>} />
      <label className="mb-4 flex items-center gap-2 text-sm">
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-10 rounded-lg border border-ink/20 bg-white px-3">
          <option value="">All</option>
          {COHORT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <Table head={['Cohort', 'Operator', 'Departs', 'Status', 'Seats', '']} empty={cohorts.data?.length === 0}>
        {cohorts.data?.map((c) => (
          <tr key={c.id}>
            <td className="px-4 py-3 font-medium">
              {c.title}
              {c.status === 'DRAFT' && c.publishBlockers.length > 0 && <span className="ml-2 text-xs text-[#7a5d22]">{c.publishBlockers.length} to fix</span>}
            </td>
            <td className="px-4 py-3">{c.operatorName}</td>
            <td className="px-4 py-3">{formatDate(c.departureDate)}</td>
            <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
            <td className="px-4 py-3">{c.seatsTaken} / {c.capacity}</td>
            <td className="px-4 py-3 text-right"><Link href={`/staff/cohorts/${c.id}`} className="font-medium text-pine">Open</Link></td>
          </tr>
        ))}
      </Table>
    </>
  );
}
