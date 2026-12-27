'use client';

import type { CohortTypeConfig } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AdminTripsTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

export default function AdminCohortTypesPage() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<CohortTypeConfig | null>(null);
  const [selected, setSelected] = useState<string>('');

  const query = useQuery({
    queryKey: ['staff', 'admin', 'cohort-types'],
    queryFn: () => api<CohortTypeConfig>('/staff/admin/cohort-types'),
  });

  useEffect(() => {
    if (query.data && !draft) {
      setDraft(query.data);
      setSelected(query.data.types[0]?.key ?? '');
    }
  }, [query.data, draft]);

  const save = useMutation({
    mutationFn: (next: CohortTypeConfig) => api<CohortTypeConfig>('/staff/admin/cohort-types', { method: 'PUT', body: next }),
    onSuccess: (saved) => {
      setDraft(saved);
      qc.setQueryData(['staff', 'admin', 'cohort-types'], saved);
      toast.success('Cohort types saved.');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading || !draft) return <Loading />;
  const activeIdx = Math.max(0, draft.types.findIndex((c) => c.key === selected));
  const active = draft.types[activeIdx]!;

  const patchActive = (patch: Partial<typeof active>) => {
    const next = [...draft.types];
    next[activeIdx] = { ...active, ...patch };
    setDraft({ types: next });
  };

  return (
    <div className="tp-page">
      <PageHead title="Cohorts">
        Define the peer communities Hajjly runs departures for.
      </PageHead>

      <AdminTripsTabs />

      <div className="tp-pills" role="group" aria-label="Community cohorts">
        {draft.types.map((c) => (
          <button key={c.key} type="button" aria-pressed={c.key === active.key} onClick={() => setSelected(c.key)}>
            {c.name}
          </button>
        ))}
      </div>

      <div className="tp-two">
        <Panel title={`Edit ${active.name}`}>
          <div className="flex flex-col gap-2">
            <label htmlFor="ct-name">Name</label>
            <input id="ct-name" value={active.name} onChange={(e) => patchActive({ name: e.target.value })} />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="ct-who">Who’s it for?</label>
            <textarea id="ct-who" rows={3} value={active.summary} onChange={(e) => patchActive({ summary: e.target.value })} />
          </div>
          <label className="tp-row">
            <input
              type="checkbox"
              checked={active.applicationRequired}
              onChange={(e) => patchActive({ applicationRequired: e.target.checked })}
            />
            <span>People have to apply (agents review within 5 working days)</span>
          </label>
          <button type="button" className="tp-b" disabled={save.isPending} onClick={() => save.mutate(draft)}>
            {save.isPending ? 'Saving…' : 'Save cohort types'}
          </button>
        </Panel>

        <Panel title="Photos and fairness">
          <ul className="tp-dots">
            <li>Use real, modest photos from verified trips — never AI-generated faces.</li>
            <li>Applications check community fit only — never age, gender, or background.</li>
            <li>Stopping a cohort hides it from future batches without affecting current travellers.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
