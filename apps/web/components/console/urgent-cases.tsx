'use client';

import { URGENT_LABELS, type UrgentCaseView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { TextArea } from '@/components/forms/inputs';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { telLink } from '@/lib/traveller';
import { toast } from '@/lib/toast';
import { PageHeader } from './shell';

const KEY = ['urgent-cases'];

/** Travellers asking for help on the trip right now. Used by operators, agents and admins. */
export function UrgentCases() {
  const list = useQuery({ queryKey: KEY, queryFn: () => api<UrgentCaseView[]>('/urgent-cases'), refetchInterval: 10_000 });
  const open = list.data?.filter((c) => !c.closedAt) ?? [];
  const closed = list.data?.filter((c) => c.closedAt) ?? [];
  return (
    <>
      <PageHeader title="Urgent help" subtitle="Call first. Press “I’ve got this” so nobody else does the same work, then close it when they’re safe." />
      {list.error && <Notice tone="error">Could not load the requests.</Notice>}
      {list.data && open.length === 0 && <p className="rounded-2xl bg-white p-6 text-ink/70 ring-1 ring-ink/10">Nobody needs urgent help right now.</p>}
      <div className="flex flex-col gap-3">{open.map((c) => <Case key={c.id} item={c} />)}</div>
      {closed.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer font-semibold">Closed ({closed.length})</summary>
          <div className="mt-3 flex flex-col gap-3">{closed.map((c) => <Case key={c.id} item={c} />)}</div>
        </details>
      )}
    </>
  );
}

function Case({ item: c }: { item: UrgentCaseView }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (path: 'take' | 'close', body: object = {}) => {
    setBusy(true);
    try {
      await api(`/urgent-cases/${c.id}/${path}`, { method: 'POST', body });
      await queryClient.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };
  const late = Date.parse(c.receivedAt) - Date.parse(c.askedAt) > 5 * 60_000;
  return (
    <article className={`flex flex-col gap-3 rounded-2xl border bg-white p-5 ${c.closedAt || c.takenBy ? 'border-ink/10' : 'border-clay'}`}>
      <div>
        <h2 className="font-sans text-lg font-semibold">{c.traveller.name}: {URGENT_LABELS[c.kind]}</h2>
        <p className="text-sm">{c.cohortTitle}, booking {c.bookingReference}{c.room && `, room ${c.room.replace(/^room /i, '')}`}</p>
      </div>
      {c.where && <p><strong>Where they are:</strong> {c.where}</p>}
      {c.wantsWoman && <p className="font-semibold">Would like to talk to a woman.</p>}
      <p className="flex flex-wrap gap-4">
        {c.traveller.phone && <a href={telLink(c.traveller.phone)} className="font-semibold text-pine underline">Call {c.traveller.phone}</a>}
        {c.traveller.whatsapp && <a href={`https://wa.me/${c.traveller.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="text-pine underline">WhatsApp {c.traveller.whatsapp}</a>}
        {!c.traveller.phone && !c.traveller.whatsapp && <span>No phone number on their account. Call their guide or their room mate.</span>}
      </p>
      <p className="text-xs text-ink/70">Asked {formatDateTime(c.askedAt)}{late && `. It only reached us at ${formatDateTime(c.receivedAt)}, because their phone had no internet`}</p>
      {c.closedAt ? <p>Closed {formatDateTime(c.closedAt)}{c.closeNote && `: “${c.closeNote}”`}</p> : (
        <>
          {c.takenBy ? <p className="font-medium">{c.takenBy} is looking after this.</p> : <Button className="self-start" loading={busy} onClick={() => act('take')}>I’ve got this</Button>}
          <TextArea label="How did it end?" className="min-h-20" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="secondary" className="self-start" disabled={busy || note.trim().length < 2} onClick={() => act('close', { note })}>Close it</Button>
        </>
      )}
    </article>
  );
}
