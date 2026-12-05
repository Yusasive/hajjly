'use client';

import type { CohortAdminView, CohortBookingRow, PackageView } from '@hajjly/shared';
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
import { api, ApiClientError } from '@/lib/api';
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

        {c.status !== 'DRAFT' && <CohortBookings cohortId={c.id} />}

        {isAdmin && c.status !== 'DRAFT' && c.status !== 'CANCELLED' && <LiveEdits cohort={c} onSaved={(v) => queryClient.setQueryData(key, v)} />}
      </div>
    </>
  );
}

/** Once published only the title and the group invite link can change. */
function LiveEdits({ cohort, onSaved }: { cohort: CohortAdminView; onSaved: (v: CohortAdminView) => void }) {
  const [title, setTitle] = useState(cohort.title);
  const [invite, setInvite] = useState('');
  const [msg, setMsg] = useState<string>();
  return (
    <form
      className="flex flex-col gap-4 rounded-2xl border border-ink/10 bg-white p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onSaved(await api<CohortAdminView>(`/staff/cohorts/${cohort.id}`, { method: 'PATCH', body: { title, ...(invite ? { groupInviteUrl: invite } : {}) } }));
          setInvite('');
          setMsg('Saved.');
        } catch (err) {
          setMsg(err instanceof Error ? err.message : 'Failed');
        }
      }}
    >
      <h2 className="text-xl font-semibold">Edit</h2>
      <p className="text-sm text-ink/60">Dates, sizes, deadlines and package are fixed once published.</p>
      <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field label="WhatsApp group invite link" type="url" placeholder={cohort.hasGroupInvite ? 'Set. Enter a new link to replace it.' : 'https://chat.whatsapp.com/…'} value={invite} onChange={(e) => setInvite(e.target.value)} hint="Stored encrypted. Shown only to travellers who have paid." />
      {msg && <Notice>{msg}</Notice>}
      <Button type="submit">Save</Button>
    </form>
  );
}

function CohortBookings({ cohortId }: { cohortId: string }) {
  const rows = useQuery({ queryKey: ['staff', 'cohort-bookings', cohortId], queryFn: () => api<CohortBookingRow[]>(`/staff/cohorts/${cohortId}/bookings`), refetchInterval: 30_000 });
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">Bookings</h2>
      <Table head={['Reference', 'Traveller', 'Contact', 'Status', 'Hold ends']} empty={rows.data?.length === 0}>
        {rows.data?.map((r) => (
          <tr key={r.id}>
            <td className="px-4 py-3 font-mono text-xs">{r.reference}</td>
            <td className="px-4 py-3">{r.traveller.name}</td>
            <td className="px-4 py-3">{r.traveller.email ?? r.traveller.phone}</td>
            <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
            <td className="px-4 py-3">{r.status === 'HELD' && r.holdExpiresAt ? formatDateTime(r.holdExpiresAt) : '—'}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
