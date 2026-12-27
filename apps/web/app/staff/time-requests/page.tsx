'use client';

import type { TimeRequestView } from '@hajjly/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDateTime, longDate, naira } from '@/lib/format';
import { toast } from '@/lib/toast';

const KEY = ['staff', 'time-requests'];

/** Artboard 9: Extra time requests. The seat stays theirs until someone answers. */
export default function TimeRequests() {
  const list = useQuery({ queryKey: KEY, queryFn: () => api<TimeRequestView[]>('/staff/time-requests'), refetchInterval: 30_000 });
  return (
    <div className="tp-page">
      <PageHead title="Extra time to pay">
        Say yes only for a genuine reason, and if the batch’s plans allow it. The seat stays theirs until you answer.
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.3fr', '--r': '0.85fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-5">
          {list.isLoading && <Loading />}
          {list.error && <p className="tp-error">Could not load the requests.</p>}
          {list.data?.length === 0 && (
            <Panel>
              <p className="tp-soft">No requests waiting right now.</p>
            </Panel>
          )}
          {list.data?.map((r) => (
            <Request key={r.id} request={r} />
          ))}
        </div>

        <Panel title="What counts">
          <ul className="tp-dots">
            <li>Salary delay, family emergency, or a temporary bank transfer issue.</li>
            <li>Never ask for medical papers or bank statements.</li>
            <li>Check whether the new date is before the batch’s final payment deadline.</li>
            <li>Keep the seat safe while the decision is being made.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function Request({ request: r }: { request: TimeRequestView }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const decide = async (decision: 'APPROVE' | 'DECLINE') => {
    setBusy(true);
    try {
      await api(`/staff/time-requests/${r.id}/decision`, { method: 'POST', body: { decision, note: note.trim() || undefined } });
      await queryClient.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
      setBusy(false);
    }
  };

  return (
    <Panel>
      <div className="tp-row justify-between items-start">
        <div>
          <h2>
            {r.traveller.name}: {naira(r.amount)}
          </h2>
          <p className="tp-soft">
            <Link href={`/staff/bookings/${r.bookingId}`} className="tp-link">
              {r.bookingReference}
            </Link>
            , {r.cohortTitle}
          </p>
        </div>
        <Tag tone={r.status === 'APPROVED' ? 'good' : r.status === 'DECLINED' ? 'warn' : undefined}>
          {r.status === 'PENDING' ? 'Pending' : r.status === 'APPROVED' ? 'Approved' : 'Declined'}
        </Tag>
      </div>

      <p>
        Due {longDate(r.dueDate)}. Wants to pay by <strong>{longDate(r.payBy)}</strong>.
      </p>

      {r.payBy > r.finalPaymentDate && (
        <div className="tp-item tp-hot">
          <strong>That is after the batch’s final payment date, {longDate(r.finalPaymentDate)}.</strong>
        </div>
      )}

      <blockquote className="rounded-2xl bg-[#eff4f5] p-4">{r.reason}</blockquote>
      <p className="tp-soft text-[15px]">Asked {formatDateTime(r.createdAt)}</p>

      {r.status !== 'PENDING' ? (
        r.note ? <p className="font-medium">Note: “{r.note}”</p> : null
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <label htmlFor={`note-${r.id}`}>Note to the traveller (optional)</label>
            <textarea id={`note-${r.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="tp-row">
            <button type="button" className="tp-b" disabled={busy} onClick={() => void decide('APPROVE')}>
              {busy ? 'Saving…' : `Give them until ${longDate(r.payBy, false)}`}
            </button>
            <button type="button" className="tp-b tp-pale" disabled={busy} onClick={() => void decide('DECLINE')}>
              Decline
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}
