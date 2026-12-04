'use client';

import type { OperatorView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/form-errors';
import { useIsAdmin } from '@/lib/use-role';

interface NewOperator {
  name: string;
  licenceNumber: string;
  licenceExpiresAt: string;
  contactEmail: string;
  contactPhone: string;
}

/** A-09: onboard operators. */
export default function StaffOperators() {
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const operators = useQuery({ queryKey: ['staff', 'operators'], queryFn: () => api<OperatorView[]>('/staff/operators') });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const form = useForm<NewOperator>();

  const create = form.handleSubmit(async (v) => {
    setError(undefined);
    try {
      await api('/staff/operators', { method: 'POST', body: { ...v, licenceExpiresAt: v.licenceExpiresAt || undefined } });
      await queryClient.invalidateQueries({ queryKey: ['staff', 'operators'] });
      form.reset();
      setOpen(false);
    } catch (err) {
      setError(applyServerErrors(err, form.setError, ['name', 'licenceNumber', 'licenceExpiresAt', 'contactEmail', 'contactPhone']));
    }
  });

  return (
    <>
      <PageHeader title="Operators" action={isAdmin && <Button onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Onboard operator'}</Button>} />
      {open && (
        <form onSubmit={create} noValidate className="mb-8 grid gap-4 rounded-2xl border border-ink/10 bg-white p-6 sm:grid-cols-2">
          <Field label="Company name" error={form.formState.errors.name?.message} {...form.register('name', { required: 'Required' })} />
          <Field label="Licence number" error={form.formState.errors.licenceNumber?.message} {...form.register('licenceNumber', { required: 'Required' })} />
          <Field label="Licence expires" type="date" error={form.formState.errors.licenceExpiresAt?.message} {...form.register('licenceExpiresAt')} />
          <Field label="Contact email" type="email" error={form.formState.errors.contactEmail?.message} {...form.register('contactEmail', { required: 'Required' })} />
          <Field label="Contact phone" type="tel" error={form.formState.errors.contactPhone?.message} {...form.register('contactPhone', { required: 'Required' })} />
          <div className="flex items-end"><Button type="submit" block loading={form.formState.isSubmitting}>Create operator</Button></div>
          {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
        </form>
      )}
      <Table head={['Operator', 'Licence', 'Subaccount', 'Status', '']} empty={operators.data?.length === 0}>
        {operators.data?.map((o) => (
          <tr key={o.id}>
            <td className="px-4 py-3 font-medium">{o.name}</td>
            <td className="px-4 py-3">{o.licenceNumber}</td>
            <td className="px-4 py-3 font-mono text-xs">{o.paystackSubaccount ?? '—'}</td>
            <td className="px-4 py-3"><StatusBadge status={o.status} /></td>
            <td className="px-4 py-3 text-right"><Link href={`/staff/operators/${o.id}`} className="font-medium text-pine">Open</Link></td>
          </tr>
        ))}
      </Table>
    </>
  );
}
