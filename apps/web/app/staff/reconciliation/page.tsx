'use client';

import { RECONCILIATION_RESULTS, type ReconciliationItemView, type ReconciliationRunView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { useIsAdmin } from '@/lib/use-role';

const WORDS: Record<string, string> = { MATCHED: 'Matched', MISSING_IN_HAJJLY: 'Missing in Hajjly', MISSING_AT_PROVIDER: 'Missing at Paystack', AMOUNT_MISMATCH: 'Amount differs' };

/** P-07: one run per night. Anything not matched is a work item; nothing is corrected automatically. */
export default function Reconciliation() {
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const runs = useQuery({ queryKey: ['staff', 'reconciliation'], queryFn: () => api<ReconciliationRunView[]>('/staff/reconciliation') });
  const [selected, setSelected] = useState<string>();
  const [date, setDate] = useState('');
  const [msg, setMsg] = useState<string>();
  const run = selected ? runs.data?.find((r) => r.id === selected) : runs.data?.[0];

  const runDay = async () => {
    setMsg(undefined);
    try {
      const r = await api<ReconciliationRunView>('/staff/reconciliation/run', { method: 'POST', body: date ? { date } : {} });
      await queryClient.invalidateQueries({ queryKey: ['staff', 'reconciliation'] });
      setSelected(r.id);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed');
    }
  };

  return (
    <>
      <PageHeader title="Reconciliation" subtitle="Paystack transactions, refunds and settlements matched against Hajjly every night after 02:00." />
      {isAdmin && (
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <Field label="Day (blank for yesterday)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button variant="secondary" onClick={runDay}>Run this day</Button>
          {msg && <Notice tone="error">{msg}</Notice>}
        </div>
      )}
      <Table head={['Day', 'Status', 'Matched', 'Missing in Hajjly', 'Missing at Paystack', 'Amount differs', 'Open']} empty={runs.data?.length === 0}>
        {runs.data?.map((r) => (
          <tr key={r.id} className={r.id === run?.id ? 'bg-sand-100' : undefined}>
            <td className="px-4 py-3"><button type="button" className="font-medium text-pine underline" onClick={() => setSelected(r.id)}>{r.date}</button></td>
            <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
            <td className="px-4 py-3">{r.matched}</td>
            <td className="px-4 py-3">{r.missingInHajjly}</td>
            <td className="px-4 py-3">{r.missingAtProvider}</td>
            <td className="px-4 py-3">{r.amountMismatch}</td>
            <td className="px-4 py-3 font-semibold">{r.open}</td>
          </tr>
        ))}
      </Table>
      {run && <Items run={run} isAdmin={isAdmin} />}
    </>
  );
}

function Items({ run, isAdmin }: { run: ReconciliationRunView; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState('');
  const items = useQuery({ queryKey: ['staff', 'reconciliation', run.id, result], queryFn: () => api<ReconciliationItemView[]>(`/staff/reconciliation/${run.id}/items${result ? `?result=${result}` : ''}`) });
  const resolve = async (id: string) => {
    const note = prompt('What did you find, and what was done?');
    if (!note) return;
    try {
      await api(`/staff/reconciliation/items/${id}/resolve`, { method: 'POST', body: { note } });
      await queryClient.invalidateQueries({ queryKey: ['staff', 'reconciliation'] });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed');
    }
  };
  return (
    <section className="mt-8 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{run.date}</h2>
        <select value={result} onChange={(e) => setResult(e.target.value)} className="min-h-10 rounded-lg border border-ink/20 bg-white px-3 text-sm">
          <option value="">All results</option>
          {RECONCILIATION_RESULTS.map((r) => <option key={r} value={r}>{WORDS[r]}</option>)}
        </select>
      </div>
      {run.error && <Notice tone="error">The run failed: {run.error}</Notice>}
      <Table head={['Kind', 'Result', 'Reference', 'Hajjly', 'Paystack', 'Booking', 'Resolution']} empty={items.data?.length === 0}>
        {items.data?.map((i) => (
          <tr key={i.id} className="align-top">
            <td className="px-4 py-3 text-xs">{i.kind}</td>
            <td className="px-4 py-3">{WORDS[i.result]}</td>
            <td className="px-4 py-3 font-mono text-xs">{i.providerReference ?? '—'}</td>
            <td className="px-4 py-3">{i.expected ? money(i.expected) : '—'}</td>
            <td className="px-4 py-3">{i.actual ? money(i.actual) : '—'}</td>
            <td className="px-4 py-3">{i.booking ? <Link href={`/staff/bookings/${i.booking.id}`} className="text-pine underline">{i.booking.reference}</Link> : '—'}</td>
            <td className="px-4 py-3 text-sm">
              {i.resolution ? <span>{i.resolution} <span className="block text-xs text-ink/60">{i.resolvedBy}</span></span> : i.result !== 'MATCHED' && isAdmin ? <button type="button" className="font-medium text-pine underline" onClick={() => resolve(i.id)}>Resolve</button> : null}
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
