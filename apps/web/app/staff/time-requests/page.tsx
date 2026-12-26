'use client';

import type { TimeRequestView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDateTime, longDate, naira } from '@/lib/format';

const KEY = ['staff', 'time-requests'];

/** Travellers asking to pay an instalment later. The seat waits until someone answers. */
export default function TimeRequests() {
  const list = useQuery({ queryKey: KEY, queryFn: () => api<TimeRequestView[]>('/staff/time-requests'), refetchInterval: 30_000 });
  return (
    <>
      <PageHeader title="Requests for more time" subtitle="Say yes only for a genuine reason, and if the batch’s plans allow it. The seat stays theirs until you answer." />
      {list.error && <Notice tone="error">Could not load the requests.</Notice>}
      {list.data?.length === 0 && <p className="rounded-2xl bg-white p-6 text-ink/70 ring-1 ring-ink/10">No requests.</p>}
      <div className="flex flex-col gap-3">{list.data?.map((r) => <Request key={r.id} request={r} />)}</div>
    </>
  );
}

function Request({ request: r }: { request: TimeRequestView }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const decide = async (decision: 'APPROVE' | 'DECLINE') => {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/staff/time-requests/${r.id}/decision`, { method: 'POST', body: { decision, note: note.trim() || undefined } });
      await queryClient.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setBusy(false);
    }
  };
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-ink/10 bg-white p-5">
      <div>
        <h2 className="font-sans text-lg font-semibold">{r.traveller.name}: {naira(r.amount)}</h2>
        <p className="text-sm"><Link href={`/staff/bookings/${r.bookingId}`} className="text-pine underline">{r.bookingReference}</Link>, {r.cohortTitle}</p>
      </div>
      <p>Due {longDate(r.dueDate)}. Wants to pay by <strong>{longDate(r.payBy)}</strong>.</p>
      {r.payBy > r.finalPaymentDate && <Notice>That is after the batch’s final payment date, {longDate(r.finalPaymentDate)}.</Notice>}
      <blockquote className="rounded-xl bg-sand-100 p-4">{r.reason}</blockquote>
      <p className="text-xs text-ink/70">Asked {formatDateTime(r.createdAt)}</p>
      {r.status !== 'PENDING' ? (
        <p className="font-medium">{r.status === 'APPROVED' ? 'Approved' : 'Declined'}{r.note && `: “${r.note}”`}</p>
      ) : (
        <>
          <TextArea label="Note to the traveller (optional)" className="min-h-20" value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={() => decide('APPROVE')}>Give them until {longDate(r.payBy, false)}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => decide('DECLINE')}>Decline</Button>
          </div>
        </>
      )}
    </article>
  );
}
