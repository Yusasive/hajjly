'use client';

import type { AdminDisputeView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminMoneyTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const EVIDENCE_ITEMS = [
  'Signed booking confirmation & terms version',
  'Payment receipt & Paystack reference',
  'Email delivery confirmation to the traveller',
  'Operator seat reservation confirmation',
];

export default function AdminDisputesPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<'SUBMIT' | 'ACCEPT'>('SUBMIT');
  const [evidence, setEvidence] = useState<string[]>([EVIDENCE_ITEMS[0]!, EVIDENCE_ITEMS[1]!]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'admin', 'disputes'],
    queryFn: () => api<AdminDisputeView[]>('/staff/admin/disputes'),
  });

  const respond = useMutation({
    mutationFn: () =>
      api<AdminDisputeView[]>(`/staff/admin/disputes/${active!.id}/respond`, {
        method: 'POST',
        body: { action, evidence, note },
      }),
    onSuccess: (updated) => {
      setErr(undefined);
      setNote('');
      qc.setQueryData(['staff', 'admin', 'disputes'], updated);
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'home'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const rows = query.data ?? [];
  const active = rows.find((d) => d.id === selectedId) ?? rows[0];

  return (
    <div className="tp-page">
      <PageHead title="Bank disputes">
        Respond to card chargebacks with booking proof before the bank deadline.
      </PageHead>

      <AdminMoneyTabs />

      {!active ? (
        <Panel>
          <p className="tp-soft">No bank disputes open right now.</p>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '0.95fr', '--r': '1.3fr' } as React.CSSProperties}>
          <Panel title="Disputes">
            <div className="tp-list">
              {rows.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={d.id === active.id ? 'tp-item tp-hot text-left' : 'tp-item text-left'}
                  onClick={() => setSelectedId(d.id)}
                >
                  <div>
                    <strong>
                      {d.traveller} · {formatMoney({ amountMinor: d.amountMinor, currency: d.currency })}
                    </strong>
                    <p className="tp-soft">By {formatDate(d.dueAt)}</p>
                  </div>
                  <Tag tone={d.status === 'OPEN' ? 'warn' : d.status === 'WON' ? 'good' : undefined}>{d.status.toLowerCase()}</Tag>
                </button>
              ))}
            </div>
          </Panel>

          <Panel title={active.traveller}>
            <p className="tp-soft">
              Disputed amount: <strong>{formatMoney({ amountMinor: active.amountMinor, currency: active.currency })}</strong> · Deadline {formatDate(active.dueAt)}
            </p>
            {active.note && <p>{active.note}</p>}

            {active.status !== 'OPEN' ? (
              <p className="font-medium text-[#0b3c49]">Status: {active.status}</p>
            ) : (
              <>
                <div className="tp-pills" role="group" aria-label="Dispute action">
                  <button type="button" aria-pressed={action === 'SUBMIT'} onClick={() => setAction('SUBMIT')}>
                    Send proof
                  </button>
                  <button type="button" aria-pressed={action === 'ACCEPT'} onClick={() => setAction('ACCEPT')}>
                    Accept it
                  </button>
                </div>

                {action === 'SUBMIT' && (
                  <div className="flex flex-col gap-2">
                    <label>Proof to send (never send a passport, visa or support needs)</label>
                    <div className="tp-ticks">
                      {EVIDENCE_ITEMS.map((item) => (
                        <label key={item}>
                          <input
                            type="checkbox"
                            checked={evidence.includes(item)}
                            onChange={() => setEvidence((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]))}
                          />
                          <span>{item}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <label htmlFor="disp-note">Explain it to the bank</label>
                  <textarea id="disp-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="State the booking dates, terms accepted, and service delivered…" />
                </div>

                {err && <p className="tp-error">{err}</p>}

                <button type="button" className="tp-b w-full" disabled={note.trim().length < 5 || respond.isPending} onClick={() => respond.mutate()}>
                  {respond.isPending ? 'Sending…' : action === 'SUBMIT' ? 'Send it to the bank' : 'Accept dispute'}
                </button>
              </>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
