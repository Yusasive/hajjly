'use client';

import { formatMoney, STAGE_LABELS, type BookingFileView, type ChecklistEntry, type MeResponse, type PassportDetails, type Stage, type ViewLink } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useState } from 'react';
import { NeedsCard } from '@/components/console/needs-card';
import { StatusBadge } from '@/components/status-badge';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';

type Mode = 'staff' | 'operator';

/**
 * One booking's file for staff (A-05: review, stages to SENT_TO_OPERATOR, assignment)
 * and operators (O-05: confirm or reject, visa stages). The API decides what each
 * role may do; this shows only those actions.
 */
export function BookingFile({ file, mode, me, onChange }: { file: BookingFileView; mode: Mode; me: MeResponse; onChange: (f: BookingFileView) => void }) {
  const [error, setError] = useState<string>();
  const run = async (fn: () => Promise<BookingFileView>) => {
    setError(undefined);
    try {
      onChange(await fn());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };
  const base = mode === 'staff' ? '/staff' : '/operator';
  const frozen = mode === 'staff' && !!file.stage && !['SUBMITTED', 'UNDER_REVIEW'].includes(file.stage);

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={file.stage ?? 'MISSING'} />
          {file.operatorDecision && <StatusBadge status={file.operatorDecision.decision} />}
          {file.status !== 'PAID' && <StatusBadge status={file.status} />}
        </div>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-ink/60">Traveller</dt><dd className="font-medium">{file.traveller.name}</dd></div>
          <div><dt className="text-ink/60">Contact</dt><dd>{[file.traveller.phone, file.traveller.email].filter(Boolean).join(' · ') || '—'}</dd></div>
          {file.managedBy && <div><dt className="text-ink/60">Looked after by</dt><dd>{file.managedBy}</dd></div>}
          {file.visaCostMinor !== '0' && <div><dt className="text-ink/60">Visa cost so far</dt><dd>{formatMoney({ amountMinor: file.visaCostMinor, currency: 'NGN' })}</dd></div>}
          <div><dt className="text-ink/60">Cohort</dt><dd>{file.cohort.title} · {file.cohort.operatorName}</dd></div>
          <div><dt className="text-ink/60">Dates</dt><dd>{formatDate(file.cohort.departureDate)} to {formatDate(file.cohort.returnDate)}</dd></div>
          {mode === 'staff' && (
            <div>
              <dt className="text-ink/60">Assigned to</dt>
              <dd className="flex items-center gap-2">
                {file.assignedAgent?.name ?? 'Nobody'}
                {file.assignedAgent?.id === me.id ? (
                  <button type="button" className="text-pine underline" onClick={() => run(() => api(`/staff/bookings/${file.bookingId}/assign`, { method: 'POST', body: { agentId: null } }))}>Unassign</button>
                ) : (
                  <button type="button" className="text-pine underline" onClick={() => run(() => api(`/staff/bookings/${file.bookingId}/assign`, { method: 'POST', body: { agentId: me.id } }))}>Assign to me</button>
                )}
              </dd>
            </div>
          )}
          {file.operatorDecision?.reason && <div className="sm:col-span-2"><dt className="text-ink/60">Operator’s reason</dt><dd>{file.operatorDecision.reason}</dd></div>}
        </dl>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}

      <Card className="flex flex-col gap-4">
        <h2 className="font-sans text-lg font-semibold">Documents</h2>
        {frozen && <Notice>This file is with the operator. Move it back to Under review to change a document.</Notice>}
        <ul className="flex flex-col divide-y divide-ink/10">
          {file.checklist.map((item) => (
            <li key={item.type} className="py-4 first:pt-0 last:pb-0">
              <DocumentRow item={item} file={file} canReview={mode === 'staff' && !frozen && file.status === 'PAID'} onError={setError} onChange={onChange} />
            </li>
          ))}
        </ul>
      </Card>

      {file.status === 'PAID' && <NeedsCard base={base} bookingId={file.bookingId} />}

      <StageControls file={file} base={base} mode={mode} run={run} />
      {mode === 'operator' && file.status === 'PAID' && file.operatorDecision?.decision !== 'REJECTED' && <DecisionControls file={file} run={run} />}

      <Card className="flex flex-col gap-3">
        <h2 className="font-sans text-lg font-semibold">History</h2>
        {file.history.length === 0 ? (
          <p className="text-sm text-ink/60">No stage yet: documents are still coming in.</p>
        ) : (
          <ol className="flex flex-col gap-2 text-sm">
            {file.history.map((h, i) => (
              <li key={i}>
                <span className="font-medium">{STAGE_LABELS[h.stage]}</span> · {formatDateTime(h.at)} · {h.changedBy}
                {h.note && <span className="block text-ink/70">“{h.note}”</span>}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}

const NO_PASSPORT: PassportDetails = { fullName: '', number: '', dateOfBirth: '', nationality: 'Nigerian', expiresOn: '' };
const PASSPORT_FIELDS = [['fullName', 'Full name', 'text'], ['number', 'Passport number', 'text'], ['dateOfBirth', 'Date of birth', 'date'], ['nationality', 'Nationality', 'text'], ['expiresOn', 'Expires', 'date']] as const;

function DocumentRow({ item, file, canReview, onError, onChange }: { item: ChecklistEntry; file: BookingFileView; canReview: boolean; onError: (e?: string) => void; onChange: (f: BookingFileView) => void }) {
  const [fixing, setFixing] = useState(false);
  const [reason, setReason] = useState('');
  const [passport, setPassport] = useState<PassportDetails>();
  const [busy, setBusy] = useState(false);
  const doc = item.document;
  const isForm = item.kind === 'FORM';

  const open = async () => {
    onError(undefined);
    try {
      window.open((await api<ViewLink>(`/documents/${doc!.id}/view-url`)).url, '_blank', 'noopener');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not open the file.');
    }
  };
  const review = async (decision: 'APPROVE' | 'NEEDS_FIXING') => {
    setBusy(true);
    onError(undefined);
    try {
      onChange(await api<BookingFileView>(`/staff/documents/${doc!.id}/review`, { method: 'POST', body: { decision, reason: decision === 'NEEDS_FIXING' ? reason : undefined, passport: decision === 'APPROVE' ? passport : undefined } }));
      setPassport(undefined);
      setFixing(false);
      setReason('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{item.label} {!item.required && <span className="text-sm font-normal text-ink/60">(optional)</span>}</p>
          {doc && !isForm && <p className="text-sm text-ink/60">{doc.fileName} · uploaded {formatDateTime(doc.uploadedAt)}{!doc.scanned && ' · virus check running'}</p>}
          {isForm && file.nextOfKin && <p className="text-sm">{file.nextOfKin.fullName} ({file.nextOfKin.relationship}) · {file.nextOfKin.phone}{file.nextOfKin.email ? ` · ${file.nextOfKin.email}` : ''}</p>}
          {doc?.status === 'NEEDS_FIXING' && doc.rejectionReason && <p className="text-sm text-clay">Asked to fix: {doc.rejectionReason}</p>}
        </div>
        <StatusBadge status={doc?.status ?? 'MISSING'} />
      </div>
      {doc && (
        <div className="flex flex-wrap gap-2">
          {!isForm && doc.scanned && <Button variant="secondary" onClick={open}>Open</Button>}
          {canReview && doc.scanned && doc.status !== 'APPROVED' && doc.status !== 'NEEDS_FIXING' && <Button onClick={() => (item.type === 'PASSPORT' && !passport ? setPassport(NO_PASSPORT) : review('APPROVE'))} loading={busy}>{item.type === 'PASSPORT' && passport ? 'Approve with these details' : 'Approve'}</Button>}
          {passport && <Button variant="ghost" onClick={() => setPassport(undefined)}>Not now</Button>}
          {canReview && doc.scanned && doc.status !== 'NEEDS_FIXING' && !fixing && <Button variant="secondary" onClick={() => setFixing(true)}>Needs fixing</Button>}
        </div>
      )}
      {passport && (
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm text-ink/70 sm:col-span-2">Copy these from the passport. The traveller sees them on their profile, with most of the number hidden.</p>
          {PASSPORT_FIELDS.map(([name, label, type]) => <Field key={name} label={label} type={type} value={passport[name]} onChange={(e) => setPassport({ ...passport, [name]: e.target.value })} />)}
        </div>
      )}
      {fixing && (
        <div className="flex flex-col gap-2">
          <TextArea label="What should the traveller fix?" className="min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} hint="They see this exactly as written." />
          <div className="flex gap-2">
            <Button onClick={() => review('NEEDS_FIXING')} loading={busy} disabled={reason.trim().length < 5}>Send to traveller</Button>
            <Button variant="ghost" onClick={() => setFixing(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

const STAGE_ACTION: Partial<Record<Stage, string>> = {
  UNDER_REVIEW: 'Move back to Under review',
  SENT_TO_OPERATOR: 'Send to operator',
  VISA_PROCESSING: 'Visa application started',
  VISA_APPROVED: 'Visa approved',
  VISA_REFUSED: 'Visa refused',
  READY_TO_TRAVEL: 'Ready to travel',
};

const COSTED: readonly Stage[] = ['VISA_PROCESSING', 'VISA_REFUSED'];

function StageControls({ file, base, mode, run }: { file: BookingFileView; base: string; mode: Mode; run: (fn: () => Promise<BookingFileView>) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  const asksCost = file.nextStages.some((s) => COSTED.includes(s));
  const waitingForDocs = mode === 'staff' && file.stage === 'UNDER_REVIEW' && !file.readyForOperator;
  if (!file.nextStages.length && !waitingForDocs) return null;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-sans text-lg font-semibold">Next step</h2>
      {waitingForDocs && <p className="text-sm text-ink/70">Approve every required item to send this file to the operator.</p>}
      {file.nextStages.length > 0 && (
        <>
          {asksCost && <Field label="Visa cost so far (₦, optional)" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))} hint="The whole cost to date, from the receipt. It’s taken off a refund or a move after a refusal, and the traveller sees it." />}
          <TextArea label="Note (optional, the traveller can see it)" className="min-h-20" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {file.nextStages.map((s) => (
              <Button
                key={s}
                variant={s === 'VISA_REFUSED' || s === 'UNDER_REVIEW' ? 'secondary' : 'primary'}
                onClick={() => {
                  if (s === 'VISA_REFUSED' && !confirm('Record that the visa was refused? The traveller will be told, and can try again, move or take a refund.')) return;
                  void run(() => api(`${base}/bookings/${file.bookingId}/stage`, { method: 'POST', body: { stage: s, note: note || undefined, ...(COSTED.includes(s) && cost ? { visaCostMinor: String(Math.round(Number(cost) * 100)) } : {}) } })).then(() => { setNote(''); setCost(''); });
                }}
              >
                {STAGE_ACTION[s] ?? STAGE_LABELS[s]}
              </Button>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

function DecisionControls({ file, run }: { file: BookingFileView; run: (fn: () => Promise<BookingFileView>) => Promise<void> }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const decide = (decision: 'CONFIRM' | 'REJECT') => run(() => api(`/operator/bookings/${file.bookingId}/decision`, { method: 'POST', body: { decision, reason: decision === 'REJECT' ? reason : undefined } }));
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-sans text-lg font-semibold">Your decision</h2>
      <p className="text-sm text-ink/70">
        {file.operatorDecision?.decision === 'CONFIRMED' ? 'You confirmed this traveller. If something changes, you can still reject the booking.' : 'Confirm you can take this traveller, or reject the booking. A rejection goes to Hajjly to arrange the refund.'}
      </p>
      {rejecting ? (
        <>
          <TextArea label="Reason for rejecting" className="min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} hint="Shared with Hajjly staff, who contact the traveller." />
          <div className="flex gap-2">
            <Button onClick={() => decide('REJECT')} disabled={reason.trim().length < 10}>Reject booking</Button>
            <Button variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {file.operatorDecision?.decision !== 'CONFIRMED' && <Button onClick={() => decide('CONFIRM')}>Confirm traveller</Button>}
          <Button variant="secondary" onClick={() => setRejecting(true)}>Reject booking</Button>
        </div>
      )}
    </Card>
  );
}
