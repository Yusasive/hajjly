'use client';

import type { BookingFileView, BookingNoteView, EscalationKind } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { BookingFile } from '@/components/console/booking-file';
import { PageHeader } from '@/components/console/shell';
import { errorText, Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api, ApiClientError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';

export default function StaffBookingPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const qc = useQueryClient();

  const file = useQuery({ queryKey: ['staff', 'file', id], queryFn: () => api<BookingFileView>(`/staff/bookings/${id}/file`) });
  const notes = useQuery({ queryKey: ['staff', 'notes', id], queryFn: () => api<BookingNoteView[]>(`/staff/bookings/${id}/notes`), enabled: me.data?.role === 'AGENT' });

  const [noteBody, setNoteBody] = useState('');
  const [escKind, setEscKind] = useState<EscalationKind>('MOVE_TRIP');
  const [escReason, setEscReason] = useState('');
  const [chased, setChased] = useState(false);
  const [escSent, setEscSent] = useState(false);
  const [bgReason, setBgReason] = useState('');
  const [bgUntil, setBgUntil] = useState<string | null>(null);
  const [err, setErr] = useState<string>();

  const breakGlass = useMutation({
    mutationFn: () =>
      api<{ grantId: string; expiresAt: string }>(`/staff/admin/bookings/${id}/break-glass`, {
        method: 'POST',
        body: { scope: 'PASSPORT', reason: bgReason.trim() },
      }),
    onSuccess: (res) => {
      setBgReason('');
      setBgUntil(res.expiresAt);
      setErr(undefined);
    },
    onError: (e) => setErr(errorText(e)),
  });

  const addNote = useMutation({
    mutationFn: () => api<BookingNoteView>(`/staff/bookings/${id}/notes`, { method: 'POST', body: { body: noteBody } }),
    onSuccess: () => {
      setNoteBody('');
      setErr(undefined);
      void qc.invalidateQueries({ queryKey: ['staff', 'notes', id] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  const chase = useMutation({
    mutationFn: () => api(`/staff/bookings/${id}/chase`, { method: 'POST' }),
    onSuccess: () => setChased(true),
    onError: (e) => setErr(errorText(e)),
  });

  const escalate = useMutation({
    mutationFn: () => api('/staff/escalations', { method: 'POST', body: { bookingId: id, kind: escKind, reason: escReason } }),
    onSuccess: () => {
      setEscReason('');
      setEscSent(true);
      setErr(undefined);
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (file.error) return <Notice tone="error">{file.error instanceof ApiClientError ? file.error.message : 'Could not load this booking.'}</Notice>;
  if (!file.data || !me.data) return <Loading />;

  // Keep existing full BookingFile console for ADMIN
  if (me.data.role === 'ADMIN') {
    return (
      <div className="tp-page">
        <Link href="/staff/queue" className="text-sm text-pine underline">Back to queue</Link>
        <PageHeader title={file.data.traveller.name} subtitle={`Booking ${file.data.reference}`} />
        <BookingFile file={file.data} mode="staff" me={me.data} onChange={(f) => qc.setQueryData(['staff', 'file', id], f)} />
        <Panel title="Break-glass document access">
          <p className="tp-soft">
            Opening documents on a closed booking requires a 15-minute audited reason.
          </p>
          <div className="flex flex-col gap-2">
            <label htmlFor="bg-reason">Reason for access</label>
            <input id="bg-reason" value={bgReason} onChange={(e) => setBgReason(e.target.value)} placeholder="e.g. Investigating NDPA deletion or dispute" />
          </div>
          {err && <p className="tp-error">{err}</p>}
          {bgUntil && <p className="font-medium text-[#0b3c49]">Grant active until {new Date(bgUntil).toLocaleTimeString()}.</p>}
          <button
            type="button"
            className="tp-b tp-dark"
            disabled={bgReason.trim().length < 5 || breakGlass.isPending}
            onClick={() => breakGlass.mutate()}
          >
            {breakGlass.isPending ? 'Recording…' : 'Grant 15-minute access'}
          </button>
        </Panel>
      </div>
    );
  }

  const f = file.data;
  const firstName = f.traveller.name.split(' ')[0] ?? 'them';

  return (
    <div className="tp-page">
      <div>
        <Link href="/staff/travellers" className="tp-link">
          Back to travellers
        </Link>
        <PageHead title={f.traveller.name}>
          {f.cohort.title} · Booking {f.reference}
        </PageHead>
      </div>

      {err && <p className="tp-error">{err}</p>}

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="Papers and checklist">
            <div className="tp-list">
              {f.checklist.map((item) => (
                <div key={item.type} className="tp-item">
                  <div>
                    <strong>{item.label}</strong>
                    <p className="tp-soft">{item.notes ?? (item.required ? 'Required' : 'Optional')}</p>
                  </div>
                  <Tag tone={item.document?.status === 'APPROVED' ? 'good' : item.document?.status === 'NEEDS_FIXING' ? 'warn' : undefined}>
                    {item.document ? item.document.status.toLowerCase().replaceAll('_', ' ') : 'Not sent'}
                  </Tag>
                </div>
              ))}
            </div>
            {chased && <p className="font-medium text-[#0b3c49]">Reminder email sent to {firstName}.</p>}
            <div className="tp-row">
              <button type="button" className="tp-b tp-dark" disabled={chase.isPending} onClick={() => chase.mutate()}>
                {chase.isPending ? 'Sending…' : `Email ${firstName} the list`}
              </button>
              <Link href="/staff/papers" className="tp-link">
                Review papers
              </Link>
              <Link href="/staff/support" className="tp-link">
                Write to {firstName}
              </Link>
            </div>
          </Panel>

          <Panel title="Notes">
            <p className="tp-soft">Only staff see these notes — write them as if {firstName} could, because they can ask for a copy of their data.</p>
            <div className="tp-list">
              {(notes.data ?? []).map((n) => (
                <div key={n.id} className="tp-item">
                  <div>
                    <p>{n.body}</p>
                    <p className="tp-soft text-[14px]">
                      {n.authorName} · {formatDate(n.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="add-note">Add a note</label>
              <textarea id="add-note" rows={2} value={noteBody} onChange={(e) => setNoteBody(e.target.value)} placeholder="Record a phone call or follow-up…" />
            </div>
            <button type="button" className="tp-b tp-pale" disabled={noteBody.trim().length < 2 || addNote.isPending} onClick={() => addNote.mutate()}>
              {addNote.isPending ? 'Saving…' : 'Save note'}
            </button>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Their trip">
            <Facts
              rows={[
                ['Departure', `${formatDate(f.cohort.departureDate)} to ${formatDate(f.cohort.returnDate)}`],
                ['Operator', f.cohort.operatorName],
                ['Stage', f.stage ? f.stage.toLowerCase().replaceAll('_', ' ') : 'Sending papers'],
                ['Email', f.traveller.email ?? '—'],
                ['Phone', f.traveller.phone ?? '—'],
              ]}
            />
            <p className="tp-soft">You can’t see card or bank details, or change a payment.</p>
          </Panel>

          <Panel title="Needs an admin">
            <div className="tp-pills" role="group" aria-label="Escalation type">
              {([['MOVE_TRIP', 'Move trip'], ['CANCEL_SEAT', 'Cancel seat'], ['REFUND', 'Refund']] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={escKind === k} onClick={() => setEscKind(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="esc-reason">Tell the admin why</label>
              <textarea id="esc-reason" rows={3} value={escReason} onChange={(e) => { setEscReason(e.target.value); setEscSent(false); }} placeholder="Explain what the traveller asked for and what you’ve checked…" />
            </div>
            {escSent && <p className="font-medium text-[#0b3c49]">Sent to an admin.</p>}
            <button type="button" className="tp-b w-full" disabled={escReason.trim().length < 5 || escalate.isPending} onClick={() => escalate.mutate()}>
              {escalate.isPending ? 'Sending…' : 'Send to an admin'}
            </button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
