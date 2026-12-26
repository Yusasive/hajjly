'use client';

import type { CodeRequestResult, MfaChallenge, SessionResult, SignInResult } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, ApiClientError } from '@/lib/api';
import { applyServerErrors } from '@/lib/form-errors';
import { homeFor } from '@/lib/routing';
import { meQueryKey } from '@/lib/session';
import { CodeInput } from './code-input';
import { GoogleSsoButton } from './google-sso-button';
import { MfaStep } from './mfa-step';

type Step =
  | { kind: 'email'; email?: string }
  | { kind: 'code'; email: string; resendAt: number }
  | { kind: 'mfa'; challenge: MfaChallenge };

const messageOf = (err: unknown) => (err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');

/** Emails a code and returns when the next one can be requested. */
async function requestCode(email: string): Promise<number> {
  const sent = await api<CodeRequestResult>('/auth/code/request', { method: 'POST', body: { email } });
  return Date.now() + sent.resendAfterSeconds * 1000;
}

/** One flow for signing up and signing in: email, then code. Staff, operators and anyone with two-step sign-in then use their authenticator. */
export function SignInFlow() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>({ kind: 'email' });

  const completeSession = useCallback(
    (session: SessionResult) => {
      queryClient.setQueryData(meQueryKey, session.user);
      router.replace(homeFor(session.user, session.needsOnboarding, next));
    },
    [next, queryClient, router],
  );

  const onResult = useCallback((result: SignInResult) => (result.kind === 'MFA_REQUIRED' ? setStep({ kind: 'mfa', challenge: result }) : completeSession(result)), [completeSession]);

  if (step.kind === 'mfa') return <MfaStep challenge={step.challenge} onSession={completeSession} onRestart={() => setStep({ kind: 'email' })} />;
  if (step.kind === 'code') {
    return (
      <CodeStep
        email={step.email}
        resendAt={step.resendAt}
        onResent={(resendAt) => setStep({ ...step, resendAt })}
        onBack={() => setStep({ kind: 'email', email: step.email })}
        onResult={onResult}
      />
    );
  }
  return <EmailStep defaultEmail={step.email} onResult={onResult} onSent={(email, resendAt) => setStep({ kind: 'code', email, resendAt })} />;
}

function EmailStep({
  defaultEmail,
  onSent,
  onResult,
}: {
  defaultEmail?: string;
  onSent: (email: string, resendAt: number) => void;
  onResult: (result: SignInResult) => void;
}) {
  const [serverError, setServerError] = useState<string>();
  const form = useForm<{ email: string }>({ defaultValues: { email: defaultEmail ?? '' } });

  const submit = form.handleSubmit(async (values) => {
    setServerError(undefined);
    const email = values.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      form.setError('email', { message: 'Enter a valid email address.' });
      return;
    }
    try {
      onSent(email, await requestCode(email));
    } catch (err) {
      // A code went to this address less than a minute ago: let them type it in.
      if (err instanceof ApiClientError && err.code === 'OTP_RESEND_TOO_SOON') {
        onSent(email, Date.now() + Number(err.details.retryAfterSeconds ?? 60) * 1000);
        return;
      }
      setServerError(applyServerErrors(err, form.setError, ['email']));
    }
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[clamp(38px,4vw,54px)]">Welcome to Hajjly</h1>
        <p className="mt-2 text-ink/70">Sign in or create an account. There’s no password to remember.</p>
      </div>

      <GoogleSsoButton onSuccess={onResult} onError={setServerError} />

      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={form.formState.errors.email?.message}
          {...form.register('email', { required: 'Enter your email address.' })}
        />
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <Button type="submit" block loading={form.formState.isSubmitting}>
          Email me a code
        </Button>
      </form>
    </div>
  );
}

function CodeStep({
  email,
  resendAt,
  onResent,
  onBack,
  onResult,
}: {
  email: string;
  resendAt: number;
  onResent: (resendAt: number) => void;
  onBack: () => void;
  onResult: (result: SignInResult) => void;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const waitSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const verify = async (value: string) => {
    if (submitting) return;
    setSubmitting(true);
    setError(undefined);
    try {
      onResult(await api<SignInResult>('/auth/code/verify', { method: 'POST', body: { email, code: value } }));
    } catch (err) {
      setError(messageOf(err));
      setCode('');
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setError(undefined);
    setCode('');
    try {
      onResent(await requestCode(email));
    } catch (err) {
      setError(messageOf(err));
    }
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) void verify(code);
        else setError('Enter the six-digit code.');
      }}
    >
      <div>
        <h1 className="text-[clamp(38px,4vw,54px)]">Check your email</h1>
        <p className="mt-2 text-ink/70">
          Type the six-digit code we just sent to <span className="inline-block max-w-full font-medium break-words text-ink">{email}</span>.
        </p>
      </div>

      <CodeInput value={code} onChange={setCode} onComplete={verify} errorId={error ? 'code-error' : undefined} />
      {error && (
        <div id="code-error">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      <Button type="submit" block loading={submitting}>
        Continue
      </Button>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Button type="button" variant="ghost" className="px-0 underline" disabled={waitSeconds > 0} onClick={resend}>
          {waitSeconds > 0 ? `Send a new code in ${waitSeconds}s` : 'Send a new code'}
        </Button>
        <Button type="button" variant="ghost" className="px-0 underline" onClick={onBack}>
          Use a different way
        </Button>
      </div>
    </form>
  );
}
