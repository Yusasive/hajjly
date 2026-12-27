'use client';

import { COMPLAINT_LABELS, type StaffComplaintView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDateTime, longDate } from '@/lib/format';
import { toast } from '@/lib/toast';

const KEY = ['staff', 'complaints'];
const waiting = (c: StaffComplaintView) => c.state === 'OPEN' || c.state === 'REVIEW';

/** Agents only get the ones they may read; the server decides. */
export default function Complaints() {
  const list = useQuery({ queryKey: KEY, queryFn: () => api<StaffComplaintView[]>('/staff/complaints'), refetchInterval: 60_000 });
  const todo = list.data?.filter(waiting).sort((a, b) => a.answerBy.localeCompare(b.answerBy)) ?? [];
  const done = list.data?.filter((c) => !waiting(c)) ?? [];
  return (
    <>
      <PageHeader title="Complaints" subtitle="Every complaint gets an answer within 5 working days. Your answer goes to the traveller word for word." />
      {list.error && <Notice tone="error">Could not load the complaints.</Notice>}
      {list.data && todo.length === 0 && <p className="rounded-2xl bg-white p-6 text-ink/70 ring-1 ring-ink/10">Nothing waiting for an answer.</p>}
      <div className="flex flex-col gap-3">{todo.map((c) => <Complaint key={c.id} item={c} />)}</div>
      {done.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer font-semibold">Answered ({done.length})</summary>
          <div className="mt-3 flex flex-col gap-3">{done.map((c) => <Complaint key={c.id} item={c} />)}</div>
        </details>
      )}
    </>
  );
}

function Complaint({ item: c }: { item: StaffComplaintView }) {
  const queryClient = useQueryClient();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api(`/staff/complaints/${c.id}/answer`, { method: 'POST', body: { answer } });
      await queryClient.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-ink/10 bg-white p-5">
      <div>
        <h2 className="font-sans text-lg font-semibold">{c.number}: {COMPLAINT_LABELS[c.about]}</h2>
        <p className="text-sm">
          {c.traveller.name}{c.traveller.email && `, ${c.traveller.email}`}
          {c.booking && <>. <Link href={`/staff/bookings/${c.booking.id}`} className="text-pine underline">{c.booking.reference}</Link>, {c.booking.cohortTitle} with {c.booking.operatorName}</>}
        </p>
      </div>
      <blockquote className="whitespace-pre-line rounded-xl bg-sand-100 p-4">{c.body}</blockquote>
      {c.wanted && <p><strong>What would put it right:</strong> {c.wanted}</p>}
      {c.answer && <p><strong>{c.answer.by} answered:</strong> <span className="whitespace-pre-line">{c.answer.text}</span></p>}
      {c.review && <p><strong>They asked an admin to look again.</strong> {c.review.reason}</p>}
      {c.review?.answer && <p><strong>{c.review.answer.by} answered:</strong> <span className="whitespace-pre-line">{c.review.answer.text}</span></p>}
      <p className="text-xs text-ink/70">Sent {formatDateTime(c.createdAt)}</p>
      {waiting(c) && (
        <>
          <p className={c.late ? 'font-semibold text-clay' : 'font-medium'}>{c.late ? 'Late. It was due' : 'Answer'} by {longDate(c.answerBy)}</p>
          <TextArea label="Your answer" className="min-h-28" value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <Button className="self-start" loading={busy} disabled={answer.trim().length < 3} onClick={send}>Send the answer</Button>
        </>
      )}
    </article>
  );
}
