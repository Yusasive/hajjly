'use client';

import { CONSENT_VERSIONS, DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES, travellerStageAction, type ChecklistEntry, type NextOfKin, type TravellerDocumentsView, type ViewLink } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { StageTracker } from '@/components/stage-tracker';
import { StatusBadge } from '@/components/status-badge';
import { api, ApiClientError } from '@/lib/api';
import { useMe } from '@/lib/session';
import { uploadDocument, type Progress } from '@/lib/upload';

/** T-08, T-09, T-10: checklist, uploads, tracker and group link (TRD 12.1 /bookings/[id]/documents). */
export default function DocumentsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useMe();
  const queryClient = useQueryClient();
  const docs = useQuery({ queryKey: ['documents', id], queryFn: () => api<TravellerDocumentsView>(`/bookings/${id}/documents`), enabled: !!me.data, refetchInterval: 30_000 });

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=/bookings/${id}/documents`);
  }, [me.data, router, id]);

  const set = (v: TravellerDocumentsView) => queryClient.setQueryData(['documents', id], v);

  if (docs.error) return <Shell><Notice tone="error">{docs.error instanceof ApiClientError ? docs.error.message : 'Could not load your documents.'}</Notice></Shell>;
  const d = docs.data;
  if (!d) return <Shell><p aria-busy>Loading…</p></Shell>;

  const required = d.checklist.filter((c) => c.required);
  const handedIn = required.filter((c) => c.document && c.document.status !== 'NEEDS_FIXING').length;

  return (
    <Shell>
      <div className="flex flex-col gap-1">
        <Link href={`/bookings/${id}`} className="text-xs font-semibold text-[#0d6b47] hover:underline">← Back to booking</Link>
        <p className="mt-1 text-xs font-bold uppercase tracking-wider text-[#5c7267]">Documents &amp; Progress</p>
        <h1 className="font-serif text-2xl font-semibold text-[#11241c] sm:text-3xl">Your documents</h1>
        <p className="text-sm text-[#5c7267]">{travellerStageAction(d.stage)}</p>
      </div>

      {d.groupInviteUrl && (
        <Card className="flex flex-col gap-2 border-[#c8e6d6] bg-[#f4fbf7]">
          <h2 className="font-sans text-lg font-semibold text-[#11241c]">Your cohort group</h2>
          <p className="text-sm text-[#436153]">Meet the people travelling with you. Your operator shares meeting points and updates here.</p>
          <a href={d.groupInviteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0d6b47] px-5 text-sm font-semibold text-white hover:bg-[#095638]">Join the group</a>
        </Card>
      )}

      <Card className="flex flex-col gap-4">
        <h2 className="font-sans text-lg font-semibold">Progress</h2>
        <StageTracker stage={d.stage} history={d.history} />
      </Card>

      {d.needsDocumentConsent && d.canUpload && <ConsentCard onDone={() => docs.refetch()} />}

      <Card className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-sans text-lg font-semibold">Checklist</h2>
          <p className="text-sm text-ink/60">{handedIn} of {required.length} required items in</p>
        </div>
        {!d.canUpload && <Notice>{d.stage ? 'Your documents are with your operator. Contact support if something needs to change.' : 'Documents open once your seat is paid.'}</Notice>}
        <ul className="flex flex-col divide-y divide-ink/10">
          {d.checklist.map((item) => (
            <li key={item.type} className="py-4 first:pt-0 last:pb-0">
              {item.kind === 'FORM' ? (
                <NextOfKinItem item={item} saved={d.nextOfKin} bookingId={id} editable={d.canUpload && !d.needsDocumentConsent} onSaved={set} />
              ) : (
                <UploadItem item={item} bookingId={id} editable={d.canUpload && !d.needsDocumentConsent} onDone={set} />
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink/60">JPEG, PNG or PDF, up to 10 MB each. Files are stored encrypted and deleted 90 days after your trip.</p>
      </Card>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex max-w-4xl flex-col gap-6">{children}</div>;
}

function ItemHeader({ item }: { item: ChecklistEntry }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="font-medium">{item.label} {!item.required && <span className="text-sm font-normal text-ink/60">(if it applies)</span>}</p>
        {item.notes && <p className="text-sm text-ink/60">{item.notes}</p>}
      </div>
      <StatusBadge status={item.document?.status ?? 'MISSING'} />
    </div>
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
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="flex flex-col gap-3 border-gold/40">
      <h2 className="font-sans text-lg font-semibold">Before you upload</h2>
      <p className="text-sm text-ink/80">
        We store your passport, photo and health certificates encrypted, show them only to Hajjly staff checking them and to your operator for the visa, and delete them 90 days after your return date. Every time someone opens a file, we record it.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <Button onClick={agree} loading={busy}>I agree, continue</Button>
    </Card>
  );
}

function UploadItem({ item, bookingId, editable, onDone }: { item: ChecklistEntry; bookingId: string; editable: boolean; onDone: (v: TravellerDocumentsView) => void }) {
  const [progress, setProgress] = useState<Progress>();
  const [error, setError] = useState<string>();
  const doc = item.document;
  const canReplace = editable && doc?.status !== 'APPROVED';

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
      setError(err instanceof Error ? err.message : 'Could not open the file.');
    }
  };

  const pct = progress ? Math.round((progress.sentBytes / progress.totalBytes) * 100) : 0;
  return (
    <div className="flex flex-col gap-2">
      <ItemHeader item={item} />
      {doc?.status === 'NEEDS_FIXING' && doc.rejectionReason && <Notice tone="error">What to fix: {doc.rejectionReason}</Notice>}
      {doc && doc.status !== 'NEEDS_FIXING' && (
        <p className="text-sm text-ink/70">
          {doc.fileName} {doc.status !== 'APPROVED' && !doc.scanned && '· being checked'}{' '}
          <button type="button" onClick={view} className="text-pine underline">View</button>
        </p>
      )}
      {progress && (
        <div aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-sand-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${item.label}`}>
            <div className="h-full bg-pine transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink/60">
            {progress.state === 'hashing' ? 'Preparing…' : progress.state === 'checking' ? 'Checking the file…' : progress.state === 'waiting-for-network' ? 'Connection lost. The upload carries on when you are back online.' : `${pct}% sent`}
          </p>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {canReplace && !progress && (
        <label className="inline-flex min-h-12 w-fit cursor-pointer items-center rounded-xl border border-ink/15 bg-white px-5 font-medium shadow-sm hover:bg-sand-100 focus-within:outline-2 focus-within:outline-pine">
          {doc ? 'Upload a new copy' : 'Upload'}
          <input type="file" accept={DOCUMENT_MIME_TYPES.join(',')} className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      )}
    </div>
  );
}

const EMPTY: NextOfKin = { fullName: '', relationship: '', phone: '', email: '', address: '' };

function NextOfKinItem({ item, saved, bookingId, editable, onSaved }: { item: ChecklistEntry; saved: NextOfKin | null; bookingId: string; editable: boolean; onSaved: (v: TravellerDocumentsView) => void }) {
  const [editing, setEditing] = useState(!saved);
  const [value, setValue] = useState<NextOfKin>(saved ?? EMPTY);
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
      const fields = (err instanceof ApiClientError ? err.details.fields : undefined) as Record<string, string[]> | undefined;
      if (fields) setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v[0]!])));
      else setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const field = (name: keyof NextOfKin, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} value={value[name] ?? ''} error={errors[name]} onChange={(e) => setValue({ ...value, [name]: e.target.value })} {...props} />
  );

  return (
    <div className="flex flex-col gap-3">
      <ItemHeader item={item} />
      {item.document?.status === 'NEEDS_FIXING' && item.document.rejectionReason && <Notice tone="error">What to fix: {item.document.rejectionReason}</Notice>}
      {!editing && saved ? (
        <div className="text-sm">
          <p>{saved.fullName} ({saved.relationship}) · {saved.phone}</p>
          {!locked && <button type="button" className="mt-1 text-pine underline" onClick={() => setEditing(true)}>Change</button>}
        </div>
      ) : locked ? null : (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          {field('fullName', 'Full name', { autoComplete: 'off', required: true })}
          {field('relationship', 'Relationship', { placeholder: 'e.g. Sister', required: true })}
          {field('phone', 'Phone', { type: 'tel', inputMode: 'tel', placeholder: '+234 803 000 0000', required: true })}
          {field('email', 'Email (optional)', { type: 'email' })}
          <div className="sm:col-span-2">{field('address', 'Address (optional)')}</div>
          {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
          <div className="sm:col-span-2"><Button type="submit" loading={busy}>Save next of kin</Button></div>
        </form>
      )}
    </div>
  );
}
