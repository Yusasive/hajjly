'use client';

import { normaliseNigerianPhone, type MfaChallenge, type OtpChannel, type OtpRequestResult, type SignInResult } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, ApiClientError } from '@/lib/api';
import { applyServerErrors } from '@/lib/form-errors';
import { homeFor } from '@/lib/routing';
import { meQueryKey } from '@/lib/session';
import { MfaStep } from './mfa-step';

type Step =
  | { kind: 'identify' }
  | { kind: 'code'; channel: OtpChannel; identifier: string; display: string; resendAt: number }
  | { kind: 'mfa'; challenge: MfaChallenge };

export function SignInFlow() {
  const [step, setStep] = useState<Step>({ kind: 'identify' });
  return (
    <Card>
      {step.kind === 'identify' && (
        <IdentifyStep onSent={(channel, identifier, display, resendAfter) => setStep({ kind: 'code', channel, identifier, display, resendAt: Date.now() + resendAfter * 1000 })} />
      )}
      {step.kind === 'code' && (
        <CodeStep
          step={step}
          onBack={() => setStep({ kind: 'identify' })}
          onResent={(resendAt) => setStep({ ...step, resendAt })}
          onMfa={(challenge) => setStep({ kind: 'mfa', challenge })}
        />
      )}
      {step.kind === 'mfa' && <MfaStep challenge={step.challenge} onRestart={() => setStep({ kind: 'identify' })} />}
    </Card>
  );
}

function IdentifyStep({ onSent }: { onSent: (channel: OtpChannel, identifier: string, display: string, resendAfter: number) => void }) {
  const [channel, setChannel] = useState<OtpChannel>('PHONE');
  const [serverError, setServerError] = useState<string>();
  const form = useForm<{ identifier: string }>({ defaultValues: { identifier: '' } });

  const submit = form.handleSubmit(async ({ identifier: raw }) => {
    setServerError(undefined);
    // Light checks here for fast feedback; the API runs the full shared schema.
    const identifier = channel === 'PHONE' ? normaliseNigerianPhone(raw) : raw.trim().toLowerCase();
    if (!identifier || (channel === 'EMAIL' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier))) {
      form.setError('identifier', { message: channel === 'PHONE' ? 'Enter a valid Nigerian mobile number.' : 'Enter a valid email address.' });
      return;
    }
    try {
      const res = await api<OtpRequestResult>('/auth/otp/request', { method: 'POST', body: { channel, identifier } });
      onSent(channel, identifier, raw.trim(), res.resendAfterSeconds);
    } catch (err) {
      setServerError(applyServerErrors(err, form.setError, ['identifier']));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-semibold">Sign in or create an account</h1>
        <p className="mt-2 text-ink/70">We will send you a 6-digit code. No password needed.</p>
      </div>

      <div role="radiogroup" aria-label="How should we reach you?" className="grid grid-cols-2 gap-2 rounded-xl bg-sand-100 p-1">
        {(['PHONE', 'EMAIL'] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={channel === c}
            onClick={() => {
              setChannel(c);
              form.reset({ identifier: '' });
              setServerError(undefined);
            }}
            className={`min-h-11 rounded-lg text-sm font-medium ${channel === c ? 'bg-white text-ink shadow-sm' : 'text-ink/60'}`}
          >
            {c === 'PHONE' ? 'Phone number' : 'Email'}
          </button>
        ))}
      </div>

      <Field
        key={channel}
        label={channel === 'PHONE' ? 'Phone number' : 'Email address'}
        type={channel === 'PHONE' ? 'tel' : 'email'}
        inputMode={channel === 'PHONE' ? 'tel' : 'email'}
        autoComplete={channel === 'PHONE' ? 'tel' : 'email'}
        placeholder={channel === 'PHONE' ? '0803 123 4567' : 'you@example.com'}
        hint={channel === 'PHONE' ? 'Nigerian mobile numbers only for now.' : undefined}
        error={form.formState.errors.identifier?.message}
        {...form.register('identifier', { required: channel === 'PHONE' ? 'Enter your phone number.' : 'Enter your email address.' })}
      />

      {serverError && <Notice tone="error">{serverError}</Notice>}

      <Button type="submit" block loading={form.formState.isSubmitting}>
        Send code
      </Button>
    </form>
  );
}

function CodeStep({
  step,
  onBack,
  onResent,
  onMfa,
}: {
  step: Extract<Step, { kind: 'code' }>;
  onBack: () => void;
  onResent: (resendAt: number) => void;
  onMfa: (challenge: MfaChallenge) => void;
}) {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const waitSeconds = Math.max(0, Math.ceil((step.resendAt - now) / 1000));

  const verify = async (value: string) => {
    setSubmitting(true);
    setError(undefined);
    try {
      const result = await api<SignInResult>('/auth/otp/verify', { method: 'POST', body: { channel: step.channel, identifier: step.identifier, code: value } });
      if (result.kind === 'MFA_REQUIRED') {
        onMfa(result);
        return;
      }
      queryClient.setQueryData(meQueryKey, result.user);
      router.replace(homeFor(result.user, result.needsOnboarding, next));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong.');
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setError(undefined);
    try {
      const res = await api<OtpRequestResult>('/auth/otp/request', { method: 'POST', body: { channel: step.channel, identifier: step.identifier } });
      onResent(Date.now() + res.resendAfterSeconds * 1000);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong.');
    }
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (/^\d{6}$/.test(code)) void verify(code);
        else setError('Enter the 6-digit code.');
      }}
    >
      <div>
        <h1 className="text-3xl font-semibold">Enter your code</h1>
        <p className="mt-2 text-ink/70">
          We sent a 6-digit code to <span className="font-medium text-ink">{step.display}</span>.
        </p>
      </div>

      <Field
        label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
        value={code}
        className="text-center text-2xl tracking-[0.5em]"
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, '').slice(0, 6);
          setCode(v);
          if (v.length === 6 && !submitting) void verify(v);
        }}
      />

      {error && <Notice tone="error">{error}</Notice>}

      <Button type="submit" block loading={submitting}>
        Continue
      </Button>

      <div className="flex items-center justify-between text-sm">
        <Button type="button" variant="ghost" className="min-h-0 px-0" onClick={onBack}>
          Use a different {step.channel === 'PHONE' ? 'number' : 'email'}
        </Button>
        <Button type="button" variant="ghost" className="min-h-0 px-0" disabled={waitSeconds > 0} onClick={resend}>
          {waitSeconds > 0 ? `Resend in ${waitSeconds}s` : 'Resend code'}
        </Button>
      </div>
    </form>
  );
}
