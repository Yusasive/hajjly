'use client';

import { formatMoney, type PackageView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { linkButton, PageHeader, Table } from '@/components/console/shell';
import { api } from '@/lib/api';

export default function OperatorPackages() {
  const packages = useQuery({ queryKey: ['operator', 'packages'], queryFn: () => api<PackageView[]>('/operator/packages') });
  return (
    <>
      <PageHeader title="Packages" subtitle="A package is what travellers get: inclusions, price, terms and refund rules." action={<Link href="/operator/packages/new" className={linkButton}>New package</Link>} />
      <Table head={['Package', 'Price', 'Version', '']} empty={packages.data?.length === 0}>
        {packages.data?.map((p) => (
          <tr key={p.id}>
            <td className="px-4 py-3 font-medium">{p.name}{p.locked && <span className="ml-2 text-xs text-ink/50">(in use, locked)</span>}</td>
            <td className="px-4 py-3">{formatMoney({ amountMinor: p.priceMinor, currency: p.currency })}</td>
            <td className="px-4 py-3">v{p.version}</td>
            <td className="px-4 py-3 text-right"><Link href={`/operator/packages/${p.id}`} className="font-medium text-pine">{p.locked ? 'View' : 'Edit'}</Link></td>
          </tr>
        ))}
      </Table>
    </>
  );
}
