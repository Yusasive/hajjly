'use client';

import type { StaffUserView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { Select } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';

/** A-01: admins manage staff and their roles. */
export default function Team() {
  const queryClient = useQueryClient();
  const me = useMe().data;
  const staff = useQuery({ queryKey: ['staff', 'team'], queryFn: () => api<StaffUserView[]>('/staff/staff-users') });
  const [v, setV] = useState({ email: '', firstName: '', lastName: '', role: 'AGENT' });
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string }>();

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(undefined);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey: ['staff', 'team'] });
      setMsg({ tone: 'success', text: ok });
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
    }
  };

  return (
    <>
      <PageHeader title="Team" subtitle="Staff sign in with their email and an authenticator app." />
      <form
        className="mb-8 grid gap-3 rounded-2xl border border-ink/10 bg-white p-6 sm:grid-cols-5 sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => api('/staff/staff-users', { method: 'POST', body: v }), `${v.email} invited.`).then(() => setV({ email: '', firstName: '', lastName: '', role: 'AGENT' }));
        }}
      >
        <Field label="First name" value={v.firstName} onChange={(e) => setV({ ...v, firstName: e.target.value })} required />
        <Field label="Last name" value={v.lastName} onChange={(e) => setV({ ...v, lastName: e.target.value })} required />
        <Field label="Work email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required />
        <Select label="Role" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
          <option value="AGENT">Agent</option>
          <option value="ADMIN">Admin</option>
        </Select>
        <Button type="submit">Invite</Button>
      </form>
      {msg && <div className="mb-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      <Table head={['Name', 'Email', 'Role', 'Status', 'Authenticator', '']} empty={staff.data?.length === 0}>
        {staff.data?.map((u) => (
          <tr key={u.id}>
            <td className="px-4 py-3">{u.firstName} {u.lastName}</td>
            <td className="px-4 py-3">{u.email}</td>
            <td className="px-4 py-3">{u.role}</td>
            <td className="px-4 py-3"><StatusBadge status={u.status} /></td>
            <td className="px-4 py-3">{u.mfaEnrolled ? 'Set up' : 'Not yet'}</td>
            <td className="space-x-3 px-4 py-3 text-right">
              {u.id !== me?.id && (
                <>
                  <button className="font-medium text-pine" onClick={() => run(() => api(`/staff/staff-users/${u.id}/status`, { method: 'POST', body: { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' } }), 'Updated.')}>
                    {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                  </button>
                  {u.mfaEnrolled && <button className="font-medium text-pine" onClick={() => confirm('Reset their authenticator? They will set it up again on next sign-in.') && run(() => api(`/staff/staff-users/${u.id}/reset-mfa`, { method: 'POST' }), 'Authenticator reset.')}>Reset MFA</button>}
                </>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
