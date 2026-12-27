'use client';

import type { PackageView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { OperatorPackageEditor } from '@/components/operator/package-editor';
import { Loading } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function OperatorEditPackagePage() {
  const { id } = useParams<{ id: string }>();
  const pkg = useQuery({ queryKey: ['operator', 'package', id], queryFn: () => api<PackageView>(`/operator/packages/${id}`) });

  if (pkg.isLoading) return <Loading />;
  if (!pkg.data) return <p className="tp-soft">Package not found.</p>;
  return <OperatorPackageEditor initial={pkg.data} />;
}
