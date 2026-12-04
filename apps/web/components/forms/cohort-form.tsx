'use client';

import { COMMUNITY_TAGS, type CohortAdminView, type PackageView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { applyServerErrors } from '@/lib/form-errors';
import { COMMUNITY_LABELS, isoToLocal, localToIso } from '@/lib/format';
import { Select } from './inputs';

interface FormValues {
  packageId: string;
  title: string;
  communityTag: string;
  access: 'OPEN' | 'APPLICATION';
  departureDate: string;
  returnDate: string;
  capacity: number;
  minimumSize: number;
  holdHours: number;
  applicationDeadline: string;
  paymentDeadline: string;
}

export type CohortBody = Omit<FormValues, 'applicationDeadline' | 'paymentDeadline'> & { applicationDeadline?: string; paymentDeadline?: string };

const FIELDS = ['packageId', 'title', 'communityTag', 'access', 'departureDate', 'returnDate', 'capacity', 'minimumSize', 'holdHours', 'applicationDeadline', 'paymentDeadline'] as const;

/** O-03 proposal and A-02 create/edit. Times are entered in the browser's local time. */
export function CohortForm({ packages, initial, submitLabel, onSubmit }: { packages: PackageView[]; initial?: CohortAdminView; submitLabel: string; onSubmit: (body: CohortBody) => Promise<void> }) {
  const [error, setError] = useState<string>();
  const form = useForm<FormValues>({
    defaultValues: {
      packageId: initial?.packageId ?? packages[0]?.id ?? '',
      title: initial?.title ?? '',
      communityTag: initial?.communityTag ?? 'OPEN',
      access: initial?.access ?? 'OPEN',
      departureDate: initial?.departureDate ?? '',
      returnDate: initial?.returnDate ?? '',
      capacity: initial?.capacity ?? 30,
      minimumSize: initial?.minimumSize ?? 15,
      holdHours: initial?.holdHours ?? 48,
      applicationDeadline: isoToLocal(initial?.applicationDeadline),
      paymentDeadline: isoToLocal(initial?.paymentDeadline),
    },
  });
  const access = form.watch('access');
  const err = (k: keyof FormValues) => form.formState.errors[k]?.message;

  const submit = form.handleSubmit(async (v) => {
    setError(undefined);
    try {
      await onSubmit({
        ...v,
        capacity: Number(v.capacity),
        minimumSize: Number(v.minimumSize),
        holdHours: Number(v.holdHours),
        applicationDeadline: v.access === 'APPLICATION' ? localToIso(v.applicationDeadline) : undefined,
        paymentDeadline: localToIso(v.paymentDeadline),
      });
    } catch (e) {
      setError(applyServerErrors(e, form.setError, FIELDS));
    }
  });

  if (!packages.length) return <Notice>Create a package first: every cohort uses one.</Notice>;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Select label="Package" error={err('packageId')} {...form.register('packageId', { required: 'Choose a package.' })}>
        {packages.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.operatorName}</option>)}
      </Select>
      <Field label="Title" placeholder="e.g. Tech Umrah, March" error={err('title')} {...form.register('title', { required: 'Give it a title.' })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Community" {...form.register('communityTag')}>
          {COMMUNITY_TAGS.map((t) => <option key={t} value={t}>{COMMUNITY_LABELS[t]}</option>)}
        </Select>
        <Select label="How travellers join" {...form.register('access')}>
          <option value="OPEN">Reserve straight away</option>
          <option value="APPLICATION">Short application, reviewed by Hajjly</option>
        </Select>
        <Field label="Departure date" type="date" error={err('departureDate')} {...form.register('departureDate', { required: 'Required' })} />
        <Field label="Return date" type="date" error={err('returnDate')} {...form.register('returnDate', { required: 'Required' })} />
        <Field label="Capacity (seats)" type="number" min={1} error={err('capacity')} {...form.register('capacity', { valueAsNumber: true })} />
        <Field label="Minimum to run" type="number" min={1} hint="Paid seats needed by the payment deadline" error={err('minimumSize')} {...form.register('minimumSize', { valueAsNumber: true })} />
        <Field label="Seat hold (hours)" type="number" min={1} max={168} hint="Time to pay after reserving" error={err('holdHours')} {...form.register('holdHours', { valueAsNumber: true })} />
        <Field label="Payment deadline" type="datetime-local" error={err('paymentDeadline')} {...form.register('paymentDeadline', { required: 'Required' })} />
        {access === 'APPLICATION' && <Field label="Application deadline" type="datetime-local" error={err('applicationDeadline')} {...form.register('applicationDeadline', { required: 'Required for community cohorts' })} />}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" loading={form.formState.isSubmitting}>{submitLabel}</Button>
    </form>
  );
}
