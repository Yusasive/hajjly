'use client';

import type { NoticeKind, StaffSiteNoticeView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/console/shell';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMe } from '@/lib/session';
import { toast } from '@/lib/toast';

const KEY = ['staff', 'notices'];

/** Messages at the top of every traveller's dashboard, and the switch that pauses payments. */
export default function Notices() {
  const isAdmin = useMe().data?.role === 'ADMIN';
  const list = useQuery({ queryKey: KEY, queryFn: () => api<StaffSiteNoticeView[]>('/staff/notices'), enabled: isAdmin });
  if (!isAdmin) return <Notice tone="error">Only admins can change notices.</Notice>;
  const live = list.data?.filter((n) => !n.endedAt) ?? [];
  const past = list.data?.filter((n) => n.endedAt) ?? [];
  return (
    <>
      <PageHeader title="Notices and pauses" subtitle="Every traveller sees these at the top of their dashboard." />
      {list.error && <Notice tone="error">Could not load the notices.</Notice>}
      <div className="flex flex-col gap-3">{live.map((n) => <Row key={n.id} notice={n} />)}</div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Start kind="NOTICE" title="Show a notice" label="What travellers should know" yes="Show it" />
        {!live.some((n) => n.kind === 'PAYMENT_PAUSE') && <Start kind="PAYMENT_PAUSE" title="Pause all payments" label="Why, in one sentence" yes="Pause payments" text="Nobody can pay, and nobody can lose a seat. When you start payments again, dates that fell in the pause move by as long as it lasted, with at least 2 days to pay." />}
      </div>
      {past.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer font-semibold">Earlier ({past.length})</summary>
          <ul className="mt-3 flex flex-col gap-2 text-sm">{past.map((n) => <li key={n.id}>{n.kind === 'PAYMENT_PAUSE' ? 'Payment pause' : 'Notice'}, {formatDateTime(n.startedAt)} to {formatDateTime(n.endedAt!)}: {n.text}</li>)}</ul>
        </details>
      )}
    </>
  );
}

function useSend() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const send = async (path: string, body: object = {}) => {
    setBusy(true);
    try {
      queryClient.setQueryData(KEY, await api<StaffSiteNoticeView[]>(path, { method: 'POST', body }));
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, send };
}

function Row({ notice: n }: { notice: StaffSiteNoticeView }) {
  const { busy, send } = useSend();
  const pause = n.kind === 'PAYMENT_PAUSE';
  return (
    <article className={`flex flex-col gap-3 rounded-2xl border bg-white p-5 ${pause ? 'border-clay' : 'border-ink/10'}`}>
      <h2 className="font-sans text-lg font-semibold">{pause ? 'Payments are paused' : 'Showing now'}</h2>
      <p>{n.text}</p>
      <p className="text-xs text-ink/70">Since {formatDateTime(n.startedAt)}, by {n.createdBy}{pause && `. ${n.waiting} ${n.waiting === 1 ? 'traveller wants' : 'travellers want'} an email when it ends`}</p>
      <Button className="self-start" loading={busy} onClick={() => send(`/staff/notices/${n.id}/end`)}>{pause ? 'Start payments again' : 'Take it down'}</Button>
    </article>
  );
}

function Start({ kind, title, text, label, yes }: { kind: NoticeKind; title: string; text?: string; label: string; yes: string }) {
  const { busy, send } = useSend();
  const [value, setValue] = useState('');
  const [sure, setSure] = useState(kind === 'NOTICE');
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-ink/10 bg-white p-5">
      <h2 className="font-sans text-lg font-semibold">{title}</h2>
      {text && <p className="text-sm">{text}</p>}
      <TextArea label={label} className="min-h-20" maxLength={240} value={value} onChange={(e) => setValue(e.target.value)} />
      {kind === 'PAYMENT_PAUSE' && <label className="flex gap-3 text-sm"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />This stops payments for every traveller.</label>}
      <Button className="self-start" loading={busy} disabled={!sure || value.trim().length < 5} onClick={async () => { if (await send('/staff/notices', { kind, text: value })) { setValue(''); setSure(kind === 'NOTICE'); } }}>{yes}</Button>
    </section>
  );
}
