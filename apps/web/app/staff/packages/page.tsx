'use client';

import { formatMoney, type PackageView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { PageHeader, Table } from '@/components/console/shell';
import { api } from '@/lib/api';

export default function StaffPackages() {
  const packages = useQuery({ queryKey: ['staff', 'packages'], queryFn: () => api<PackageView[]>('/staff/packages') });
  const m = (p: PackageView, v: string) => formatMoney({ amountMinor: v, currency: p.currency });
  return (
    <>
      <PageHeader title="Packages" subtitle="Operators write packages. Admins set the Hajjly service fee." />
      <Table head={['Package', 'Operator', 'Price', 'Service fee', '']} empty={packages.data?.length === 0}>
        {packages.data?.map((p) => (
          <tr key={p.id}>
            <td className="px-4 py-3 font-medium">{p.name} <span className="text-xs text-ink/50">v{p.version}</span></td>
            <td className="px-4 py-3">{p.operatorName}</td>
            <td className="px-4 py-3">{m(p, p.priceMinor)}</td>
            <td className="px-4 py-3">{p.serviceFeeMinor === '0' ? <span className="text-clay">Not set</span> : m(p, p.serviceFeeMinor)}</td>
            <td className="px-4 py-3 text-right"><Link href={`/staff/packages/${p.id}`} className="font-medium text-pine">Open</Link></td>
          </tr>
        ))}
      </Table>
    </>
  );
}
