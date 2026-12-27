'use client';

import type { AdminAuditPage, AuditCategory } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const FILTERS: { key: AuditCategory | 'ALL'; label: string }[] = [
  { key: 'ALL', label: 'Everything' },
  { key: 'PRIVATE', label: 'Private things opened' },
  { key: 'MONEY', label: 'Money' },
  { key: 'TRIPS', label: 'Trips and people' },
  { key: 'SETTINGS', label: 'Settings' },
  { key: 'SIGN_INS', label: 'Sign-ins' },
];

export default function AdminAuditLogPage() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<AuditCategory | 'ALL'>('ALL');

  const query = useQuery({
    queryKey: ['staff', 'admin', 'audit', q, cat],
    queryFn: () => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (cat !== 'ALL') params.set('category', cat);
      const qs = params.toString();
      return api<AdminAuditPage>(`/staff/admin/audit${qs ? `?${qs}` : ''}`);
    },
  });

  return (
    <div className="tp-page">
      <PageHead title="Audit log">
        Append-only record of every important action across staff, operators, travellers and automated jobs. Nobody can edit or delete this list.
      </PageHead>

      <Panel>
        <div className="flex flex-col gap-3">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search action, entity type or ID…" aria-label="Search audit log" />
          <div className="tp-pills" role="group" aria-label="Filter audit log">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" aria-pressed={cat === f.key} onClick={() => setCat(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {query.isLoading ? (
          <Loading />
        ) : !query.data || query.data.entries.length === 0 ? (
          <p className="tp-soft">No matching audit entries.</p>
        ) : (
          <div className="tp-table-wrap">
            <table className="tp-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Category</th>
                  <th>What</th>
                </tr>
              </thead>
              <tbody>
                {query.data.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{formatDate(e.when)}</td>
                    <td className="font-medium">{e.who}</td>
                    <td>
                      <Tag tone={e.category === 'PRIVATE' ? 'warn' : undefined}>{e.category.toLowerCase()}</Tag>
                    </td>
                    <td>{e.what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
