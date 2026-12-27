'use client';

import type { ActiveSessionView, OperatorBusinessView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BusinessTabs } from '@/components/operator/ui';
import { TwoStep } from '@/components/traveller/two-step';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { meQueryKey, useMe } from '@/lib/session';
import { toast } from '@/lib/toast';

export default function OperatorSecurityPage() {
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();

  const business = useQuery({ queryKey: ['operator', 'business'], queryFn: () => api<OperatorBusinessView>('/operator/business') });
  const sessions = useQuery({ queryKey: ['me', 'sessions'], queryFn: () => api<ActiveSessionView[]>('/me/sessions') });

  const revoke = useMutation({
    mutationFn: (id: string) => api(`/me/sessions/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['me', 'sessions'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.setQueryData(meQueryKey, null);
    router.replace('/auth');
  };

  if (business.isLoading) return <Loading />;
  const b = business.data;
  const allMfa = b ? b.team.every((t) => t.mfaEnrolled) : false;

  return (
    <div className="tp-page">
      <PageHead title={b?.name ?? 'Security'}>
        Two-step sign-in and active devices for your account.
      </PageHead>

      <BusinessTabs />


      <div className="tp-two">
        <div className="flex flex-col gap-6">
          <TwoStep required />

          <Panel title="Your team">
            <p className="tp-soft">
              {b
                ? allMfa
                  ? `All ${b.team.length} people on your team have two-step sign-in turned on.`
                  : `${b.team.filter((t) => t.mfaEnrolled).length} of ${b.team.length} people have two-step sign-in turned on.`
                : 'Check team two-step status.'}
            </p>
            <Link href="/operator/business/team" className="tp-link">
              Go to Team
            </Link>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="How you sign in">
            <p className="tp-soft">
              You sign in with a one-time six-digit email code to <strong>{me.data?.email}</strong> followed by your authenticator app. There is no password to steal.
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
                      <p className="tp-soft">
                        {s.current ? 'Using it now' : `Last used ${formatDate(s.lastActiveAt)}`}
                      </p>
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
