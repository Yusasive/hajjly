'use client';

import type { PackageView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function OperatorPackagesPage() {
  const packages = useQuery({
    queryKey: ['operator', 'packages'],
    queryFn: () => api<PackageView[]>('/operator/packages'),
  });

  if (packages.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <div className="tp-row justify-between items-start">
        <PageHead title="Packages">
          Hotels, price, what’s included and refund terms, saved so you can reuse them on any departure.
        </PageHead>
        <Link href="/operator/packages/new" className="tp-b">
          New package
        </Link>
      </div>

      <Panel>
        {!packages.data || packages.data.length === 0 ? (
          <p className="tp-soft">No packages yet. Create your first reusable package.</p>
        ) : (
          <div className="tp-list">
            {packages.data.map((p) => (
              <div key={p.id} className="tp-item">
                <div>
                  <strong>{p.name}</strong>
                  <p className="tp-soft">
                    {formatMoney({ amountMinor: p.priceMinor, currency: p.currency })} · v{p.version}
                    {p.madinahHotel || p.makkahHotel ? ` · ${[p.madinahHotel, p.makkahHotel].filter(Boolean).join(' / ')}` : ''}
                  </p>
                </div>
                <div className="tp-row">
                  {p.locked && <Tag>In use</Tag>}
                  <Link href={`/operator/packages/${p.id}`} className="tp-link">
                    {p.locked ? 'View' : 'Edit'}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
