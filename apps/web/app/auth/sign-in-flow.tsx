'use client';

import type { CodeRequestResult, MfaChallenge, RegisterResult, SessionResult, SignInResult } from '@hajjly/shared';
import { Button, Card, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, ApiClientError } from '@/lib/api';
import { applyServerErrors } from '@/lib/form-errors';
import { homeFor } from '@/lib/routing';
import { meQueryKey } from '@/lib/session';
import { GoogleSsoButton } from './google-sso-button';
import { MfaStep } from './mfa-step';

type Step =
  | { kind: 'auth'; mode: 'signin' | 'signup'; notice?: string }
  | { kind: 'verify'; email: string; resendAt: number }
  | { kind: 'forgot'; email?: string }
  | { kind: 'reset'; email: string; resendAt: number }
  | { kind: 'mfa'; challenge: MfaChallenge };

export function SignInFlow() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>({ kind: 'auth', mode: 'signin' });

  const completeSession = useCallback(
    (session: SessionResult) => {
      queryClient.setQueryData(meQueryKey, session.user);
      router.replace(homeFor(session.user, session.needsOnboarding, next));
    },
    [next, queryClient, router],
  );

  return (
    <Card>
      {step.kind === 'auth' && (
        <AuthStep
          mode={step.mode}
          notice={step.notice}
          onModeChange={(mode) => setStep({ kind: 'auth', mode })}
          onSession={completeSession}
          onMfa={(challenge) => setStep({ kind: 'mfa', challenge })}
          onVerifyNeeded={(email, resendAfter) => setStep({ kind: 'verify', email, resendAt: Date.now() + resendAfter * 1000 })}
          onForgot={(email) => setStep({ kind: 'forgot', email })}
        />
      )}
      {step.kind === 'verify' && (
        <VerifyEmailStep
          email={step.email}
          resendAt={step.resendAt}
          onBack={() => setStep({ kind: 'auth', mode: 'signin' })}
          onResent={(resendAt) => setStep({ ...step, resendAt })}
          onSession={completeSession}
        />
      )}
      {step.kind === 'forgot' && (
        <ForgotPasswordStep
          defaultEmail={step.email}
          onBack={() => setStep({ kind: 'auth', mode: 'signin' })}
          onSent={(email, resendAfter) => setStep({ kind: 'reset', email, resendAt: Date.now() + resendAfter * 1000 })}
        />
      )}
      {step.kind === 'reset' && (
        <ResetPasswordStep
          email={step.email}
          resendAt={step.resendAt}
          onBack={() => setStep({ kind: 'auth', mode: 'signin' })}
          onResent={(resendAt) => setStep({ ...step, resendAt })}
          onDone={() => setStep({ kind: 'auth', mode: 'signin', notice: 'Password updated. Sign in with your new password.' })}
        />
      )}
      {step.kind === 'mfa' && <MfaStep challenge={step.challenge} onRestart={() => setStep({ kind: 'auth', mode: 'signin' })} />}
    </Card>
  );
}

function AuthStep({
  mode,
  notice,
  onModeChange,
  onSession,
  onMfa,
  onVerifyNeeded,
  onForgot,
}: {
  mode: 'signin' | 'signup';
  notice?: string;
  onModeChange: (mode: 'signin' | 'signup') => void;
  onSession: (session: SessionResult) => void;
  onMfa: (challenge: MfaChallenge) => void;
  onVerifyNeeded: (email: string, resendAfter: number) => void;
  onForgot: (email?: string) => void;
}) {
  const [serverError, setServerError] = useState<string>();
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>();
  const form = useForm<{ email: string; password: string; firstName: string; lastName: string }>({
    defaultValues: { email: '', password: '', firstName: '', lastName: '' },
  });

  const submit = form.handleSubmit(async (values) => {
    setServerError(undefined);
    setUnverifiedEmail(undefined);
    const email = values.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      form.setError('email', { message: 'Enter a valid email address.' });
      return;
    }

    if (mode === 'signin') {
      try {
        const result = await api<SignInResult>('/auth/login', { method: 'POST', body: { email, password: values.password } });
        if (result.kind === 'MFA_REQUIRED') {
          onMfa(result);
          return;
        }
        onSession(result);
      } catch (err) {
        if (err instanceof ApiClientError && err.code === 'EMAIL_NOT_VERIFIED') {
          setUnverifiedEmail(email);
          setServerError(err.message);
          return;
        }
        setServerError(applyServerErrors(err, form.setError, ['email', 'password']));
      }
      return;
    }

    try {
      const res = await api<RegisterResult>('/auth/register', {
        method: 'POST',
        body: {
          email,
          password: values.password,
          ...(values.firstName.trim() ? { firstName: values.firstName.trim() } : {}),
          ...(values.lastName.trim() ? { lastName: values.lastName.trim() } : {}),
        },
      });
      onVerifyNeeded(res.email, res.resendAfterSeconds);
    } catch (err) {
      setServerError(applyServerErrors(err, form.setError, ['email', 'password', 'firstName', 'lastName']));
    }
  });

  const resendAndVerify = async () => {
    if (!unverifiedEmail) return;
    try {
      const res = await api<CodeRequestResult>('/auth/verify-email/resend', { method: 'POST', body: { email: unverifiedEmail } });
      onVerifyNeeded(unverifiedEmail, res.resendAfterSeconds);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Could not send verification code.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-semibold">{mode === 'signin' ? 'Sign in to Hajjly' : 'Create your account'}</h1>
        <p className="mt-2 text-ink/70">
          {mode === 'signin'
            ? 'Use your email and password, or continue with Google.'
            : 'Sign up with email and password, or continue with Google.'}
        </p>
      </div>

      <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 gap-2 rounded-xl bg-sand-100 p-1">
        {(['signin', 'signup'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              onModeChange(m);
              setServerError(undefined);
              setUnverifiedEmail(undefined);
              form.clearErrors();
            }}
            className={`min-h-11 rounded-lg text-sm font-medium ${mode === m ? 'bg-white text-ink shadow-sm' : 'text-ink/60'}`}
          >
            {m === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        ))}
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}

      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {mode === 'signup' && (
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="First name"
              autoComplete="given-name"
              placeholder="Aisha"
              error={form.formState.errors.firstName?.message}
              {...form.register('firstName')}
            />
            <Field
              label="Last name"
              autoComplete="family-name"
              placeholder="Bello"
              error={form.formState.errors.lastName?.message}
              {...form.register('lastName')}
            />
          </div>
        )}

        <Field
          label="Email address"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={form.formState.errors.email?.message}
          {...form.register('email', { required: 'Enter your email address.' })}
        />

        <Field
          label="Password"
          type="password"
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
          placeholder={mode === 'signup' ? 'At least 8 characters with a number' : '••••••••'}
          hint={mode === 'signup' ? 'At least 8 characters, including a letter and a number.' : undefined}
          error={form.formState.errors.password?.message}
          {...form.register('password', { required: 'Enter your password.' })}
        />

        {mode === 'signin' && (
          <div className="flex justify-end">
            <Button type="button" variant="ghost" className="min-h-0 px-0 text-sm" onClick={() => onForgot(form.getValues('email'))}>
              Forgot password?
            </Button>
          </div>
        )}

        {serverError && (
          <Notice tone="error">
            <div className="flex flex-col gap-2">
              <span>{serverError}</span>
              {unverifiedEmail && (
                <Button type="button" variant="ghost" className="min-h-0 self-start px-0 underline" onClick={resendAndVerify}>
                  Send verification code to {unverifiedEmail}
                </Button>
              )}
            </div>
          </Notice>
        )}

        <Button type="submit" block loading={form.formState.isSubmitting}>
          {mode === 'signin' ? 'Sign in' : 'Create account'}
        </Button>
      </form>

      <GoogleSsoButton onSuccess={onSession} onError={setServerError} />
    </div>
  );
}

function VerifyEmailStep({
  email,
  resendAt,
  onBack,
  onResent,
  onSession,
}: {
  email: string;
  resendAt: number;
  onBack: () => void;
  onResent: (resendAt: number) => void;
  onSession: (session: SessionResult) => void;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const waitSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const verify = async (value: string) => {
    setSubmitting(true);
    setError(undefined);
    try {
      const session = await api<SessionResult>('/auth/verify-email', { method: 'POST', body: { email, code: value } });
      onSession(session);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong.');
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setError(undefined);
    try {
      const res = await api<CodeRequestResult>('/auth/verify-email/resend', { method: 'POST', body: { email } });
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
        <h1 className="text-3xl font-semibold">Verify your email</h1>
        <p className="mt-2 text-ink/70">
          We sent a 6-digit verification code to <span className="font-medium text-ink">{email}</span>.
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
        Verify and continue
      </Button>

      <div className="flex items-center justify-between text-sm">
        <Button type="button" variant="ghost" className="min-h-0 px-0" onClick={onBack}>
          Back to sign in
        </Button>
        <Button type="button" variant="ghost" className="min-h-0 px-0" disabled={waitSeconds > 0} onClick={resend}>
          {waitSeconds > 0 ? `Resend in ${waitSeconds}s` : 'Resend code'}
        </Button>
      </div>
    </form>
  );
}

function ForgotPasswordStep({
  defaultEmail,
  onBack,
  onSent,
}: {
  defaultEmail?: string;
  onBack: () => void;
  onSent: (email: string, resendAfter: number) => void;
}) {
  const [serverError, setServerError] = useState<string>();
  const form = useForm<{ email: string }>({ defaultValues: { email: defaultEmail ?? '' } });

  const submit = form.handleSubmit(async ({ email: raw }) => {
    setServerError(undefined);
    const email = raw.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      form.setError('email', { message: 'Enter a valid email address.' });
      return;
    }
    try {
      const res = await api<CodeRequestResult>('/auth/password/forgot', { method: 'POST', body: { email } });
      onSent(email, res.resendAfterSeconds);
    } catch (err) {
      setServerError(applyServerErrors(err, form.setError, ['email']));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-semibold">Reset your password</h1>
        <p className="mt-2 text-ink/70">Enter your email address and we will send you a 6-digit reset code.</p>
      </div>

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
        Send reset code
      </Button>

      <Button type="button" variant="ghost" className="min-h-0 self-start px-0 text-sm" onClick={onBack}>
        Back to sign in
      </Button>
    </form>
  );
}

function ResetPasswordStep({
  email,
  resendAt,
  onBack,
  onResent,
  onDone,
}: {
  email: string;
  resendAt: number;
  onBack: () => void;
  onResent: (resendAt: number) => void;
  onDone: () => void;
}) {
  const [serverError, setServerError] = useState<string>();
  const [now, setNow] = useState(Date.now());
  const form = useForm<{ code: string; newPassword: string }>({ defaultValues: { code: '', newPassword: '' } });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const waitSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const submit = form.handleSubmit(async ({ code, newPassword }) => {
    setServerError(undefined);
    try {
      await api<void>('/auth/password/reset', { method: 'POST', body: { email, code: code.trim(), newPassword } });
      onDone();
    } catch (err) {
      setServerError(applyServerErrors(err, form.setError, ['code', 'newPassword']));
    }
  });

  const resend = async () => {
    setServerError(undefined);
    try {
      const res = await api<CodeRequestResult>('/auth/password/forgot', { method: 'POST', body: { email } });
      onResent(Date.now() + res.resendAfterSeconds * 1000);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Something went wrong.');
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div>
        <h1 className="text-3xl font-semibold">Set a new password</h1>
        <p className="mt-2 text-ink/70">
          Enter the 6-digit code sent to <span className="font-medium text-ink">{email}</span> and choose a new password.
        </p>
      </div>

      <Field
        label="6-digit reset code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="123456"
        error={form.formState.errors.code?.message}
        {...form.register('code', { required: 'Enter the 6-digit reset code.' })}
      />

      <Field
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters, including a letter and a number."
        error={form.formState.errors.newPassword?.message}
        {...form.register('newPassword', { required: 'Enter a new password.' })}
      />

      {serverError && <Notice tone="error">{serverError}</Notice>}

      <Button type="submit" block loading={form.formState.isSubmitting}>
        Reset password
      </Button>

      <div className="flex items-center justify-between text-sm">
        <Button type="button" variant="ghost" className="min-h-0 px-0" onClick={onBack}>
          Back to sign in
        </Button>
        <Button type="button" variant="ghost" className="min-h-0 px-0" disabled={waitSeconds > 0} onClick={resend}>
          {waitSeconds > 0 ? `Resend in ${waitSeconds}s` : 'Resend code'}
        </Button>
      </div>
    </form>
  );
}
