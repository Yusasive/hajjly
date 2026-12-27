'use client';

import type { AgentActivityKind, AgentActivityPage } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AgentProfileTabs } from '@/components/agent/ui';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const FILTERS: { key: AgentActivityKind | 'ALL'; label: string }[] = [
  { key: 'ALL', label: 'Everything' },
  { key: 'APPLICATIONS', label: 'Applications' },
  { key: 'PAPERS', label: 'Papers' },
  { key: 'MESSAGES', label: 'Messages' },
  { key: 'SUPPORT_NEEDS', label: 'Support needs' },
  { key: 'SIGN_INS', label: 'Sign-ins' },
];

export default function StaffProfileActivityPage() {
  const [kind, setKind] = useState<AgentActivityKind | 'ALL'>('ALL');
  const query = useQuery({
    queryKey: ['staff', 'agent', 'activity', kind],
    queryFn: () => api<AgentActivityPage>(kind === 'ALL' ? '/staff/agent/activity' : `/staff/agent/activity?kind=${kind}`),
  });

  return (
    <div className="tp-page">
      <PageHead title="Activity">
        Every important action on your account. Nobody can edit or delete this list.
      </PageHead>

      <AgentProfileTabs />

      <Panel>
        <div className="tp-pills" role="group" aria-label="Filter activity">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={kind === f.key} onClick={() => setKind(f.key)}>
              {f.label}
            </button>
          ))}
        </div>

        {query.isLoading ? (
          <Loading />
        ) : !query.data || query.data.entries.length === 0 ? (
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
                {query.data.entries.map((e) => (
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
