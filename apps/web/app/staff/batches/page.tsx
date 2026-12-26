'use client';

import type { BatchAdminView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader, Table } from '@/components/console/shell';
import { api } from '@/lib/api';
import { longDate, monthName } from '@/lib/format';
import { useIsAdmin } from '@/lib/use-role';

/** Admins set when each batch travels and the last day to finish paying for it. */
export default function Batches() {
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const batches = useQuery({ queryKey: ['staff', 'batches'], queryFn: () => api<BatchAdminView[]>('/staff/batches') });
  const [editing, setEditing] = useState<BatchAdminView | 'new'>();
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string }>();

  const done = async (text: string) => {
    setEditing(undefined);
    setMessage({ tone: 'success', text });
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['staff'] }), queryClient.invalidateQueries({ queryKey: ['batches'] })]);
  };

  const remove = async (b: BatchAdminView) => {
    if (!confirm(`Delete "${b.name}"?`)) return;
    try {
      await api(`/staff/batches/${b.id}`, { method: 'DELETE' });
      await done('Batch deleted.');
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
    }
  };

  return (
    <>
      <PageHeader
        title="Batches"
        subtitle="Cohorts in a batch travel in the same month and share one final payment date."
        action={isAdmin && editing !== 'new' && <Button onClick={() => { setMessage(undefined); setEditing('new'); }}>New batch</Button>}
      />
      {message && <div className="mb-4"><Notice tone={message.tone}>{message.text}</Notice></div>}
      {editing && <BatchForm key={editing === 'new' ? 'new' : editing.id} batch={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} onSaved={() => done('Saved. The home page updates within a minute or two.')} />}
      <Table head={['Batch', 'Travels', 'Final payment by', 'Cohorts', '']} empty={batches.data?.length === 0}>
        {batches.data?.map((b) => (
          <tr key={b.id}>
            <td className="px-4 py-3 font-medium">{b.name}</td>
            <td className="px-4 py-3">{monthName(b.month)}</td>
            <td className="px-4 py-3">{longDate(b.finalPaymentDate)}</td>
            <td className="px-4 py-3">{b.cohorts}{b.cohorts > 0 && ` (${b.published} published)`}</td>
            <td className="px-4 py-3 text-right">
              {isAdmin && (
                <span className="inline-flex gap-4">
                  <button type="button" className="font-medium text-pine" aria-label={`Edit ${b.name}`} onClick={() => { setMessage(undefined); setEditing(b); }}>Edit</button>
                  {b.cohorts === 0 && <button type="button" className="font-medium text-pine" aria-label={`Delete ${b.name}`} onClick={() => remove(b)}>Delete</button>}
                </span>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

function BatchForm({ batch, onClose, onSaved }: { batch?: BatchAdminView; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(batch?.name ?? '');
  const [month, setMonth] = useState(batch?.month ?? '');
  const [finalPaymentDate, setDate] = useState(batch?.finalPaymentDate ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api(batch ? `/staff/batches/${batch.id}` : '/staff/batches', { method: batch ? 'PATCH' : 'POST', body: { name, month, finalPaymentDate } });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-6 flex flex-col gap-4 rounded-2xl border border-ink/10 bg-white p-6">
      <h2 className="text-xl font-semibold">{batch ? `Edit ${batch.name}` : 'New batch'}</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" placeholder="Batch 1" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={40} />
        <Field label="Travel month" type="month" placeholder="2027-08" pattern="\d{4}-\d{2}" value={month} onChange={(e) => setMonth(e.target.value)} required disabled={!!batch?.cohorts} hint={batch?.cohorts ? 'Fixed once the batch has cohorts' : undefined} />
        <Field label="Final payment date" type="date" value={finalPaymentDate} onChange={(e) => setDate(e.target.value)} required hint={batch?.published ? 'Can only move later now' : 'Until 23:59 in Lagos'} />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>Save batch</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
