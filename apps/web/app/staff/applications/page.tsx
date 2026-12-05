'use client';

import { APPLICATION_STATUSES, type ApplicationReviewView, type DecisionResult } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { communityLabel, formatDateTime } from '@/lib/format';

/** A-03: oldest first, so the queue is fair. */
export default function ApplicationsQueue() {
  const [status, setStatus] = useState('PENDING');
  const apps = useQuery({ queryKey: ['staff', 'applications', status], queryFn: () => api<ApplicationReviewView[]>(`/staff/applications${status ? `?status=${status}` : ''}`) });

  return (
    <>
      <PageHeader title="Applications" subtitle="Approving holds a seat if one is free; otherwise the applicant is waitlisted." />
      <label className="mb-4 flex items-center gap-2 text-sm">
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-10 rounded-lg border border-ink/20 bg-white px-3">
          <option value="">All</option>
          {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      {apps.data?.length === 0 && <p className="rounded-2xl bg-white p-6 text-ink/60 ring-1 ring-ink/10">Nothing to review.</p>}
      <ul className="flex flex-col gap-4">
        {apps.data?.map((a) => <ApplicationCard key={a.id} app={a} />)}
      </ul>
    </>
  );
}

function ApplicationCard({ app }: { app: ApplicationReviewView }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string }>();
  const [busy, setBusy] = useState(false);
  const open = app.status === 'PENDING' || app.status === 'WAITLISTED';

  const decide = async (decision: 'APPROVE' | 'DECLINE' | 'WAITLIST') => {
    if (decision === 'DECLINE' && !note.trim()) return setMsg({ tone: 'error', text: 'Add a short reason. The traveller will see it.' });
    setBusy(true);
    setMsg(undefined);
    try {
      const res = await api<DecisionResult>(`/staff/applications/${app.id}/decision`, { method: 'POST', body: { decision, note: note || undefined } });
      setMsg({ tone: 'success', text: res.outcome === 'WAITLISTED' && decision === 'APPROVE' ? 'The cohort is full, so they were waitlisted.' : `Marked ${res.outcome.toLowerCase()}.` });
      await queryClient.invalidateQueries({ queryKey: ['staff', 'applications'] });
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
    } finally {
      setBusy(false);
    }
  };

  const t = app.traveller;
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-ink/10 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{t.firstName} {t.lastName} <span className="font-normal text-ink/60">· {app.answers.profession}{app.answers.organisation ? `, ${app.answers.organisation}` : ''}</span></p>
          <p className="text-sm text-ink/60">{t.city ?? 'City not given'} · {t.email ?? t.phone} · applied {formatDateTime(app.createdAt)}</p>
        </div>
        <StatusBadge status={app.status} />
      </div>
      <p className="text-sm">
        <span className="text-ink/60">Cohort:</span> {app.cohort.title} ({communityLabel(app.cohort.communityTag)}), {app.cohort.seatsLeft} of {app.cohort.capacity} seats left
      </p>
      <blockquote className="rounded-xl bg-sand-100 p-4 text-sm text-ink/80">{app.answers.motivation}</blockquote>
      {app.answers.linkedInUrl && <a href={app.answers.linkedInUrl} target="_blank" rel="noreferrer noopener" className="text-sm text-pine underline">LinkedIn profile</a>}
      {app.reviewNote && <p className="text-sm text-ink/60">Note: {app.reviewNote}</p>}
      {open && (
        <div className="flex flex-col gap-3">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required to decline; shown to the traveller)" className="min-h-11 rounded-lg border border-ink/20 px-3 text-sm" />
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={() => decide('APPROVE')}>Approve</Button>
            {app.status !== 'WAITLISTED' && <Button variant="secondary" disabled={busy} onClick={() => decide('WAITLIST')}>Waitlist</Button>}
            <Button variant="secondary" disabled={busy} onClick={() => decide('DECLINE')}>Decline</Button>
          </div>
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </li>
  );
}
