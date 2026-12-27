'use client';

import type { AdminPayoutsView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminMoneyTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function AdminPayoutsPage() {
  const qc = useQueryClient();
  const [operatorId, setOperatorId] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'admin', 'payouts'],
    queryFn: () => api<AdminPayoutsView>('/staff/admin/payouts'),
  });

  const togglePause = useMutation({
    mutationFn: ({ id, paused, note }: { id: string; paused: boolean; note?: string }) =>
      api<AdminPayoutsView>(`/staff/admin/operators/${id}/pause-payouts`, { method: 'POST', body: { paused, reason: note } }),
    onSuccess: (updated) => {
      setErr(undefined);
      setReason('');
      qc.setQueryData(['staff', 'admin', 'payouts'], updated);
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const data = query.data;
  if (!data) return <p className="tp-soft">Could not load operator payouts.</p>;

  const chosenOp = operatorId || data.operators[0]?.operatorId || '';

  return (
    <div className="tp-page">
      <PageHead title="Payouts">
        Settlement status for each licensed operator. Hajjly never holds traveller funds.
      </PageHead>

      <AdminMoneyTabs />

      <section className="tp-card hb-harbour">
        <small className="text-[#d5e1e4]">Currently held by payment partner (instalments in progress)</small>
        <strong className="tp-big text-[#fcfdfd]">
          {formatMoney({ amountMinor: data.heldByPartnerMinor, currency: data.currency })}
        </strong>
        <small className="text-[#d5e1e4]">Across {data.heldSeats} seats still being paid in instalments</small>
      </section>

      <Panel title="Each operator">
        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Operator</th>
                <th>Seats paid in full</th>
                <th>Sent</th>
                <th>On its way</th>
                <th>Account</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.operators.map((o) => (
                <tr key={o.operatorId}>
                  <td className="font-medium">{o.operatorName}</td>
                  <td>{o.seatsFullyPaid}</td>
                  <td>{formatMoney({ amountMinor: o.sentMinor, currency: o.currency })}</td>
                  <td>{formatMoney({ amountMinor: o.onItsWayMinor, currency: o.currency })}</td>
                  <td>
                    <Tag tone={o.accountStatus === 'CHECKED' ? 'good' : 'warn'}>{o.accountStatus.toLowerCase()}</Tag>
                  </td>
                  <td>
                    {o.payoutsPaused ? (
                      <button
                        type="button"
                        className="tp-link"
                        disabled={togglePause.isPending}
                        onClick={() => togglePause.mutate({ id: o.operatorId, paused: false })}
                      >
                        Resume payouts
                      </button>
                    ) : (
                      <span className="tp-soft">Active</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Pause an operator’s payouts">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor="po-op">Operator</label>
            <select id="po-op" value={chosenOp} onChange={(e) => setOperatorId(e.target.value)}>
              {data.operators.map((o) => (
                <option key={o.operatorId} value={o.operatorId}>
                  {o.operatorName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="po-reason">Why?</label>
            <input id="po-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Verifying a requested bank account change" />
          </div>
        </div>
        {err && <p className="tp-error">{err}</p>}
        <button
          type="button"
          className="tp-b tp-dark"
          disabled={!chosenOp || togglePause.isPending}
          onClick={() => togglePause.mutate({ id: chosenOp, paused: true, note: reason })}
        >
          {togglePause.isPending ? 'Saving…' : 'Pause payouts'}
        </button>
      </Panel>
    </div>
  );
}
