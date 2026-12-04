'use client';

import type { PackageView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/console/shell';
import { PackageForm } from '@/components/forms/package-form';
import { api } from '@/lib/api';

export default function EditPackage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const pkg = useQuery({ queryKey: ['operator', 'package', id], queryFn: () => api<PackageView>(`/operator/packages/${id}`) });
  if (!pkg.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <PageHeader title={pkg.data.name} subtitle={`Version ${pkg.data.version}`} />
      {pkg.data.locked && <div className="mb-6"><Notice>A published cohort uses this package, so it is locked. Contact Hajjly to change it.</Notice></div>}
      <PackageForm
        key={pkg.data.version}
        initial={pkg.data}
        readOnly={pkg.data.locked}
        submitLabel="Save changes"
        onSubmit={async (body) => {
          const updated = await api<PackageView>(`/operator/packages/${id}`, { method: 'PATCH', body });
          queryClient.setQueryData(['operator', 'package', id], updated);
        }}
      />
    </>
  );
}
