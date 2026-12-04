'use client';

import type { CohortAdminView, PackageView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/console/shell';
import { CohortForm } from '@/components/forms/cohort-form';
import { api } from '@/lib/api';

export default function NewCohort() {
  const router = useRouter();
  const packages = useQuery({ queryKey: ['staff', 'packages'], queryFn: () => api<PackageView[]>('/staff/packages') });
  if (!packages.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <PageHeader title="New cohort" subtitle="Starts as a draft. Publish it once nothing is left to fix." />
      <CohortForm
        packages={packages.data}
        submitLabel="Create draft"
        onSubmit={async (body) => {
          const created = await api<CohortAdminView>('/staff/cohorts', { method: 'POST', body });
          router.push(`/staff/cohorts/${created.id}`);
        }}
      />
    </>
  );
}
