'use client';

import { minorToNairaInput, parseNairaToMinor, type PackageView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { PackageForm } from '@/components/forms/package-form';
import { api } from '@/lib/api';
import { useIsAdmin } from '@/lib/use-role';

export default function StaffPackage() {
  const { id } = useParams<{ id: string }>();
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const key = ['staff', 'package', id];
  const pkg = useQuery({ queryKey: key, queryFn: () => api<PackageView>(`/staff/packages/${id}`) });
  if (!pkg.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <PageHeader title={pkg.data.name} subtitle={`${pkg.data.operatorName} · version ${pkg.data.version}`} />
      <div className="flex flex-col gap-8">
        <ServiceFee pkg={pkg.data} readOnly={!isAdmin} onSaved={(v) => queryClient.setQueryData(key, v)} />
        {pkg.data.locked && <Notice>A published cohort uses this package. Changes apply to new bookings only; earlier bookings keep the terms they accepted.</Notice>}
        <PackageForm
          key={pkg.data.version}
          initial={pkg.data}
          readOnly={!isAdmin}
          submitLabel="Save changes"
          onSubmit={async (body) => {
            queryClient.setQueryData(key, await api<PackageView>(`/staff/packages/${id}`, { method: 'PATCH', body }));
          }}
        />
      </div>
    </>
  );
}

function ServiceFee({ pkg, readOnly, onSaved }: { pkg: PackageView; readOnly: boolean; onSaved: (v: PackageView) => void }) {
  const [value, setValue] = useState(pkg.serviceFeeMinor === '0' ? '' : minorToNairaInput(pkg.serviceFeeMinor));
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string }>();
  return (
    <form
      className="flex flex-wrap items-end gap-4 rounded-2xl bg-sand-100 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const minor = parseNairaToMinor(value);
        if (!minor || minor === '0') return setMsg({ tone: 'error', text: 'Enter the fee in naira, more than zero.' });
        try {
          onSaved(await api<PackageView>(`/staff/packages/${pkg.id}/service-fee`, { method: 'PATCH', body: { serviceFeeMinor: minor } }));
          setMsg({ tone: 'success', text: 'Service fee saved.' });
        } catch (err) {
          setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed' });
        }
      }}
    >
      <div className="w-60"><Field label="Hajjly service fee (₦)" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} disabled={readOnly} hint="Shown to travellers as its own line." /></div>
      {!readOnly && <Button type="submit">Save fee</Button>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </form>
  );
}
