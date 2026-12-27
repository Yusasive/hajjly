'use client';

import type { ActiveSessionView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AgentProfileTabs } from '@/components/agent/ui';
import { TwoStep } from '@/components/traveller/two-step';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { meQueryKey, useMe } from '@/lib/session';

export default function StaffProfileSecurityPage() {
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const [err, setErr] = useState<string>();

  const sessions = useQuery({ queryKey: ['me', 'sessions'], queryFn: () => api<ActiveSessionView[]>('/me/sessions') });

  const revoke = useMutation({
    mutationFn: (familyId: string) => api(`/me/sessions/${familyId}/revoke`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['me', 'sessions'] }),
    onError: (e) => setErr(errorText(e)),
  });

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.setQueryData(meQueryKey, null);
    router.replace('/auth');
  };

  return (
    <div className="tp-page">
      <PageHead title="Security">
        Two-step sign-in and active devices for your Hajjly agent account.
      </PageHead>

      <AgentProfileTabs />

      {err && <p className="tp-error">{err}</p>}

      <div className="tp-two">
        <div className="flex flex-col gap-6">
          <TwoStep required />

          <Panel title="Working safely">
            <ul className="tp-dots">
              <li>Lock your screen whenever you step away from your desk.</li>
              <li>Never download traveller passports to a shared computer.</li>
              <li>Report any suspicious email or request immediately.</li>
            </ul>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="How you sign in">
            <p className="tp-soft">
              You sign in with a one-time six-digit email code to <strong>{me.data?.email}</strong> plus your authenticator app.
            </p>
          </Panel>

          <Panel title="Where you’re signed in">
            {sessions.isLoading ? (
              <Loading />
            ) : !sessions.data || sessions.data.length === 0 ? (
              <p className="tp-soft">Only this device is signed in.</p>
            ) : (
              <div className="tp-list">
                {sessions.data.map((s) => (
                  <div key={s.familyId} className="tp-item">
                    <div>
                      <strong>{s.userAgent?.slice(0, 48) || 'Browser session'}</strong>
                      <p className="tp-soft">{s.current ? 'Using it now' : `Last used ${formatDate(s.lastActiveAt)}`}</p>
                    </div>
                    {!s.current && (
                      <button type="button" className="tp-link" disabled={revoke.isPending} onClick={() => revoke.mutate(s.familyId)}>
                        Sign out
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="tp-link" onClick={() => void logout()}>
              Sign out here
            </button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
