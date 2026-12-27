'use client';

import type { OperatorActivityKind, OperatorActivityPage, OperatorBusinessView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { BusinessTabs } from '@/components/operator/ui';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const FILTERS: { key: OperatorActivityKind | 'ALL'; label: string }[] = [
  { key: 'ALL', label: 'Everything' },
  { key: 'PAPERS', label: 'Papers opened' },
  { key: 'VISAS', label: 'Visas' },
  { key: 'TRIPS', label: 'Trips and packages' },
  { key: 'SIGN_INS', label: 'Sign-ins' },
];

export default function OperatorActivityPage() {
  const [kind, setKind] = useState<OperatorActivityKind | 'ALL'>('ALL');
  const business = useQuery({ queryKey: ['operator', 'business'], queryFn: () => api<OperatorBusinessView>('/operator/business') });
  const activity = useQuery({
    queryKey: ['operator', 'activity', kind],
    queryFn: () => api<OperatorActivityPage>(kind === 'ALL' ? '/operator/activity' : `/operator/activity?kind=${kind}`),
  });

  return (
    <div className="tp-page">
      <PageHead title={business.data?.name ?? 'Activity'}>
        Every important action by your team. Nobody can edit or delete this list.
      </PageHead>

      <BusinessTabs />

      <Panel>
        <div className="tp-pills" role="group" aria-label="Filter activity">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={kind === f.key} onClick={() => setKind(f.key)}>
              {f.label}
            </button>
          ))}
        </div>

        {activity.isLoading ? (
          <Loading />
        ) : !activity.data || activity.data.entries.length === 0 ? (
          <p className="tp-soft">No activity recorded in this category yet.</p>
        ) : (
          <div className="tp-table-wrap">
            <table className="tp-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>What</th>
                </tr>
              </thead>
              <tbody>
                {activity.data.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{formatDate(e.when)}</td>
                    <td className="font-medium">{e.who}</td>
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
