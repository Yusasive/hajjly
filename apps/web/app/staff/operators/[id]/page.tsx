'use client';

import type { OperatorView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { useIsAdmin } from '@/lib/use-role';

export default function StaffOperator() {
  const { id } = useParams<{ id: string }>();
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const key = ['staff', 'operator', id];
  const op = useQuery({ queryKey: key, queryFn: () => api<OperatorView>(`/staff/operators/${id}`) });
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string }>();

  const run = async (fn: () => Promise<OperatorView>, ok: string) => {
    setMsg(undefined);
    try {
      queryClient.setQueryData(key, await fn());
      setMsg({ tone: 'success', text: ok });
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
    }
  };

  if (!op.data) return <p aria-busy>Loading…</p>;
  const o = op.data;

  return (
    <>
      <PageHeader
        title={o.name}
        subtitle={<StatusBadge status={o.status} />}
        action={
          isAdmin && (
            <div className="flex gap-2">
              {o.status !== 'ACTIVE' && <Button onClick={() => run(() => api(`/staff/operators/${id}/status`, { method: 'POST', body: { status: 'ACTIVE' } }), 'Operator activated.')}>Activate</Button>}
              {o.status === 'ACTIVE' && <Button variant="secondary" onClick={() => { const reason = prompt('Reason for suspending?'); if (reason) void run(() => api(`/staff/operators/${id}/status`, { method: 'POST', body: { status: 'SUSPENDED', reason } }), 'Operator suspended.'); }}>Suspend</Button>}
            </div>
          )
        }
      />
      <div className="flex flex-col gap-6">
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {isAdmin && !o.paystackSubaccount && <Subaccount operatorId={id} onCreated={(v) => { queryClient.setQueryData(key, v); setMsg({ tone: 'success', text: `Subaccount ${v.paystackSubaccount} created.` }); }} />}
        <Details op={o} readOnly={!isAdmin} onSave={(body) => run(() => api(`/staff/operators/${id}`, { method: 'PATCH', body }), 'Saved.')} />
        <section>
          <h2 className="mb-3 text-xl font-semibold">Operator staff</h2>
          <Table head={['Name', 'Email', 'Authenticator']} empty={o.users.length === 0}>
            {o.users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">{u.firstName} {u.lastName}</td>
                <td className="px-4 py-3">{u.email}</td>
                <td className="px-4 py-3">{u.mfaEnrolled ? 'Set up' : 'Not yet'}</td>
              </tr>
            ))}
          </Table>
          {isAdmin && <AddUser onAdd={(body) => run(() => api(`/staff/operators/${id}/users`, { method: 'POST', body }), 'Invited. They sign in with this email.')} />}
        </section>
      </div>
    </>
  );
}

function Details({ op, readOnly, onSave }: { op: OperatorView; readOnly: boolean; onSave: (body: Record<string, string | undefined>) => void }) {
  const [v, setV] = useState({ licenceNumber: op.licenceNumber, licenceExpiresAt: op.licenceExpiresAt ?? '', contactEmail: op.contactEmail, contactPhone: op.contactPhone, paystackSubaccount: op.paystackSubaccount ?? '' });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form
      className="grid gap-4 rounded-2xl border border-ink/10 bg-white p-6 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...v, licenceExpiresAt: v.licenceExpiresAt || undefined, paystackSubaccount: v.paystackSubaccount || undefined });
      }}
    >
      <fieldset disabled={readOnly} className="contents">
        <Field label="Licence number" value={v.licenceNumber} onChange={set('licenceNumber')} />
        <Field label="Licence expires" type="date" value={v.licenceExpiresAt} onChange={set('licenceExpiresAt')} />
        <Field label="Contact email" type="email" value={v.contactEmail} onChange={set('contactEmail')} />
        <Field label="Contact phone" value={v.contactPhone} onChange={set('contactPhone')} />
        <Field label="Paystack subaccount" placeholder="ACCT_xxxxxxxx" value={v.paystackSubaccount} onChange={set('paystackSubaccount')} hint="Created above, or entered by hand for an existing subaccount." />
        {!readOnly && <div className="flex items-end"><Button type="submit" block>Save details</Button></div>}
      </fieldset>
    </form>
  );
}

function AddUser({ onAdd }: { onAdd: (body: { email: string; firstName: string; lastName: string }) => void }) {
  const [v, setV] = useState({ email: '', firstName: '', lastName: '' });
  return (
    <form
      className="mt-4 grid gap-3 sm:grid-cols-4 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(v);
        setV({ email: '', firstName: '', lastName: '' });
      }}
    >
      <Field label="First name" value={v.firstName} onChange={(e) => setV({ ...v, firstName: e.target.value })} required />
      <Field label="Last name" value={v.lastName} onChange={(e) => setV({ ...v, lastName: e.target.value })} required />
      <Field label="Work email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required />
      <Button type="submit" variant="secondary">Invite</Button>
    </form>
  );
}

/** TRD 7.2: settlement goes to this account, so the admin confirms the name Paystack resolves. */
function Subaccount({ operatorId, onCreated }: { operatorId: string; onCreated: (v: OperatorView) => void }) {
  const [banks, setBanks] = useState<{ name: string; code: string }[]>();
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [resolved, setResolved] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const loadBanks = async () => {
    try {
      setBanks(await api('/staff/banks'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load banks');
    }
  };
  const check = async () => {
    setError(undefined);
    setResolved(undefined);
    try {
      setResolved((await api<{ accountName: string }>(`/staff/banks/resolve?bankCode=${bankCode}&accountNumber=${accountNumber}`)).accountName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check the account');
    }
  };
  const create = async () => {
    setBusy(true);
    try {
      onCreated(await api<OperatorView>(`/staff/operators/${operatorId}/subaccount`, { method: 'POST', body: { bankCode, accountNumber, confirmedAccountName: resolved } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-gold/10 p-6">
      <div>
        <h2 className="text-xl font-semibold">Settlement account</h2>
        <p className="text-sm text-ink/70">Payments for this operator's cohorts settle to this bank account through a Paystack subaccount. Publishing is blocked until it exists.</p>
      </div>
      {!banks ? (
        <Button variant="secondary" onClick={loadBanks}>Set up settlement account</Button>
      ) : (
        <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Bank
            <select value={bankCode} onChange={(e) => { setBankCode(e.target.value); setResolved(undefined); }} className="min-h-12 rounded-xl border border-ink/20 bg-white px-3">
              <option value="">Choose bank</option>
              {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </label>
          <Field label="Account number" inputMode="numeric" maxLength={10} value={accountNumber} onChange={(e) => { setAccountNumber(e.target.value.replace(/\D/g, '')); setResolved(undefined); }} />
          <Button variant="secondary" disabled={!bankCode || accountNumber.length !== 10} onClick={check}>Check account</Button>
        </div>
      )}
      {resolved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4">
          <p>Account name: <strong>{resolved}</strong>. Does this match the operator?</p>
          <Button loading={busy} onClick={create}>Yes, create subaccount</Button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
