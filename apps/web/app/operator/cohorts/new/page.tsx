'use client';

import type { CohortAdminView, PackageView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/console/shell';
import { CohortForm } from '@/components/forms/cohort-form';
import { api } from '@/lib/api';

/** O-03: operators propose; Hajjly publishes. */
export default function ProposeCohort() {
  const router = useRouter();
  const packages = useQuery({ queryKey: ['operator', 'packages'], queryFn: () => api<PackageView[]>('/operator/packages') });
  if (!packages.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <PageHeader title="Propose a departure" subtitle="Hajjly reviews every proposal before travellers can see it." />
      <CohortForm
        packages={packages.data}
        submitLabel="Send proposal"
        onSubmit={async (body) => {
          const created = await api<CohortAdminView>('/operator/cohort-proposals', { method: 'POST', body });
          router.push(`/operator/cohorts/${created.id}`);
        }}
      />
    </>
  );
}
