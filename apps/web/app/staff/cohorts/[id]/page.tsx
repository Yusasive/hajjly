'use client';

import { formatMoney, type CohortAdminView, type CohortBookingRow, type HelloView, type PackageView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Blockers, CohortFacts } from '@/components/console/cohort-facts';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { formatDateTime } from '@/lib/format';
import { CohortForm } from '@/components/forms/cohort-form';
import { api, ApiClientError, downloadFile, idempotencyKey } from '@/lib/api';
import { useIsAdmin } from '@/lib/use-role';

export default function StaffCohort() {
  const { id } = useParams<{ id: string }>();
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const key = ['staff', 'cohort', id];
  const cohort = useQuery({ queryKey: key, queryFn: () => api<CohortAdminView>(`/staff/cohorts/${id}`) });
  const packages = useQuery({ queryKey: ['staff', 'packages'], queryFn: () => api<PackageView[]>('/staff/packages'), enabled: isAdmin });
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string }>();
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<CohortAdminView>, done: string) => {
    setBusy(true);
    setMessage(undefined);
    try {
      queryClient.setQueryData(key, await fn());
      setMessage({ tone: 'success', text: done });
    } catch (err) {
      const blockers = err instanceof ApiClientError ? (err.details.blockers as string[] | undefined) : undefined;
      setMessage({ tone: 'error', text: blockers ? `${err instanceof Error ? err.message : ''} ${blockers.join(' ')}` : err instanceof Error ? err.message : 'Failed' });
    } finally {
      setBusy(false);
    }
  };

  if (!cohort.data) return <p aria-busy>Loading…</p>;
  const c = cohort.data;

  return (
    <>
      <PageHeader
        title={c.title}
        subtitle={c.status !== 'DRAFT' && <Link href={`/cohorts/${c.slug}`} className="text-pine underline">View public page</Link>}
        action={
          isAdmin && ['OPEN', 'FULL', 'CONFIRMED'].includes(c.status) ? (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  const reason = prompt('Why is this cohort being cancelled? Everyone who has paid chooses another trip or a full refund. Anyone who doesn’t choose within 7 days is refunded.');
                  if (reason && confirm(`Cancel "${c.title}" for everyone? This cannot be undone.`)) void act(() => api(`/staff/cohorts/${id}/cancel`, { method: 'POST', body: { reason } }), 'Cancelled. Travellers who have paid are being asked to choose another trip or a refund. Refunds show on the Refunds page as they choose.');
                }}
              >
                Cancel cohort
              </Button>
              {c.status !== 'CONFIRMED' && (
                <Button loading={busy} onClick={() => act(() => api(`/staff/cohorts/${id}/confirm`, { method: 'POST' }), 'Confirmed.')}>
                  Confirm cohort
                </Button>
              )}
            </div>
          ) : isAdmin && c.status === 'CANCELLED' ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                try {
                  const r = await api<{ approved: number; skipped: number }>(`/staff/cohorts/${id}/refunds/approve`, { method: 'POST', headers: { 'idempotency-key': idempotencyKey() } });
                  setMessage({ tone: 'success', text: `${r.approved} refund${r.approved === 1 ? '' : 's'} approved.${r.skipped ? ` ${r.skipped} need a different admin (you started them).` : ''}` });
                } catch (err) {
                  setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
                }
              }}
            >
              Approve this cohort’s refunds
            </Button>
          ) :
          isAdmin &&
          c.status === 'DRAFT' && (
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => { const reason = prompt('Why is this draft being cancelled?'); if (reason) void act(() => api(`/staff/cohorts/${id}/cancel`, { method: 'POST', body: { reason } }), 'Draft cancelled.'); }}>
                Cancel draft
              </Button>
              <Button loading={busy} disabled={c.publishBlockers.length > 0} onClick={() => act(() => api(`/staff/cohorts/${id}/publish`, { method: 'POST' }), 'Published. Travellers can now see this cohort.')}>
                Publish
              </Button>
            </div>
          )
        }
      />
      <div className="flex flex-col gap-6">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <Blockers blockers={c.publishBlockers} />
        <CohortFacts cohort={c} />

        {isAdmin && c.status === 'DRAFT' && packages.data && (
          <section className="rounded-2xl border border-ink/10 bg-white p-6">
            <h2 className="mb-4 text-xl font-semibold">Edit draft</h2>
            <CohortForm key={c.paymentDeadline + c.title} packages={packages.data} initial={c} submitLabel="Save draft" onSubmit={async (body) => { queryClient.setQueryData(key, await api(`/staff/cohorts/${id}`, { method: 'PATCH', body })); }} />
          </section>
        )}

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white p-6">
          <div>
            <h2 className="text-xl font-semibold">Trip details</h2>
            <p className="text-sm text-ink/70">{c.hasTripInfo ? 'Flights, hotels, guides and the day-by-day plan travellers see.' : 'Nothing yet. Travellers see “to follow” until an admin adds flights, hotels and guides.'}</p>
          </div>
          <Link href={`/staff/cohorts/${id}/trip`} className="font-medium text-pine underline">{isAdmin ? 'Edit trip details' : 'See trip details'}</Link>
        </section>

        {c.status !== 'DRAFT' && <CohortBookings cohortId={c.id} isAdmin={isAdmin} />}

        {c.status !== 'DRAFT' && <Hellos cohortId={c.id} />}

        {isAdmin && c.status !== 'DRAFT' && c.status !== 'CANCELLED' && <LiveEdits cohort={c} onSaved={(v) => queryClient.setQueryData(key, v)} />}
      </div>
    </>
  );
}

/** Once published only the title and the group invite link can change. */
function LiveEdits({ cohort, onSaved }: { cohort: CohortAdminView; onSaved: (v: CohortAdminView) => void }) {
  const [title, setTitle] = useState(cohort.title);
  const [invite, setInvite] = useState('');
  const [womens, setWomens] = useState('');
  const [msg, setMsg] = useState<string>();
  return (
    <form
      className="flex flex-col gap-4 rounded-2xl border border-ink/10 bg-white p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onSaved(await api<CohortAdminView>(`/staff/cohorts/${cohort.id}`, { method: 'PATCH', body: { title, ...(invite ? { groupInviteUrl: invite } : {}), ...(womens ? { womensInviteUrl: womens } : {}) } }));
          setInvite('');
          setWomens('');
          setMsg('Saved.');
        } catch (err) {
          setMsg(err instanceof Error ? err.message : 'Failed');
        }
      }}
    >
      <h2 className="text-xl font-semibold">Edit</h2>
      <p className="text-sm text-ink/60">Dates, sizes, deadlines and package are fixed once published.</p>
      <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field label="WhatsApp group invite link" type="url" placeholder={cohort.hasGroupInvite ? 'Set. Enter a new link to replace it.' : 'https://chat.whatsapp.com/…'} value={invite} onChange={(e) => setInvite(e.target.value)} hint="Stored encrypted. Shown only to travellers who asked to join, once their visa is approved." />
      <Field label="Women’s group invite link (optional)" type="url" placeholder={cohort.hasWomensInvite ? 'Set. Enter a new link to replace it.' : 'https://chat.whatsapp.com/…'} value={womens} onChange={(e) => setWomens(e.target.value)} hint="Add this only if a woman runs the group and checks who joins." />
      {msg && <Notice>{msg}</Notice>}
      <Button type="submit">Save</Button>
    </form>
  );
}

/** What travellers have written to each other, so staff can take something down. */
function Hellos({ cohortId }: { cohortId: string }) {
  const queryClient = useQueryClient();
  const key = ['staff', 'hellos', cohortId];
  const list = useQuery({ queryKey: key, queryFn: () => api<HelloView[]>(`/staff/cohorts/${cohortId}/hellos`) });
  const [error, setError] = useState<string>();
  if (!list.data?.length) return null;
  return (
    <section className="rounded-2xl border border-ink/10 bg-white p-6">
      <h2 className="mb-3 text-xl font-semibold">Hellos</h2>
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="divide-y divide-ink/10">
        {list.data.map((h) => (
          <li key={h.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div><p className="font-medium">{h.name}{h.work && <span className="font-normal text-ink/70">, {h.work}</span>}</p><p>{h.body}</p></div>
            <button type="button" className="text-sm font-medium text-pine underline" aria-label={`Take down ${h.name}’s message`} onClick={() => { if (confirm(`Take down ${h.name}’s message?`)) api(`/staff/hellos/${h.id}`, { method: 'DELETE' }).then(() => queryClient.invalidateQueries({ queryKey: key })).catch((err: Error) => setError(err.message)); }}>Take down</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CohortBookings({ cohortId, isAdmin }: { cohortId: string; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const rows = useQuery({ queryKey: ['staff', 'cohort-bookings', cohortId], queryFn: () => api<CohortBookingRow[]>(`/staff/cohorts/${cohortId}/bookings`), refetchInterval: 30_000 });
  const [offlineFor, setOfflineFor] = useState<CohortBookingRow>();
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Bookings</h2>
        <button
          type="button"
          className="text-sm font-medium text-pine underline"
          onClick={() => downloadFile(`/staff/cohorts/${cohortId}/manifest`, 'manifest.csv').catch((err: Error) => alert(err.message))}
        >
          Download manifest (CSV)
        </button>
      </div>
      {offlineFor && (
        <OfflinePayment
          row={offlineFor}
          onClose={() => setOfflineFor(undefined)}
          onDone={async () => {
            setOfflineFor(undefined);
            await queryClient.invalidateQueries({ queryKey: ['staff', 'cohort-bookings', cohortId] });
          }}
        />
      )}
      <Table head={['Reference', 'Traveller', 'Contact', 'Status', 'Hold ends', '']} empty={rows.data?.length === 0}>
        {rows.data?.map((r) => (
          <tr key={r.id}>
            <td className="px-4 py-3 font-mono text-xs">{r.reference}</td>
            <td className="px-4 py-3">{r.status === 'PAID' ? <Link href={`/staff/bookings/${r.id}`} className="font-medium text-pine underline">{r.traveller.name}</Link> : r.traveller.name}</td>
            <td className="px-4 py-3">{r.traveller.email ?? r.traveller.phone}</td>
            <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
            <td className="px-4 py-3">{r.status === 'HELD' && r.holdExpiresAt ? formatDateTime(r.holdExpiresAt) : '—'}</td>
            <td className="px-4 py-3 text-right">
              {isAdmin && (r.status === 'HELD' || r.status === 'PAID') && <button className="text-sm font-medium text-pine" onClick={() => setOfflineFor(r)}>Record bank transfer</button>}
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

/** P-05: the next payment on the plan, or everything left; proof is required. */
function OfflinePayment({ row, onClose, onDone }: { row: CohortBookingRow; onClose: () => void; onDone: () => void }) {
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [bankReference, setBankReference] = useState('');
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [naira, setNaira] = useState(String(Number(row.totalMinor) / 100));
  const amountMinor = String(Math.round(Number(naira || 0) * 100));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setError('Attach the transfer slip or bank statement.');
    const form = new FormData();
    form.set('amountMinor', amountMinor);
    form.set('paidAt', paidAt);
    form.set('bankReference', bankReference);
    form.set('proof', file);
    setBusy(true);
    try {
      await api(`/staff/bookings/${row.id}/offline-payments`, { method: 'POST', body: form });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-4 flex flex-col gap-4 rounded-2xl border border-gold/40 bg-gold/10 p-5">
      <p className="font-semibold">Record a bank transfer for {row.reference} ({row.traveller.name})</p>
      <p className="text-sm text-ink/70">Only for a transfer made straight to the operator of the next payment on their plan, or everything left. Hajjly's fee is then collected from the operator.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (₦)" inputMode="decimal" value={naira} onChange={(e) => setNaira(e.target.value.replace(/[^\d.]/g, ''))} required />
        <Field label="Date paid" type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} required />
        <Field label="Bank reference" value={bankReference} onChange={(e) => setBankReference(e.target.value)} required />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Proof (PDF, JPEG, PNG, up to 5 MB)
          <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0])} className="text-sm" />
        </label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>Record {formatMoney({ amountMinor, currency: 'NGN' })}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
