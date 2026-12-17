'use client';

import type { MeResponse, RefundQuote, RefundView } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { StatusBadge } from '@/components/status-badge';
import { Select, TextArea } from '@/components/forms/inputs';
import { api, idempotencyKey } from '@/lib/api';
import { formatDateTime, money } from '@/lib/format';

const CAUSES = [
  { value: 'TRAVELLER', label: 'Traveller cancels (schedule applies)' },
  { value: 'VISA_REFUSED', label: 'Visa refused (package less operator costs)' },
  { value: 'OPERATOR_REJECTED', label: 'Operator rejected the booking (full refund)' },
  { value: 'PAYMENT_ISSUE', label: 'Payment problem (full refund)' },
] as const;

/** A-07, P-06: cancel a paid booking and refund it, with the amount shown before anything happens. */
export function CancelAndRefund({ bookingId, onDone }: { bookingId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [cause, setCause] = useState<(typeof CAUSES)[number]['value']>('TRAVELLER');
  const [costsNaira, setCostsNaira] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const key = useRef(idempotencyKey());
  const costsMinor = cause === 'VISA_REFUSED' && costsNaira ? String(Math.round(Number(costsNaira) * 100)) : undefined;
  const quote = useQuery({
    queryKey: ['staff', 'refund-quote', bookingId, cause, costsMinor],
    queryFn: () => api<RefundQuote>(`/staff/bookings/${bookingId}/refund-quote?cause=${cause}${costsMinor ? `&operatorCostsMinor=${costsMinor}` : ''}`),
    enabled: open,
  });

  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Cancel booking and refund</Button>;

  const submit = async () => {
    if (!confirm('Cancel this booking and release the seat? This cannot be undone.')) return;
    setBusy(true);
    setError(undefined);
    try {
      await api(`/staff/bookings/${bookingId}/refunds`, { method: 'POST', body: { cause, note, ...(costsMinor ? { operatorCostsMinor: costsMinor } : {}) }, headers: { 'idempotency-key': key.current } });
      setOpen(false);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      key.current = idempotencyKey();
    } finally {
      setBusy(false);
    }
  };

  const q = quote.data;
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="font-sans text-lg font-semibold">Cancel and refund</h2>
      <Select label="Why" value={cause} onChange={(e) => setCause(e.target.value as typeof cause)}>
        {CAUSES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </Select>
      {cause === 'VISA_REFUSED' && <Field label="Costs the operator already incurred (₦)" inputMode="decimal" value={costsNaira} onChange={(e) => setCostsNaira(e.target.value.replace(/[^\d.]/g, ''))} hint="From the operator's terms. A deduction always needs a second admin." />}
      {q && (
        <div className="rounded-xl bg-sand-100 p-4 text-sm">
          <p className="text-base font-semibold">Refund: {money({ amountMinor: q.calculation.amountMinor, currency: 'NGN' })} of {money(q.paid)} paid</p>
          <p className="mt-1">{q.calculation.explanation}</p>
          {q.needsSecondApproval && <p className="mt-1 text-ink/70">Another admin will need to approve it.</p>}
        </div>
      )}
      {quote.error && <Notice tone="error">{quote.error instanceof Error ? quote.error.message : 'Could not work out the refund.'}</Notice>}
      <TextArea label="Note (kept in the audit log)" className="min-h-20" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button onClick={submit} loading={busy} disabled={note.trim().length < 5 || !q}>Cancel booking{q && q.calculation.amountMinor !== '0' ? ' and refund' : ''}</Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Back</Button>
      </div>
    </Card>
  );
}

/** One refund with the actions this admin may take. */
export function RefundCard({ refund, me, onChange, showBooking = false }: { refund: RefundView; me: MeResponse; onChange: (r: RefundView) => void; showBooking?: boolean }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const isAdmin = me.role === 'ADMIN';
  const act = async (path: string, body: object = {}, idem = false) => {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await api<RefundView>(`/staff/refunds/${refund.id}/${path}`, { method: 'POST', body, ...(idem ? { headers: { 'idempotency-key': idempotencyKey() } } : {}) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-ink/10 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-lg font-semibold">{money(refund.amount)}</p>
          {showBooking && <p className="text-sm">{refund.traveller.name} · {refund.bookingReference} · {refund.cohortTitle}</p>}
          <p className="text-sm text-ink/70">{refund.calculation.explanation}</p>
          <p className="text-xs text-ink/60">
            {refund.initiatedBy} · {formatDateTime(refund.createdAt)}{refund.approvedBy && ` · approved by ${refund.approvedBy}`}{refund.reason && ` · “${refund.reason}”`}
          </p>
        </div>
        <StatusBadge status={refund.status} />
      </div>
      {refund.status === 'REQUESTED' && refund.needsSecondApproval && <p className="text-sm text-ink/70">Waiting for a second admin.</p>}
      {error && <Notice tone="error">{error}</Notice>}
      {isAdmin && (
        <div className="flex flex-wrap gap-2">
          {refund.status === 'REQUESTED' && (
            <>
              <Button loading={busy} onClick={() => act('approve', {}, true)}>Approve</Button>
              <Button variant="secondary" disabled={busy} onClick={() => { const note = prompt('Why reject this refund?'); if (note) void act('reject', { note }); }}>Reject</Button>
            </>
          )}
          {refund.status === 'FAILED' && <Button loading={busy} onClick={() => act('retry', {}, true)}>Retry refund</Button>}
          {refund.status === 'APPROVED' && refund.paidOffline && (
            <Button variant="secondary" disabled={busy} onClick={() => { const bankReference = prompt('Reference of the bank transfer back to the traveller'); if (bankReference) void act('complete-manually', { bankReference }); }}>
              Record bank transfer
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Refunds of one booking (staff booking page). */
export function BookingRefunds({ bookingId, me }: { bookingId: string; me: MeResponse }) {
  const queryClient = useQueryClient();
  const key = ['staff', 'refunds', { bookingId }];
  const refunds = useQuery({ queryKey: key, queryFn: () => api<RefundView[]>(`/staff/refunds?bookingId=${bookingId}`) });
  if (!refunds.data?.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-sans text-lg font-semibold">Refunds</h2>
      {refunds.data.map((r) => <RefundCard key={r.id} refund={r} me={me} onChange={() => queryClient.invalidateQueries({ queryKey: ['staff', 'refunds'] })} />)}
    </section>
  );
}
