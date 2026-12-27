'use client';

import type { TwoPersonApprovalView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { AdminDecisionsTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';

export default function AdminApprovalsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'for_you' | 'started'>('for_you');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'admin', 'approvals'],
    queryFn: () => api<TwoPersonApprovalView[]>('/staff/admin/approvals'),
  });

  const decide = useMutation({
    mutationFn: (decision: 'APPROVE' | 'RETURN') =>
      api<TwoPersonApprovalView>(`/staff/admin/approvals/${active!.id}/decide`, {
        method: 'POST',
        body: { decision, note: note.trim() || undefined, checked: true },
      }),
    onSuccess: () => {
      setErr(undefined);
      setChecked(false);
      setNote('');
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'approvals'] });
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'home'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  const rows = query.data ?? [];
  const forYou = useMemo(() => rows.filter((r) => r.status === 'WAITING' && r.requestedById !== me.data?.id), [rows, me.data?.id]);
  const startedByYou = useMemo(() => rows.filter((r) => r.requestedById === me.data?.id), [rows, me.data?.id]);
  const visible = tab === 'for_you' ? forYou : startedByYou;
  const active = visible.find((r) => r.id === selectedId) ?? visible[0];

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Approvals">
        One person starts it and a different person approves it. Nobody can do both.
      </PageHead>

      <AdminDecisionsTabs />

      <div className="tp-two" style={{ '--l': '1fr', '--r': '1.25fr' } as React.CSSProperties}>
        <Panel>
          <div className="tp-pills" role="group" aria-label="Filter approvals">
            <button type="button" aria-pressed={tab === 'for_you'} onClick={() => setTab('for_you')}>
              For you {forYou.length}
            </button>
            <button type="button" aria-pressed={tab === 'started'} onClick={() => setTab('started')}>
              Started by you {startedByYou.length}
            </button>
          </div>

          {visible.length === 0 ? (
            <p className="tp-soft">Nothing in this queue right now.</p>
          ) : (
            <div className="tp-list">
              {visible.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={r.id === active?.id ? 'tp-item tp-hot text-left' : 'tp-item text-left'}
                  onClick={() => {
                    setSelectedId(r.id);
                    setChecked(false);
                    setNote('');
                    setErr(undefined);
                  }}
                >
                  <div>
                    <strong>{r.title}</strong>
                    <p className="tp-soft">
                      Started by {r.requestedByName} · {formatDate(r.createdAt)}
                    </p>
                  </div>
                  <Tag tone={r.status === 'APPROVED' ? 'good' : r.status === 'WAITING' ? 'warn' : undefined}>{r.status.toLowerCase()}</Tag>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          {active ? (
            <Panel title={active.title}>
              <p>{active.summary}</p>
              <p className="tp-soft">
                Started by <strong>{active.requestedByName}</strong> on {formatDate(active.createdAt)}.
              </p>

              {active.canApprove ? (
                <>
                  <label className="tp-check">
                    <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                    <span>I’ve checked the supporting records and confirm this is right.</span>
                  </label>

                  <div className="flex flex-col gap-2">
                    <label htmlFor="app-note">Note (recorded in the audit log)</label>
                    <textarea id="app-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for approve, required if sending back…" />
                  </div>

                  {err && <p className="tp-error">{err}</p>}

                  <div className="tp-row">
                    <button type="button" className="tp-b" disabled={!checked || decide.isPending} onClick={() => decide.mutate('APPROVE')}>
                      {decide.isPending ? 'Saving…' : 'Approve'}
                    </button>
                    <button type="button" className="tp-b tp-pale" disabled={!checked || decide.isPending} onClick={() => decide.mutate('RETURN')}>
                      Send it back
                    </button>
                  </div>
                </>
              ) : (
                <p className="tp-soft">
                  {active.status === 'WAITING'
                    ? 'Waiting for a second super admin to review and approve.'
                    : `${active.status === 'APPROVED' ? 'Approved' : 'Returned'} by ${active.approvedByName ?? 'Super admin'}${active.note ? `: ${active.note}` : ''}.`}
                </p>
              )}
            </Panel>
          ) : null}

          <Panel title="What needs two people">
            <ul className="tp-dots">
              <li>Refunds above the approval threshold.</li>
              <li>Offline payments recorded by hand.</li>
              <li>Changing a batch’s final payment date.</li>
              <li>Publishing new traveller or operator terms.</li>
              <li>Cancelling a live departure or changing an operator bank account.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
