'use client';

import type { PackageView } from '@hajjly/shared';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/console/shell';
import { PackageForm } from '@/components/forms/package-form';
import { api } from '@/lib/api';

export default function NewPackage() {
  const router = useRouter();
  return (
    <>
      <PageHeader title="New package" subtitle="Hajjly adds its service fee as a separate line, so enter your own price only." />
      <PackageForm
        submitLabel="Create package"
        onSubmit={async (body) => {
          const created = await api<PackageView>('/operator/packages', { method: 'POST', body });
          router.push(`/operator/packages/${created.id}`);
        }}
      />
    </>
  );
}
