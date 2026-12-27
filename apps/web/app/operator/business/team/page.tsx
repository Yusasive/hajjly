'use client';

import type { OperatorBusinessView, OperatorTeamRole } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BusinessTabs } from '@/components/operator/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

const ROLE_INFO: Record<OperatorTeamRole, { label: string; desc: string }> = {
  OWNER: { label: 'Owner', desc: 'Full access to departures, travellers, payouts, business details and team management.' },
  OPERATIONS: { label: 'Operations', desc: 'Manage departures, visas, rooms, support needs, trip day and messages. Cannot change bank details.' },
  FINANCE: { label: 'Finance', desc: 'View payouts, cancellation costs and activity logs. Cannot open traveller passports.' },
};

export default function OperatorTeamPage() {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OperatorTeamRole>('OPERATIONS');
  const [ok, setOk] = useState<string>();

  const query = useQuery({
    queryKey: ['operator', 'business'],
    queryFn: () => api<OperatorBusinessView>('/operator/business'),
  });

  const invite = useMutation({
    mutationFn: () => api<OperatorBusinessView>('/operator/team', { method: 'POST', body: { email, operatorRole: role } }),
    onSuccess: (updated) => {
      setOk(`Invite sent to ${email}.`);
      setEmail('');
      qc.setQueryData(['operator', 'business'], updated);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const remove = useMutation({
    mutationFn: (userId: string) => api<OperatorBusinessView>(`/operator/team/${userId}`, { method: 'DELETE' }),
    onSuccess: (updated) => {
      qc.setQueryData(['operator', 'business'], updated);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  if (!query.data) return <p className="tp-soft">Could not load your team.</p>;

  const b = query.data;

  return (
    <div className="tp-page">
      <PageHead title={b.name}>
        Everyone who can sign in for {b.name}.
      </PageHead>

      <BusinessTabs />

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <Panel title="Your team">
          <div className="tp-list">
            {b.team.map((m) => (
              <div key={m.id} className="tp-item">
                <div>
                  <strong>{m.name}</strong>
                  <p className="tp-soft">
                    {m.email}
                    {m.lastActiveAt ? ` · Last sign-in ${formatDate(m.lastActiveAt)}` : ' · Invited'}
                  </p>
                </div>
                <div className="tp-row">
                  <Tag>{ROLE_INFO[m.operatorRole]?.label ?? m.operatorRole}</Tag>
                  {!m.isCurrentUser && m.operatorRole !== 'OWNER' && (
                    <button type="button" className="tp-link" disabled={remove.isPending} onClick={() => remove.mutate(m.id)}>
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Invite someone">
          <div className="flex flex-col gap-2">
            <label htmlFor="invite-email">Work email</label>
            <input id="invite-email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setOk(undefined); }} placeholder="colleague@agency.com" />
          </div>

          <div className="flex flex-col gap-2">
            <label>Role</label>
            <div className="tp-pills" role="group" aria-label="Team role">
              {(['OWNER', 'OPERATIONS', 'FINANCE'] as const).map((r) => (
                <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>
                  {ROLE_INFO[r].label}
                </button>
              ))}
            </div>
            <p className="tp-soft">{ROLE_INFO[role].desc}</p>
          </div>

          {ok && <p className="font-medium text-[#0b3c49]">{ok}</p>}

          <button type="button" className="tp-b w-full" disabled={!email.trim() || invite.isPending} onClick={() => invite.mutate()}>
            {invite.isPending ? 'Sending…' : 'Send invite'}
          </button>

          <p className="tp-soft">Everyone on your team sets up two-step sign-in on their first login.</p>
        </Panel>
      </div>
    </div>
  );
}
