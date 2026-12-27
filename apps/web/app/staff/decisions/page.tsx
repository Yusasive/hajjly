'use client';

import type { AdminEscalationView, TimeRequestView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { AdminDecisionsTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate, naira } from '@/lib/format';
import { toast } from '@/lib/toast';

export default function AdminDecisionsPage() {
  const qc = useQueryClient();
  const timeReqs = useQuery({ queryKey: ['staff', 'time-requests'], queryFn: () => api<TimeRequestView[]>('/staff/time-requests') });
  const escalations = useQuery({ queryKey: ['staff', 'escalations'], queryFn: () => api<AdminEscalationView[]>('/staff/escalations') });

  const decideEscalation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'DECLINED' }) =>
      api(`/staff/admin/escalations/${id}/decide`, { method: 'POST', body: { decision } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff', 'escalations'] });
      toast.success('Escalation updated.');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (timeReqs.isLoading || escalations.isLoading) return <Loading />;

  const pendingTime = (timeReqs.data ?? []).filter((t) => t.status === 'PENDING');
  const waitingEsc = (escalations.data ?? []).filter((e) => e.status === 'WAITING');

  return (
    <div className="tp-page">
      <PageHead title="Decisions">
        Requests from agents and travellers that need an admin’s yes or no.
      </PageHead>

      <AdminDecisionsTabs />

      <div className="tp-two">
        <Panel title={`Extra time to pay (${pendingTime.length})`}>
          {pendingTime.length === 0 ? (
            <p className="tp-soft">No extra-time requests waiting right now.</p>
          ) : (
            <div className="tp-list">
              {pendingTime.map((r) => (
                <div key={r.id} className="tp-item tp-hot">
                  <div>
                    <strong>
                      {r.traveller.name} · {naira(r.amount)}
                    </strong>
                    <p className="tp-soft">
                      {r.cohortTitle} · Wants until {formatDate(r.payBy)}
                    </p>
                  </div>
                  <Link href="/staff/time-requests" className="tp-link">
                    Decide
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title={`Sent by agents (${waitingEsc.length})`}>
          {waitingEsc.length === 0 ? (
            <p className="tp-soft">No agent escalations waiting right now.</p>
          ) : (
            <div className="tp-list">
              {waitingEsc.map((e) => (
                <div key={e.id} className={e.urgent ? 'tp-item tp-hot' : 'tp-item'}>
                  <div>
                    <strong>
                      {e.travellerName ? `${e.travellerName} · ` : ''}
                      {e.kind.toLowerCase().replaceAll('_', ' ')}
                    </strong>
                    <p className="tp-soft">{e.reason}</p>
                  </div>
                  <div className="tp-row">
                    {e.urgent && <Tag tone="warn">Urgent</Tag>}
                    <button
                      type="button"
                      className="tp-b tp-dark"
                      disabled={decideEscalation.isPending}
                      onClick={() => decideEscalation.mutate({ id: e.id, decision: 'APPROVED' })}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="tp-b tp-ghost"
                      disabled={decideEscalation.isPending}
                      onClick={() => decideEscalation.mutate({ id: e.id, decision: 'DECLINED' })}
                    >
                      Decline
                    </button>
                    {e.bookingId && (
                      <Link href={`/staff/bookings/${e.bookingId}`} className="tp-link">
                        Open booking
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
