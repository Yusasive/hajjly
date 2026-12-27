'use client';

import type { PaymentStart, PublicPaymentLinkView } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { dateRange, naira, weekday } from '@/lib/format';
import { toast } from '@/lib/toast';

const Shell = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="bg-[var(--hb-mist)]"><div className="mx-auto flex w-full max-w-[1040px] flex-col gap-7 px-5 py-10 sm:py-16">
    <h1 className="text-[clamp(32px,5vw,48px)]">{title}</h1>
    {children}
  </div></div>
);
const NAME_KEY = 'hajjly-payer';

/** What family and friends see: one payment, no account, nothing private. */
export function PayFor() {
  const { token } = useParams<{ token: string }>();
  const reference = useSearchParams().get('reference');
  const router = useRouter();
  const queryClient = useQueryClient();
  const key = ['pay', token];
  const link = useQuery({ queryKey: key, queryFn: () => api<PublicPaymentLinkView>(`/pay/${token}`), refetchInterval: (q) => (q.state.data?.state === 'OPEN' ? 30_000 : false) });
  const [returned, setReturned] = useState<'checking' | 'waiting' | 'paid' | undefined>(reference ? 'checking' : undefined);
  const [form, setForm] = useState({ name: '', email: '' });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!reference) return;
    api<PublicPaymentLinkView>(`/pay/${token}/verify`, { method: 'POST', body: { reference } })
      .then((v) => {
        queryClient.setQueryData(['pay', token], v);
        setReturned(v.state === 'PAID' ? 'paid' : 'waiting');
      })
      .catch(() => setReturned('waiting'))
      .finally(() => router.replace(`/pay/${token}`));
  }, [reference, token, queryClient, router]);

  if (link.error) {
    const missing = link.error instanceof ApiClientError && link.error.status === 404;
    return <Shell title={missing ? 'We can’t find this link' : 'We couldn’t open this link'}><p>{missing ? 'Check it was copied in full, or ask whoever sent it to share it again. Nothing has been charged.' : 'Check your connection and refresh the page.'}</p></Shell>;
  }
  const l = link.data;
  if (!l || returned === 'checking') return <Shell title={returned === 'checking' ? 'Checking your payment…' : 'Loading…'}><p aria-busy="true">This takes a few seconds.</p></Shell>;
  const who = l.travellerFirstName;

  if (l.state === 'PAID') {
    const first = returned === 'paid' && readName().split(' ')[0];
    return (
      <Shell title={returned === 'paid' ? `Jazakallahu khairan${first ? `, ${first}` : ''}` : 'This payment is made'}>
        <p>{returned === 'paid' ? `Your payment went straight towards ${who}’s seat. We’ve let them know, and we’ll email your receipt.` : `Someone has already paid this one for ${who}. There’s nothing left to pay here.`}</p>
        <p><Link href="/" className="font-semibold underline">What is Hajjly?</Link></p>
      </Shell>
    );
  }
  if (returned === 'waiting') {
    return <Shell title="We’re waiting for your payment"><p>If you’ve paid, don’t pay again. This page updates by itself when it comes through, and we’ll email your receipt.</p><button type="button" className="hb-btn w-fit" onClick={() => setReturned(undefined)}>I haven’t paid yet</button></Shell>;
  }
  if (l.state === 'CLOSED') return <Shell title="This link has stopped working"><p>Ask {who} for a new one. Nothing has been charged.</p></Shell>;

  const pay = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError('Add your name first.');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError('Enter a full email address, so we can send your receipt.');
    setBusy(true);
    setError(undefined);
    try {
      const start = await api<PaymentStart>(`/pay/${token}/payments`, { method: 'POST', body: { name: form.name.trim(), email: form.email.trim() } });
      try { sessionStorage.setItem(NAME_KEY, form.name.trim()); } catch { /* only used to say thank you by name */ }
      window.location.assign(start.authorizationUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
      if (err instanceof ApiClientError && err.status === 409) void link.refetch();
    }
  };

  return (
    <Shell title={`Help ${who} get to Umrah`}>
      <p className="text-[19px]">{who} has asked you to help with one payment for their seat.</p>
      <div className="grid items-start gap-7 md:grid-cols-2">
        <div className="flex flex-col gap-7">
          {l.note && <blockquote className="hb-panel text-[21px]">“{l.note}”<footer className="mt-3 text-[17px] font-semibold">{who}</footer></blockquote>}
          <section className="hb-panel flex flex-col gap-2">
            <h2 className="text-[25px]">Is this real?</h2>
            <p>If you weren’t expecting this, call {who} before you pay. We’ll never ask for a code or PIN, and you never pay into a personal account.</p>
          </section>
        </div>
        <section className="hb-panel flex flex-col gap-5" aria-label="Payment">
          <div>
            <span>You’re paying</span>
            <p className="text-[clamp(34px,5vw,46px)] font-semibold leading-tight">{naira(l.amount)}</p>
            <span>Plus a transaction charge of {naira(l.charge)}</span>
          </div>
          <dl className="grid gap-2">
            {[['For', `One seat, ${dateRange(l.trip.departureDate, l.trip.returnDate, 'long')}`], ['Trip run by', l.trip.operatorName], ['Due by', weekday(l.dueDate)]].map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-x-5"><dt>{k}</dt><dd className="font-semibold">{v}</dd></div>)}
          </dl>
          <form onSubmit={pay} className="flex flex-col gap-4" noValidate>
            <Field label="Your name" autoComplete="name" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Field label="Email, for your receipt" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" block loading={busy}>Pay {naira(l.amount)}</Button>
          </form>
          <p>You’ll finish on our licensed payment partner’s page. If {who}’s trip is refunded, your share comes back to you under the same refund terms. The transaction charge isn’t refunded.</p>
        </section>
      </div>
    </Shell>
  );
}

function readName(): string {
  try {
    return sessionStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}
