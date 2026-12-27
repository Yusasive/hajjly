'use client';

import type { MfaEnrolment, RecoveryCodes, TwoStepStatus } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageLink } from '@/lib/traveller';
import { errorText, Loading, Panel, Tag } from './ui';

type Step = 'idle' | 'scan' | 'code' | 'codes' | 'renew' | 'off';

/** Set up, renew or turn off the authenticator app. Every change needs a code. Operators (`required`) set it up as they first sign in, and cannot turn it off. */
export function TwoStep({ required = false }: { required?: boolean }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['me', 'two-step'], queryFn: () => api<TwoStepStatus>('/me/two-step') });
  const [step, setStep] = useState<Step>('idle');
  const [setup, setSetup] = useState<{ secret: string; qr: string }>();
  const [codes, setCodes] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const go = (to: Step) => { setStep(to); setCode(''); setError(undefined); setCopied(false); };
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await job();
    } catch (err) {
      setError(errorText(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const start = () =>
    run(async () => {
      const e = await api<MfaEnrolment>('/me/two-step/start', { method: 'POST' });
      const QR = await import('qrcode'); // only downloaded here
      setSetup({ secret: e.secret, qr: await QR.toString(e.otpauthUrl, { type: 'svg', margin: 1, width: 208 }) });
      go('scan');
    });
  const submit = (path: 'confirm' | 'recovery-codes' | 'off') => (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setError('Enter all 6 digits from the app.');
    void run(async () => {
      const res = await api<RecoveryCodes | undefined>(`/me/two-step/${path}`, { method: 'POST', body: { code: code.trim() } });
      if (res) setCodes(res.codes);
      go(res ? 'codes' : 'idle');
      await queryClient.invalidateQueries({ queryKey: ['me', 'two-step'] });
    });
  };
  const codeForm = (path: Parameters<typeof submit>[0], yes: string, no: string, back: () => void) => (
    <form onSubmit={submit(path)} noValidate className="flex flex-col gap-4">
      <Field label={path === 'confirm' ? '6-digit code' : '6-digit code, or a recovery code'} inputMode={path === 'confirm' ? 'numeric' : 'text'} autoComplete="one-time-code" maxLength={path === 'confirm' ? 6 : 9} value={code} error={error} onChange={(e) => setCode(e.target.value)} />
      <div className="tp-row">
        <Button type="submit" className="tp-dark" loading={busy}>{yes}</Button>
        <button type="button" className="tp-link" onClick={back}>{no}</button>
      </div>
    </form>
  );
  const on = status.data?.enabled;

  return (
    <Panel>
      <div className="tp-row justify-between"><h2>Two-step sign-in</h2>{status.data && <Tag tone={on ? 'good' : undefined}>{on ? 'On' : 'Off'}</Tag>}</div>
      <div aria-live="polite" className="flex flex-col gap-4">
        {status.isLoading && <Loading />}
        {status.error && <Notice tone="error">{errorText(status.error)}</Notice>}
        {step === 'idle' && status.data && !on && required && <p>Sign out and in again. We’ll help you set it up.</p>}
        {step === 'idle' && status.data && !on && !required && (
          <>
            <p>After Google or your email code, we’ll also ask for a 6-digit code from an app on your phone. Someone who gets into your email still can’t get in here.</p>
            <p className="tp-soft">You’ll need an authenticator app, such as Google Authenticator or Microsoft Authenticator. Both are free.</p>
            {error && <Notice tone="error">{error}</Notice>}
            <Button className="tp-dark" loading={busy} onClick={start}>Set it up</Button>
          </>
        )}
        {step === 'scan' && setup && (
          <>
            <strong className="font-semibold">Step 1 of 3. Scan this with your authenticator app</strong>
            <div className="tp-row">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;utf8,${encodeURIComponent(setup.qr)}`} alt="QR code for your authenticator app" width={208} height={208} className="rounded-2xl bg-white" />
              <p className="min-w-0 flex-1 basis-48">On your phone now? Type this key into the app instead:<br /><strong className="font-semibold break-words">{setup.secret.match(/.{1,4}/g)!.join(' ')}</strong></p>
            </div>
            <div className="tp-row">
              <button type="button" className="tp-b tp-dark" onClick={() => go('code')}>I’ve added it</button>
              <button type="button" className="tp-link" onClick={() => go('idle')}>Not now</button>
            </div>
          </>
        )}
        {step === 'code' && (
          <>
            <strong className="font-semibold">Step 2 of 3. Enter the code the app shows</strong>
            {codeForm('confirm', 'Check code', 'Back', () => go('scan'))}
          </>
        )}
        {step === 'codes' && (
          <>
            <strong className="font-semibold">{setup ? 'Step 3 of 3. Save your recovery codes' : 'Save your recovery codes'}</strong>
            <p>If you lose your phone, one of these gets you in. Each works once. Keep them somewhere that isn’t your phone. We can’t show them again.</p>
            <ul className="tp-codes">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <div className="tp-row">
              <button type="button" className="tp-b tp-dark" onClick={() => { setCodes([]); setSetup(undefined); go('idle'); }}>I’ve saved them</button>
              <button type="button" className="tp-link" onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied(true), () => setError('We couldn’t copy them. Write them down instead.'))}>{copied ? 'Copied' : 'Copy codes'}</button>
            </div>
            {error && <Notice tone="error">{error}</Notice>}
          </>
        )}
        {step === 'idle' && on && (
          <>
            <p>{required ? 'We ask for a code from your app each time you sign in. It’s always on for operators, to keep travellers’ passports safe.' : 'We’ll ask for a code from your app when you sign in, and before you cancel your seat.'}</p>
            {required && status.data!.recoveryCodesLeft === 0 && <p>Get recovery codes now, while you have your phone. If you lose it, one of them lets you sign in.</p>}
            <p className="tp-soft">{status.data!.recoveryCodesLeft} recovery {status.data!.recoveryCodesLeft === 1 ? 'code' : 'codes'} left. Lost your phone and your codes? <Link href={required ? '/operator/messages' : messageLink('codes')} className="font-semibold underline">Message us</Link>, and we’ll check who you are before letting you back in.</p>
            <div className="tp-row">
              <button type="button" className="tp-b tp-pale" onClick={() => go('renew')}>{status.data!.recoveryCodesLeft ? 'Get new recovery codes' : 'Get recovery codes'}</button>
              {!required && <button type="button" className="tp-link" onClick={() => go('off')}>Turn off</button>}
            </div>
          </>
        )}
        {step === 'renew' && (
          <>
            <strong className="font-semibold">{status.data?.recoveryCodesLeft ? 'Get new recovery codes' : 'Get recovery codes'}</strong>
            <p>{status.data?.recoveryCodesLeft ? 'Your old ones stop working. ' : ''}Enter a code from your app to go ahead.</p>
            {codeForm('recovery-codes', 'Show my codes', 'Not now', () => go('idle'))}
          </>
        )}
        {step === 'off' && (
          <>
            <strong className="font-semibold">Turn off two-step sign-in?</strong>
            <p>Anyone who can open your email could then sign in here. Enter a code from your app to go ahead.</p>
            {codeForm('off', 'Turn off', 'Keep it on', () => go('idle'))}
          </>
        )}
      </div>
    </Panel>
  );
}
