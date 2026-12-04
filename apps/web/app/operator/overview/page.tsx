'use client';

import type { CohortAdminView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { linkButton, PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

/** O-04 (from M5) and O-03: the operator's departures. */
export default function OperatorOverview() {
  const cohorts = useQuery({ queryKey: ['operator', 'cohorts'], queryFn: () => api<CohortAdminView[]>('/operator/cohorts') });

  return (
    <>
      <PageHeader title="Your departures" subtitle="Proposals are reviewed and published by Hajjly." action={<Link href="/operator/cohorts/new" className={linkButton}>Propose a departure</Link>} />
      <Table head={['Cohort', 'Departs', 'Status', 'Seats', '']} empty={cohorts.data?.length === 0}>
        {cohorts.data?.map((c) => (
          <tr key={c.id}>
            <td className="px-4 py-3 font-medium">{c.title}</td>
            <td className="px-4 py-3">{formatDate(c.departureDate)}</td>
            <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
            <td className="px-4 py-3">{c.seatsTaken} / {c.capacity}</td>
            <td className="px-4 py-3 text-right"><Link href={`/operator/cohorts/${c.id}`} className="font-medium text-pine">View</Link></td>
          </tr>
        ))}
      </Table>
    </>
  );
}
