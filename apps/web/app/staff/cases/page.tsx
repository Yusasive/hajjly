'use client';

import type { AgentCaseItem, WorryReportView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';

export default function StaffCasesPage() {
  const me = useMe();
  if (me.data?.role === 'ADMIN') return <AdminCasesView />;
  return <AgentCasesView />;
}

function AdminCasesView() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<'WARN' | 'INVESTIGATE' | 'CLOSE'>('WARN');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string>();

  const worries = useQuery({ queryKey: ['staff', 'worry-reports'], queryFn: () => api<WorryReportView[]>('/staff/worry-reports') });

  const act = useMutation({
    mutationFn: () => api(`/staff/admin/cases/${active!.id}/action`, { method: 'POST', body: { action, note } }),
    onSuccess: () => {
      setErr(undefined);
      setDone(true);
      setNote('');
      void qc.invalidateQueries({ queryKey: ['staff', 'worry-reports'] });
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'home'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (worries.isLoading) return <Loading />;
  const list = worries.data ?? [];
  const active = list.find((w) => w.id === selectedId) ?? list[0];

  return (
    <div className="tp-page">
      <PageHead title="Cases">
        Private reports from agents, escalated complaints and live urgent cases.
      </PageHead>

      <nav aria-label="Case types" className="tp-pills">
        <Link href="/staff/cases" aria-current="page">
          Private reports {list.filter((w) => w.status === 'OPEN').length}
        </Link>
        <Link href="/staff/complaints">Complaints</Link>
        <Link href="/staff/urgent">Urgent</Link>
      </nav>

      {!active ? (
        <Panel>
          <p className="tp-soft">No private safeguarding or fraud reports open right now.</p>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '1fr', '--r': '1.25fr' } as React.CSSProperties}>
          <Panel title="Private reports">
            <div className="tp-list">
              {list.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={w.id === active.id ? 'tp-item tp-hot text-left' : 'tp-item text-left'}
                  onClick={() => {
                    setSelectedId(w.id);
                    setDone(false);
                  }}
                >
                  <div>
                    <strong>{w.about}</strong>
                    <p className="tp-soft">{formatDate(w.createdAt)}</p>
                  </div>
                  <Tag tone={w.status === 'OPEN' ? 'warn' : 'good'}>{w.status.toLowerCase()}</Tag>
                </button>
              ))}
            </div>
          </Panel>

          <Panel title={active.about}>
            <div className="tp-item tp-hot">
              <div>
                <strong>{active.category.toLowerCase().replaceAll('_', ' ')}</strong>
                <p>{active.details}</p>
              </div>
            </div>

            <div className="tp-pills" role="group" aria-label="Action">
              <button type="button" aria-pressed={action === 'WARN'} onClick={() => setAction('WARN')}>
                Warn travellers
              </button>
              <button type="button" aria-pressed={action === 'INVESTIGATE'} onClick={() => setAction('INVESTIGATE')}>
                Look into it more
              </button>
              <button type="button" aria-pressed={action === 'CLOSE'} onClick={() => setAction('CLOSE')}>
                Close it
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="case-note">Action note or warning wording</label>
              <textarea id="case-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Record your decision or warning message…" />
            </div>

            {err && <p className="tp-error">{err}</p>}
            {done && <p className="font-medium text-[#0b3c49]">Action recorded in the audit log.</p>}

            <button type="button" className="tp-b" disabled={act.isPending} onClick={() => act.mutate()}>
              {act.isPending ? 'Saving…' : action === 'WARN' ? 'Record & send warning' : action === 'CLOSE' ? 'Close report' : 'Save investigation note'}
            </button>
          </Panel>
        </div>
      )}
    </div>
  );
}

function AgentCasesView() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickedAlts, setPickedAlts] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'agent', 'cases'],
    queryFn: () => api<AgentCaseItem[]>('/staff/agent/cases'),
  });

  const cases = query.data ?? [];
  const active = cases.find((c) => c.bookingId === selectedId) ?? cases[0];

  const sendNote = useMutation({
    mutationFn: () =>
      api(`/staff/bookings/${active!.bookingId}/message-traveller`, {
        method: 'POST',
        body: {
          subject: active!.kind === 'VISA_REFUSED' ? 'Next steps for your visa and trip' : `Update on your ${active!.cohortTitle} seat`,
          body: pickedAlts.length > 0 ? `${message}\n\n(${pickedAlts.length} alternative departure option${pickedAlts.length === 1 ? '' : 's'} included)` : message,
        },
      }),
    onSuccess: () => {
      setSent(true);
      setErr(undefined);
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="People who need you">
        Something changed that wasn’t their choice. Find them a way forward before you write.
      </PageHead>

      {!active ? (
        <Panel>
          <p className="tp-soft">No operator rejections or visa refusals need outreach right now.</p>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.9fr' } as React.CSSProperties}>
          <Panel>
            <div className="tp-pills" role="group" aria-label="Cases">
              {cases.map((c) => (
                <button
                  key={c.bookingId}
                  type="button"
                  aria-pressed={c.bookingId === active.bookingId}
                  onClick={() => {
                    setSelectedId(c.bookingId);
                    setPickedAlts([]);
                    setSent(false);
                    setMessage(
                      `Assalamu alaikum ${c.travellerName.split(' ')[0]}, we’re really sorry — ${c.kind === 'VISA_REFUSED' ? 'the visa application wasn’t approved this time' : `${c.operatorName} isn’t able to take your booking on ${c.cohortTitle}`}. Here are other departures with seats open if you’d like to move, or we can refund everything you’ve paid.`,
                    );
                  }}
                >
                  {c.travellerName}
                </button>
              ))}
            </div>

            <div className="tp-item tp-hot">
              <div>
                <strong>{active.kind === 'VISA_REFUSED' ? 'Visa was refused' : `${active.operatorName} couldn’t take them`}</strong>
                <p className="tp-soft">
                  {active.cohortTitle}
                  {active.reason ? ` — “${active.reason}”` : ''}
                </p>
              </div>
            </div>

            {active.alternatives.length > 0 && (
              <div className="flex flex-col gap-2">
                <label>Offer these alternative departures</label>
                <div className="tp-ticks">
                  {active.alternatives.map((a) => (
                    <label key={a.id}>
                      <input
                        type="checkbox"
                        checked={pickedAlts.includes(a.id)}
                        onChange={() => setPickedAlts((prev) => (prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]))}
                      />
                      <span>
                        {a.title} · {formatDate(a.departureDate)} ({a.seatsLeft} seats left)
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <label htmlFor="case-msg">Your message to {active.travellerName.split(' ')[0]}</label>
              <textarea id="case-msg" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Write a clear, warm message with their options…" />
            </div>

            {err && <p className="tp-error">{err}</p>}
            {sent && <p className="font-medium text-[#0b3c49]">Recorded on {active.travellerName}’s file.</p>}

            <button type="button" className="tp-b" disabled={message.trim().length < 5 || sendNote.isPending} onClick={() => sendNote.mutate()}>
              {sendNote.isPending ? 'Saving…' : `Send to ${active.travellerName.split(' ')[0]}`}
            </button>
          </Panel>

          <Panel title="Their money">
            <p className="text-[20px] font-medium">{formatMoney({ amountMinor: active.paidMinor, currency: active.currency })}</p>
            <p className="tp-soft">
              {BigInt(active.paidMinor) === 0n
                ? 'They haven’t paid anything yet, so there is nothing to refund.'
                : 'Paid towards this seat. An admin processes any refund or transfers the full amount to their new departure.'}
            </p>
          </Panel>
        </div>
      )}
    </div>
  );
}
