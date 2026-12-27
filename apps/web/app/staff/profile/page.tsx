'use client';

import type { AgentProfileView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AgentProfileTabs } from '@/components/agent/ui';
import { Avatar } from '@/components/traveller/avatar';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';

export default function StaffProfileDetailsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['staff', 'agent', 'profile'],
    queryFn: () => api<AgentProfileView>('/staff/agent/profile'),
  });

  const [firstName, setFirstName] = useState('');
  const [languages, setLanguages] = useState('');
  const [workingHours, setWorkingHours] = useState('');
  const [coverAgentId, setCoverAgentId] = useState('');
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string>();

  useEffect(() => {
    if (query.data) {
      setFirstName(query.data.firstName ?? '');
      setLanguages(query.data.staffLanguages.join(', '));
      setWorkingHours(query.data.workingHours ?? '');
      setCoverAgentId(query.data.coverAgentId ?? '');
    }
  }, [query.data]);

  const save = useMutation({
    mutationFn: () =>
      api<AgentProfileView>('/staff/agent/profile', {
        method: 'PATCH',
        body: {
          firstName: firstName.trim() || undefined,
          staffLanguages: languages
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          workingHours,
          coverAgentId: coverAgentId || null,
        },
      }),
    onSuccess: (updated) => {
      setErr(undefined);
      setSaved(true);
      qc.setQueryData(['staff', 'agent', 'profile'], updated);
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const p = query.data;
  if (!p) return <p className="tp-soft">Could not load your profile.</p>;

  const fullName = [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email || 'Hajjly agent';

  return (
    <div className="tp-page">
      <PageHead title={fullName}>
        Your profile, working hours and cover handover.
      </PageHead>

      <AgentProfileTabs />

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          {me.data && (
            <Panel>
              <div className="tp-row">
                <Avatar user={me.data} />
                <div>
                  <strong>{fullName}</strong>
                  <p className="tp-soft">{p.email}</p>
                </div>
              </div>
            </Panel>
          )}

          <Panel title="About you">
            <div className="flex flex-col gap-2">
              <label htmlFor="ag-fname">First name</label>
              <input id="ag-fname" value={firstName} onChange={(e) => { setFirstName(e.target.value); setSaved(false); }} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="ag-langs">Languages you can help in (comma-separated)</label>
              <input id="ag-langs" value={languages} onChange={(e) => { setLanguages(e.target.value); setSaved(false); }} placeholder="English, Hausa, Yorùbá" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="ag-hours">Working hours</label>
              <input id="ag-hours" value={workingHours} onChange={(e) => { setWorkingHours(e.target.value); setSaved(false); }} placeholder="Mon–Fri, 9:00–17:00 WAT" />
            </div>
            {err && <p className="tp-error">{err}</p>}
            {saved && <p className="font-medium text-[#0b3c49]">Changes saved.</p>}
            <button type="button" className="tp-b tp-dark" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="What you can do">
            <p className="tp-soft">
              As a Hajjly agent, you review applications, verify documents, answer traveller messages, coordinate visas and handle urgent cases. Only admins can issue refunds, change payment dates or edit published departures.
            </p>
          </Panel>

          <Panel title="Going away?">
            <p className="tp-soft">Choose a teammate to cover your open threads and urgent tasks while you’re away.</p>
            <div className="flex flex-col gap-2">
              <label htmlFor="ag-cover">Who’s covering?</label>
              <select id="ag-cover" value={coverAgentId} onChange={(e) => setCoverAgentId(e.target.value)}>
                <option value="">Nobody (I’m working)</option>
                {p.colleagues.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="tp-b tp-pale" disabled={save.isPending} onClick={() => save.mutate()}>
              Hand over my work
            </button>
          </Panel>

          <Panel title="First-day guide">
            <p className="tp-soft">Revisit the onboarding checklist and private practice questions any time.</p>
            <Link href="/staff/welcome" className="tp-link">
              Open it
            </Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
