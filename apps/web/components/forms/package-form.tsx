'use client';

import { describeRefundSchedule, minorToNairaInput, parseNairaToMinor, STANDARD_UMRAH_CHECKLIST, DEFAULT_REFUND_SCHEDULE, type ChecklistItem, type PackageView, type RefundRule } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { applyServerErrors } from '@/lib/form-errors';
import { Fieldset, TextArea } from './inputs';

interface FormValues {
  name: string;
  price: string;
  termsMarkdown: string;
  inclusions: { label: string; detail: string }[];
  refundSchedule: { daysBeforeDepartureMin: number; percentOfPackage: number; serviceFeeRefundable: boolean }[];
  documentChecklist: ChecklistItem[];
}

export interface PackageBody {
  name: string;
  priceMinor: string;
  termsMarkdown: string;
  inclusions: { label: string; detail: string }[];
  refundSchedule: RefundRule[];
  documentChecklist: ChecklistItem[];
}

const small = 'min-h-10 rounded-lg border border-ink/20 bg-white px-3 text-sm';

/** O-02: package editor. Shows the refund wording travellers will read as it is typed. */
export function PackageForm({ initial, readOnly, submitLabel, onSubmit }: { initial?: PackageView; readOnly?: boolean; submitLabel: string; onSubmit: (body: PackageBody) => Promise<void> }) {
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const form = useForm<FormValues>({
    defaultValues: {
      name: initial?.name ?? '',
      price: initial ? minorToNairaInput(initial.priceMinor) : '',
      termsMarkdown: initial?.termsMarkdown ?? '',
      inclusions: initial?.inclusions ?? [{ label: 'Return flights', detail: '' }],
      refundSchedule: initial?.refundSchedule ?? DEFAULT_REFUND_SCHEDULE,
      documentChecklist: initial?.documentChecklist ?? STANDARD_UMRAH_CHECKLIST,
    },
  });
  const inclusions = useFieldArray({ control: form.control, name: 'inclusions' });
  const refunds = useFieldArray({ control: form.control, name: 'refundSchedule' });
  const checklist = useFieldArray({ control: form.control, name: 'documentChecklist' });
  const schedule = form.watch('refundSchedule').map((r) => ({ ...r, daysBeforeDepartureMin: Number(r.daysBeforeDepartureMin), percentOfPackage: Number(r.percentOfPackage) }));

  const submit = form.handleSubmit(async (v) => {
    setError(undefined);
    setSaved(false);
    const priceMinor = parseNairaToMinor(v.price);
    if (!priceMinor) {
      form.setError('price', { message: 'Enter the price in naira, e.g. 4,200,000' });
      return;
    }
    try {
      await onSubmit({
        name: v.name,
        priceMinor,
        termsMarkdown: v.termsMarkdown,
        inclusions: v.inclusions,
        refundSchedule: schedule,
        documentChecklist: v.documentChecklist.map((d) => ({ ...d, notes: d.notes || undefined })),
      });
      setSaved(true);
    } catch (err) {
      setError(applyServerErrors(err, form.setError, ['name', 'termsMarkdown']) ?? (err as Error).message);
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <fieldset disabled={readOnly} className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <Field label="Package name" error={form.formState.errors.name?.message} {...form.register('name', { required: 'Name the package.' })} />
          <Field label="Package price (₦)" inputMode="decimal" hint="Excludes the Hajjly service fee" error={form.formState.errors.price?.message} {...form.register('price', { required: 'Enter the price.' })} />
        </div>

        <Fieldset legend="What is included" action={!readOnly && <Button type="button" variant="ghost" className="min-h-0" onClick={() => inclusions.append({ label: '', detail: '' })}>Add item</Button>}>
          {inclusions.fields.map((f, i) => (
            <div key={f.id} className="grid gap-2 sm:grid-cols-[220px_1fr_auto]">
              <input aria-label={`Item ${i + 1}`} placeholder="e.g. Makkah hotel, 6 nights" className={small} {...form.register(`inclusions.${i}.label`, { required: true })} />
              <input aria-label={`Item ${i + 1} details`} placeholder="Details" className={small} {...form.register(`inclusions.${i}.detail`)} />
              {!readOnly && <Button type="button" variant="ghost" className="min-h-0" onClick={() => inclusions.remove(i)}>Remove</Button>}
            </div>
          ))}
        </Fieldset>

        <Fieldset legend="Refund schedule" action={!readOnly && <Button type="button" variant="ghost" className="min-h-0" onClick={() => refunds.append({ daysBeforeDepartureMin: 0, percentOfPackage: 0, serviceFeeRefundable: false })}>Add row</Button>}>
          <p className="text-sm text-ink/60">Each row applies to cancellations at least that many days before departure. Include a 0-day row.</p>
          {refunds.fields.map((f, i) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2">From <input type="number" min={0} max={365} className={`${small} w-20`} {...form.register(`refundSchedule.${i}.daysBeforeDepartureMin`, { valueAsNumber: true })} /> days</label>
              <label className="flex items-center gap-2"><input type="number" min={0} max={100} className={`${small} w-20`} {...form.register(`refundSchedule.${i}.percentOfPackage`, { valueAsNumber: true })} /> % of package</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-pine" {...form.register(`refundSchedule.${i}.serviceFeeRefundable`)} /> Fee refunded</label>
              {!readOnly && <Button type="button" variant="ghost" className="min-h-0" onClick={() => refunds.remove(i)}>Remove</Button>}
            </div>
          ))}
          <div className="rounded-xl bg-sand-100 p-4 text-sm">
            <p className="font-medium">Travellers will read:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-ink/80">
              {describeRefundSchedule(schedule.filter((r) => Number.isFinite(r.daysBeforeDepartureMin))).map((l) => <li key={l}>{l}</li>)}
            </ul>
          </div>
        </Fieldset>

        <Fieldset legend="Document checklist" action={!readOnly && <Button type="button" variant="ghost" className="min-h-0" onClick={() => checklist.append({ type: '', label: '', required: true, kind: 'UPLOAD' })}>Add document</Button>}>
          {checklist.fields.map((f, i) => (
            <div key={f.id} className="grid gap-2 text-sm sm:grid-cols-[150px_1fr_auto_auto]">
              <input aria-label="Type code" placeholder="TYPE_CODE" className={`${small} font-mono`} {...form.register(`documentChecklist.${i}.type`, { required: true })} />
              <input aria-label="Label" placeholder="Label" className={small} {...form.register(`documentChecklist.${i}.label`, { required: true })} />
              <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-pine" {...form.register(`documentChecklist.${i}.required`)} /> Required</label>
              {!readOnly && <Button type="button" variant="ghost" className="min-h-0" onClick={() => checklist.remove(i)}>Remove</Button>}
            </div>
          ))}
        </Fieldset>

        <TextArea
          label="Terms"
          hint="Plain language. Use ## for headings and - for bullet points."
          rows={10}
          error={form.formState.errors.termsMarkdown?.message}
          {...form.register('termsMarkdown', { required: 'Write out the terms.', minLength: { value: 50, message: 'Write out the full terms (at least 50 characters).' } })}
        />
      </fieldset>

      {error && <Notice tone="error">{error}</Notice>}
      {saved && <Notice tone="success">Saved.</Notice>}
      {!readOnly && <Button type="submit" loading={form.formState.isSubmitting}>{submitLabel}</Button>}
    </form>
  );
}
