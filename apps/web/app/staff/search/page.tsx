'use client';

import type { AgentSearchHit } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';

type Scope = 'ALL' | 'TRAVELLERS' | 'APPLICANTS';

export default function StaffSearchPage() {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<Scope>('ALL');

  const query = useQuery({
    queryKey: ['staff', 'agent', 'search', q, scope],
    queryFn: () => api<AgentSearchHit[]>(`/staff/agent/search?scope=${scope}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`),
  });

  const hits = query.data ?? [];

  return (
    <div className="tp-page">
      <PageHead title="Find someone">
        Search people in your cohorts and people who have written to Hajjly.
      </PageHead>

      <Panel>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="ag-search">Name, email or booking number</label>
            <input id="ag-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Saheed, HJL-2027, or email@example.com" />
          </div>

          <div className="tp-pills" role="group" aria-label="Filter search">
            <button type="button" aria-pressed={scope === 'ALL'} onClick={() => setScope('ALL')}>
              Everyone
            </button>
            <button type="button" aria-pressed={scope === 'TRAVELLERS'} onClick={() => setScope('TRAVELLERS')}>
              Travellers
            </button>
            <button type="button" aria-pressed={scope === 'APPLICANTS'} onClick={() => setScope('APPLICANTS')}>
              Applicants
            </button>
          </div>
        </div>
      </Panel>

      <Panel title={q.trim() ? `Matches (${hits.length})` : 'People you opened lately'}>
        {query.isLoading ? (
          <Loading />
        ) : hits.length === 0 ? (
          <p className="tp-soft">No matching travellers or applicants found.</p>
        ) : (
          <div className="tp-list">
            {hits.map((h) => (
              <Link key={`${h.kind}-${h.id}`} href={h.href} className="tp-item">
                <div>
                  <strong>{h.name}</strong>
                  <p className="tp-soft">
                    {h.cohortTitle}
                    {h.reference ? ` · ${h.reference}` : ' · Application'}
                  </p>
                </div>
                <Tag>{h.stage.toLowerCase().replaceAll('_', ' ')}</Tag>
              </Link>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
