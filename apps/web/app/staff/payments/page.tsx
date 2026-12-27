'use client';

import type { AdminPaymentRow } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AdminMoneyTabs } from '@/components/admin/ui';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type Filter = 'ALL' | 'SUCCESS' | 'FAILED' | 'OFFLINE';

export default function AdminPaymentsPage() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');

  const query = useQuery({
    queryKey: ['staff', 'admin', 'payments'],
    queryFn: () => api<AdminPaymentRow[]>('/staff/admin/payments'),
  });

  const rows = query.data ?? [];
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'SUCCESS' && r.status !== 'SUCCESS') return false;
      if (filter === 'FAILED' && r.status !== 'FAILED' && r.status !== 'ABANDONED') return false;
      if (filter === 'OFFLINE' && r.method !== 'OFFLINE_TRANSFER') return false;
      if (!term) return true;
      return (
        r.travellerName.toLowerCase().includes(term) ||
        r.reference.toLowerCase().includes(term) ||
        (r.receiptNumber?.toLowerCase().includes(term) ?? false)
      );
    });
  }, [rows, q, filter]);

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Payments">
        Every card payment, bank transfer and offline receipt recorded across Hajjly.
      </PageHead>

      <AdminMoneyTabs />

      <Panel>
        <div className="flex flex-col gap-3">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search traveller, booking or receipt number…" aria-label="Search payments" />
          <div className="tp-pills" role="group" aria-label="Filter payments">
            <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>
              All {rows.length}
            </button>
            <button type="button" aria-pressed={filter === 'SUCCESS'} onClick={() => setFilter('SUCCESS')}>
              Paid
            </button>
            <button type="button" aria-pressed={filter === 'FAILED'} onClick={() => setFilter('FAILED')}>
              Didn’t go through
            </button>
            <button type="button" aria-pressed={filter === 'OFFLINE'} onClick={() => setFilter('OFFLINE')}>
              Offline
            </button>
          </div>
        </div>

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Traveller</th>
                <th>Trip</th>
                <th>When</th>
                <th>How</th>
                <th>Amount</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="tp-soft">
                    No payments match this filter.
                  </td>
                </tr>
              ) : (
                visible.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/staff/bookings/${p.bookingId}`} className="tp-link">
                        {p.travellerName}
                      </Link>
                      <div className="tp-soft text-[13px]">{p.receiptNumber ?? p.reference}</div>
                    </td>
                    <td>{p.cohortTitle}</td>
                    <td>{formatDate(p.createdAt)}</td>
                    <td>{p.method === 'OFFLINE_TRANSFER' ? 'Offline transfer' : 'Paystack'}</td>
                    <td className="font-medium">{formatMoney({ amountMinor: p.amountMinor, currency: p.currency })}</td>
                    <td>
                      <Tag tone={p.status === 'SUCCESS' ? 'good' : p.status === 'FAILED' ? 'warn' : undefined}>
                        {p.status === 'SUCCESS' ? 'Paid' : p.status.toLowerCase()}
                      </Tag>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
