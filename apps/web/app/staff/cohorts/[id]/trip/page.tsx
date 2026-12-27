'use client';

import type { CohortAdminView, TripInfo, TripInfoInput } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { PageHeader } from '@/components/console/shell';
import { TextArea } from '@/components/forms/inputs';
import { api, ApiClientError } from '@/lib/api';
import { useIsAdmin } from '@/lib/use-role';
import { toast } from '@/lib/toast';

type Saved = { info: TripInfo | null };
type Rows = { [K in 'flights' | 'hotels' | 'guides']: Record<string, string>[] };
interface Form extends Rows { sample: boolean; text: Record<(typeof TEXT)[number][0], string>; days: { title: string; text: string; plan: string }[] }

const TEXT = [
  ['departureCity', 'City they fly from', ''],
  ['meetAt', 'Where and when to meet at the airport', ''],
  ['bags', 'Bag allowance', ''],
  ['meetingPoint', 'Meeting point if someone gets separated', ''],
  ['hajjlyPhone', 'Hajjly’s number, day or night', 'With the country code.'],
  ['emergencyPhone', 'Emergency services', ''],
  ['insurer', 'Travel insurance company', 'Leave these empty if the group has no insurance.'],
  ['policyNumber', 'Policy number', ''],
  ['insurancePhone', 'Insurance helpline', 'With the country code.'],
  ['missionPhone', 'Nigerian mission in Saudi Arabia', 'With the country code.'],
  ['guideCheckedBy', 'Scholar who checked the Umrah guide', 'Leave empty until someone has. Travellers are told either way.'],
] as const;
const COLUMNS: { [K in keyof Rows]: [string, string][] } = {
  flights: [['route', 'Route'], ['number', 'Flight number'], ['departs', 'Leaves'], ['arrives', 'Lands']],
  hotels: [['city', 'City'], ['name', 'Hotel'], ['fromDay', 'From day'], ['nights', 'Nights'], ['address', 'Address'], ['nameArabic', 'Hotel in Arabic'], ['addressArabic', 'Address in Arabic'], ['phone', 'Phone']],
  guides: [['name', 'Name'], ['role', 'What they do'], ['phone', 'Phone']],
};

const toForm = (i: TripInfo | null): Form => {
  const rows = (list: object[] | undefined) => (list ?? []).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v ?? '')])));
  return {
    sample: i?.sample ?? false,
    text: Object.fromEntries(TEXT.map(([k]) => [k, i?.[k] ?? ''])) as Form['text'],
    days: (i?.days ?? []).map((d) => ({ title: d.title, text: d.text, plan: d.plan.map((p) => [p.time, p.title, p.text].filter(Boolean).join(' | ')).join('\n') })),
    flights: rows(i?.flights),
    hotels: rows(i?.hotels),
    guides: rows(i?.guides),
  };
};
const toBody = (f: Form): TripInfoInput => ({
  sample: f.sample,
  ...f.text,
  days: f.days.map((d) => ({ title: d.title, text: d.text, plan: d.plan.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((x) => x[0]).map(([time = '', title = '', ...rest]) => ({ time, title, text: rest.join(' | ') })) })),
  flights: f.flights as unknown as TripInfoInput['flights'],
  hotels: f.hotels.map((h) => ({ ...h, nights: Number(h.nights), fromDay: Number(h.fromDay) })) as unknown as TripInfoInput['hotels'],
  guides: f.guides as unknown as TripInfoInput['guides'],
});

/** Everything travellers see about the trip itself. Only an admin can change it. */
export default function TripDetails() {
  const { id } = useParams<{ id: string }>();
  const isAdmin = useIsAdmin();
  const cohort = useQuery({ queryKey: ['staff', 'cohort', id], queryFn: () => api<CohortAdminView>(`/staff/cohorts/${id}`) });
  const info = useQuery({ queryKey: ['staff', 'trip-info', id], queryFn: () => api<Saved>(`/staff/cohorts/${id}/trip-info`), refetchOnWindowFocus: false });
  return (
    <>
      <PageHeader title="Trip details" subtitle={cohort.data && <Link href={`/staff/cohorts/${id}`} className="text-pine underline">{cohort.data.title}</Link>} />
      {info.error && <Notice tone="error">Could not load the trip details.</Notice>}
      {!info.data ? !info.error && <p aria-busy>Loading…</p> : <Editor id={id} saved={info.data.info} readOnly={!isAdmin} />}
    </>
  );
}

function Editor({ id, saved, readOnly }: { id: string; saved: TripInfo | null; readOnly: boolean }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => toForm(saved));
  const [toFix, setToFix] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setToFix(undefined);
    try {
      const next = await api<Saved>(`/staff/cohorts/${id}/trip-info`, { method: 'PUT', body: toBody(form) });
      queryClient.setQueryData(['staff', 'trip-info', id], next);
      void queryClient.invalidateQueries({ queryKey: ['staff', 'cohort', id] });
      toast.success('Saved. Travellers see this now.');
    } catch (err) {
      const fields = err instanceof ApiClientError ? (err.details.fields as Record<string, string[]> | undefined) : undefined;
      if (fields) setToFix(Object.entries(fields).map(([k, v]) => `${k.replace(/\.(\d+)/g, (_, n: string) => ` ${Number(n) + 1}`).replace(/\./g, ' ')}: ${v[0]}`).join(' '));
      else toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save}>
      <fieldset disabled={readOnly} className="flex flex-col gap-6">
        {readOnly && <Notice>Only an admin can change these.</Notice>}
        <Section title="Basics">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1" checked={form.sample} onChange={(e) => setForm({ ...form, sample: e.target.checked })} />
            <span><strong>These are sample details</strong><br /><span className="text-sm text-ink/70">Travellers see a clear note saying so. Untick it once everything here is real.</span></span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            {TEXT.map(([k, label, hint]) => <Field key={k} label={label} hint={hint || undefined} value={form.text[k]} onChange={(e) => setForm({ ...form, text: { ...form.text, [k]: e.target.value } })} />)}
          </div>
        </Section>
        <List title="Flights" name="flights" form={form} setForm={setForm} readOnly={readOnly} />
        <List title="Hotels" name="hotels" form={form} setForm={setForm} readOnly={readOnly} />
        <List title="Guides" name="guides" form={form} setForm={setForm} readOnly={readOnly} />
        <Section title="Day by day">
          <p className="text-sm text-ink/70">Day 1 is the day they fly. For the hours, use one line each: time | what happens | a note.</p>
          {form.days.map((d, i) => {
            const set = (change: Partial<typeof d>) => setForm({ ...form, days: form.days.map((x, n) => (n === i ? { ...x, ...change } : x)) });
            return (
              <fieldset key={i} className="flex flex-col gap-3 rounded-xl border border-ink/10 p-4">
                <legend className="px-1 font-semibold">Day {i + 1}</legend>
                <Field label="Title" value={d.title} onChange={(e) => set({ title: e.target.value })} required />
                <Field label="In a line" value={d.text} onChange={(e) => set({ text: e.target.value })} />
                <TextArea label="Hour by hour" className="min-h-24" value={d.plan} onChange={(e) => set({ plan: e.target.value })} />
                {!readOnly && i === form.days.length - 1 && <button type="button" className="self-start text-sm font-medium text-pine underline" onClick={() => setForm({ ...form, days: form.days.slice(0, -1) })}>Remove day {i + 1}</button>}
              </fieldset>
            );
          })}
          {!readOnly && form.days.length < 40 && <Button type="button" variant="secondary" className="self-start" onClick={() => setForm({ ...form, days: [...form.days, { title: '', text: '', plan: '' }] })}>Add day {form.days.length + 1}</Button>}
        </Section>
        {toFix && <Notice tone="error">{toFix}</Notice>}
        {!readOnly && <Button type="submit" className="self-start" loading={busy}>Save trip details</Button>}
      </fieldset>
    </form>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-4 rounded-2xl border border-ink/10 bg-white p-6"><h2 className="text-xl font-semibold">{title}</h2>{children}</section>
);

function List({ title, name, form, setForm, readOnly }: { title: string; name: keyof Rows; form: Form; setForm: (f: Form) => void; readOnly: boolean }) {
  const one = title.slice(0, -1).toLowerCase();
  const set = (rows: Record<string, string>[]) => setForm({ ...form, [name]: rows });
  return (
    <Section title={title}>
      {form[name].map((row, i) => (
        <fieldset key={i} className="grid gap-3 rounded-xl border border-ink/10 p-4 sm:grid-cols-2">
          <legend className="sr-only">{one} {i + 1}</legend>
          {COLUMNS[name].map(([k, label]) => (
            <Field key={k} label={label} value={row[k] ?? ''} inputMode={k === 'nights' || k === 'fromDay' ? 'numeric' : undefined} dir={k.endsWith('Arabic') ? 'rtl' : undefined} onChange={(e) => set(form[name].map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)))} />
          ))}
          {!readOnly && <button type="button" className="self-end justify-self-start text-sm font-medium text-pine underline" onClick={() => set(form[name].filter((_, n) => n !== i))}>Remove this {one}</button>}
        </fieldset>
      ))}
      {!readOnly && <Button type="button" variant="secondary" className="self-start" onClick={() => set([...form[name], Object.fromEntries(COLUMNS[name].map(([k]) => [k, k === 'nights' || k === 'fromDay' ? '1' : '']))])}>Add a {one}</Button>}
    </Section>
  );
}
