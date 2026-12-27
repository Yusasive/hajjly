'use client';

import type { MeResponse, TwoStepStatus } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { errorText, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { meQueryKey, useMe } from '@/lib/session';
import { messageLink } from '@/lib/traveller';

/** The new address has to receive a code before anything changes. */
export default function ChangeEmailPage() {
  const queryClient = useQueryClient();
  const me = useMe();
  const twoStep = useQuery({ queryKey: ['me', 'two-step'], queryFn: () => api<TwoStepStatus>('/me/two-step') }).data?.enabled;
  const [step, setStep] = useState<'address' | 'code' | 'done'>('address');
  const [email, setEmail] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [appCode, setAppCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const address = email.trim().toLowerCase();

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await job();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setError('Check the email address.');
    if (address !== again.trim().toLowerCase()) return setError('The two addresses don’t match.');
    void run(async () => {
      await api('/me/email/start', { method: 'POST', body: { email: address } });
      setCode('');
      setStep('code');
    });
  };
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) return setError('Enter all 6 digits from the email.');
    if (twoStep && !appCode.trim()) return setError('Enter the code from your authenticator app too.');
    void run(async () => {
      const user = await api<MeResponse>('/me/email/confirm', { method: 'POST', body: { email: address, code: code.trim(), ...(appCode.trim() ? { twoStepCode: appCode.trim() } : {}) } });
      queryClient.setQueryData(meQueryKey, user);
      void queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
      setStep('done');
    });
  };
  const type = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setError(undefined); };

  return (
    <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
      <div aria-live="polite">
        {step === 'address' && (
          <Panel title="Your new email">
            {me.data?.email && <p className="break-words">Now: <strong className="font-semibold">{me.data.email}</strong></p>}
            <form onSubmit={send} className="flex flex-col gap-5" noValidate>
              <Field label="New email" type="email" autoComplete="email" value={email} onChange={type(setEmail)} />
              <Field label="Type it again" type="email" autoComplete="off" value={again} onChange={type(setAgain)} />
              {error && <Notice tone="error">{error}</Notice>}
              <Button type="submit" loading={busy}>Send a code to it</Button>
            </form>
          </Panel>
        )}
        {step === 'code' && (
          <Panel title="Check your new inbox">
            <p className="break-words">If that address can be used, we’ve sent a 6-digit code to {address}.</p>
            <form onSubmit={confirm} className="flex flex-col gap-5" noValidate>
              <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={type(setCode)} />
              {twoStep && <Field label="Code from your authenticator app" autoComplete="off" value={appCode} onChange={type(setAppCode)} hint="Or one of your recovery codes." />}
              {error && <Notice tone="error">{error}</Notice>}
              <div className="tp-row"><Button type="submit" loading={busy}>Confirm</Button><button type="button" className="tp-link" onClick={() => { setStep('address'); setError(undefined); }}>Back</button></div>
            </form>
          </Panel>
        )}
        {step === 'done' && (
          <Panel title="Your email has changed">
            <p className="break-words">From now on, sign-in codes, reminders and receipts go to {address}. We’ve told your old address too, in case this wasn’t you, and signed out your other devices.</p>
            <Link href="/account/security" className="tp-b">Back to security</Link>
          </Panel>
        )}
      </div>
      <div>
        <Panel title="Can’t open your old email?">
          <p>You don’t need it, because you’re already signed in. If you sign in with Google, the Google account you’ve used before keeps working too. Message us if someone else can open it.</p>
          <Link href={messageLink('account')} className="tp-link">Message us</Link>
        </Panel>
        <Panel title="Missing our emails?">
          <ul className="tp-dots">
            <li>Look in your spam folder and mark us as “not spam”.</li>
            <li>Clear some space if your inbox is full.</li>
            <li>You can always see them here, under <Link href="/notifications" className="font-semibold underline">Notifications</Link>.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
