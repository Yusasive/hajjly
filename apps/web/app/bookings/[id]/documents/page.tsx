'use client';

import { CONSENT_VERSIONS, DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES, type ChecklistEntry, type NextOfKin, type TravellerDocumentsView, type ViewLink } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { errorText, fieldErrors, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import { messageLink, outstanding, useBookings, useDocuments } from '@/lib/traveller';
import { uploadDocument, type Progress } from '@/lib/upload';

/** T-08: what to send, what we have, and what needs fixing. */
export default function DocumentsPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const docs = useDocuments(id, 30_000);
  const set = (v: TravellerDocumentsView) => queryClient.setQueryData(['documents', id], v);

  if (docs.error) return <Notice tone="error">{errorText(docs.error, 'We couldn’t load your documents.')}</Notice>;
  const d = docs.data;
  if (!d) return <Loading />;

  const left = outstanding(d).length;
  const editable = d.canUpload && !d.needsDocumentConsent;
  return (
    <div className="tp-page">
      <PageHead title="Documents">The sooner these are approved, the sooner your visa can start. You can send them while you’re still paying.</PageHead>
      {d.retrying && <Notice>We’re trying your visa again. Send any new papers here, even ones we’d approved before, and your operator will apply once they’re checked.</Notice>}
      {d.needsDocumentConsent && d.canUpload && <ConsentCard onDone={() => docs.refetch()} />}
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <Panel title={!d.canUpload ? 'What you’ve sent' : left === 0 ? 'Nothing left for you to send' : `${left} ${left === 1 ? 'thing' : 'things'} left to send`}>
          {!d.canUpload && (
            <p>
              {d.stage ? 'Your documents are with your operator. ' : 'You can’t send documents for this booking right now. '}
              <Link href={messageLink('documents', id)} className="font-semibold underline">Message us</Link> if something needs to change.
            </p>
          )}
          <ul className="tp-list">
            {d.checklist.map((item) => (
              <li key={item.type} className={`tp-item${item.document?.status === 'NEEDS_FIXING' ? ' tp-hot' : ''}`}>
                {item.kind === 'FORM' ? (
                  <NextOfKinItem item={item} saved={d.nextOfKin} bookingId={id} editable={editable} onSaved={set} />
                ) : (
                  <UploadItem item={item} bookingId={id} editable={editable} retrying={d.retrying} onDone={set} />
                )}
              </li>
            ))}
          </ul>
          <p className="tp-soft">JPEG, PNG or PDF, up to 10 MB each.</p>
        </Panel>
        <div>
          <Panel title="Taking a good photo">
            <ul className="tp-dots">
              <li>Lay the page flat, in daylight.</li>
              <li>Get all four corners in.</li>
              <li>Check you can read every word.</li>
              <li>For your own photograph, stand against a plain white wall. A headscarf is fine as long as your face is clear.</li>
            </ul>
          </Panel>
          <DocumentsFor id={id} />
          <Panel title="Who sees these">
            <p>The Hajjly staff who check documents, and your operator for the visa. We record every time someone opens a file, and delete your scans 90 days after you’re home.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

/** Says whose papers these are when it is not their own seat. */
function DocumentsFor({ id }: { id: string }) {
  const b = useBookings().data?.find((x) => x.id === id);
  if (!b || b.traveller.mine) return null;
  return <Panel title={`These are for ${b.traveller.name}`}><p>Send their papers here, not yours. If they sign in with their own email, only they can open them after that.</p></Panel>;
}

function ItemHeader({ item }: { item: ChecklistEntry }) {
  const doc = item.document;
  const [text, tone] = !doc
    ? (['Not added yet', undefined] as const)
    : doc.status === 'APPROVED'
      ? (['Approved', 'good'] as const)
      : doc.status === 'NEEDS_FIXING'
        ? (['Needs fixing', 'warn'] as const)
        : (['Under review', undefined] as const);
  const why = doc?.status === 'NEEDS_FIXING' ? doc.rejectionReason : doc ? null : item.notes;
  return (
    <>
      <div>
        <strong className="font-semibold">{item.label}</strong>
        {!item.required && <span className="tp-soft"> (if it applies)</span>}
        {why && <p className="tp-soft">{why}</p>}
      </div>
      <Tag tone={tone}>{text}</Tag>
    </>
  );
}

function ConsentCard({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const agree = async () => {
    setBusy(true);
    try {
      await api('/me/consents', { method: 'POST', body: { type: 'DOCUMENT_STORAGE', version: CONSENT_VERSIONS.DOCUMENT_STORAGE, granted: true } });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Before you upload">
      <p>We store your passport, photo and health certificates encrypted, show them only to Hajjly staff checking them and to your operator for the visa, and delete them 90 days after your return date. Every time someone opens a file, we record it.</p>
      {error && <Notice tone="error">{error}</Notice>}
      <Button onClick={agree} loading={busy}>I agree, continue</Button>
    </Panel>
  );
}

function UploadItem({ item, bookingId, editable, retrying, onDone }: { item: ChecklistEntry; bookingId: string; editable: boolean; retrying: boolean; onDone: (v: TravellerDocumentsView) => void }) {
  const [progress, setProgress] = useState<Progress>();
  const [error, setError] = useState<string>();
  const doc = item.document;
  const canReplace = editable && (doc?.status !== 'APPROVED' || retrying);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(file.type)) return setError('Choose a JPEG, PNG or PDF file.');
    if (file.size > MAX_DOCUMENT_BYTES) return setError('That file is over 10 MB. Try a smaller scan or photo.');
    try {
      onDone(await uploadDocument(bookingId, item.type, file, setProgress));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setProgress(undefined);
    }
  };

  const view = async () => {
    try {
      window.open((await api<ViewLink>(`/documents/${doc!.id}/view-url`)).url, '_blank', 'noopener');
    } catch (err) {
      setError(errorText(err, 'We couldn’t open the file.'));
    }
  };

  const pct = progress ? Math.round((progress.sentBytes / progress.totalBytes) * 100) : 0;
  return (
    <>
      <ItemHeader item={item} />
      {doc && doc.status !== 'NEEDS_FIXING' && (
        <p className="tp-full tp-soft">
          {doc.fileName} {doc.status !== 'APPROVED' && !doc.scanned && '(being checked) '}
          <button type="button" onClick={view} className="tp-link" aria-label={`View ${item.label}`}>View</button>
        </p>
      )}
      {progress && (
        <div className="tp-full" aria-live="polite">
          <div className="h-3 overflow-hidden rounded-full bg-[#d3dee1]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${item.label}`}>
            <div className="ui-bar h-full bg-pine" style={{ width: `${pct}%` }} />
          </div>
          <p className="tp-soft mt-1">
            {progress.state === 'hashing' ? 'Preparing…' : progress.state === 'checking' ? 'Checking the file…' : progress.state === 'waiting-for-network' ? 'Connection lost. The upload carries on when you’re back online.' : `${pct}% sent`}
          </p>
        </div>
      )}
      {error && <div className="tp-full"><Notice tone="error">{error}</Notice></div>}
      {canReplace && !progress && (
        <label className={`tp-file ${doc && doc.status !== 'NEEDS_FIXING' ? 'tp-link' : 'tp-b tp-dark'}`}>
          {doc ? 'Send a new copy' : 'Add it'}
          <input type="file" aria-label={`${doc ? 'Send a new copy' : 'Add it'}: ${item.label}`} accept={DOCUMENT_MIME_TYPES.join(',')} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      )}
    </>
  );
}

const EMPTY: NextOfKin = { fullName: '', relationship: '', phone: '', email: '', address: '' };

function NextOfKinItem({ item, saved, bookingId, editable, onSaved }: { item: ChecklistEntry; saved: NextOfKin | null; bookingId: string; editable: boolean; onSaved: (v: TravellerDocumentsView) => void }) {
  const me = useMe().data;
  const own = useBookings().data?.find((b) => b.id === bookingId)?.traveller.mine;
  const [editing, setEditing] = useState(!saved);
  // Starts from their profile, so nobody types it twice.
  const [value, setValue] = useState<NextOfKin>(saved ?? (own && me?.nextOfKin ? { ...EMPTY, ...me.nextOfKin } : EMPTY));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const locked = !editable || item.document?.status === 'APPROVED';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(undefined);
    try {
      onSaved(await api<TravellerDocumentsView>(`/bookings/${bookingId}/next-of-kin`, { method: 'PUT', body: { ...value, email: value.email || undefined, address: value.address || undefined } }));
      setEditing(false);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const field = (name: keyof NextOfKin, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} value={value[name] ?? ''} error={errors[name]} onChange={(e) => setValue({ ...value, [name]: e.target.value })} {...props} />
  );

  return (
    <>
      <ItemHeader item={item} />
      {!editing && saved ? (
        <div className="tp-full">
          <p>{saved.fullName} ({saved.relationship}), {saved.phone}</p>
          {!locked && <button type="button" className="tp-link" onClick={() => setEditing(true)}>Change</button>}
        </div>
      ) : locked ? null : (
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {field('fullName', 'Full name', { autoComplete: 'off', required: true })}
          {field('relationship', 'Relationship', { placeholder: 'e.g. Sister', required: true })}
          {field('phone', 'Phone', { type: 'tel', inputMode: 'tel', placeholder: '+234 803 000 0000', required: true })}
          {field('email', 'Email (optional)', { type: 'email' })}
          <div className="sm:col-span-2">{field('address', 'Address (optional)')}</div>
          {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
          <Button type="submit" loading={busy} className="tp-dark">Save next of kin</Button>
        </form>
      )}
    </>
  );
}
