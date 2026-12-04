'use client';

import type { MfaChallenge, MfaEnrolment, SessionResult } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { homeFor } from '@/lib/routing';
import { meQueryKey } from '@/lib/session';

/** Second factor for staff and operators (TRD 9.1). First sign-in shows a QR code to enrol. */
export function MfaStep({ challenge, onRestart }: { challenge: MfaChallenge; onRestart: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [enrolment, setEnrolment] = useState<MfaEnrolment & { qr?: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!challenge.enrolmentRequired) return;
    void (async () => {
      try {
        const e = await api<MfaEnrolment>('/auth/mfa/enrol', { method: 'POST', body: { mfaToken: challenge.mfaToken } });
        // Loaded only here, so the QR library never ships on traveller pages.
        const QR = await import('qrcode');
        setEnrolment({ ...e, qr: await QR.toString(e.otpauthUrl, { type: 'svg', margin: 1, width: 200 }) });
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Could not start set-up.');
      }
    })();
  }, [challenge]);

  const verify = async (value: string) => {
    setBusy(true);
    setError(undefined);
    try {
      const session = await api<SessionResult>('/auth/mfa/verify', { method: 'POST', body: { mfaToken: challenge.mfaToken, code: value } });
      queryClient.setQueryData(meQueryKey, session.user);
      router.replace(homeFor(session.user));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong.');
      if (err instanceof ApiClientError && err.status === 401) onRestart();
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (/^\d{6}$/.test(code)) void verify(code);
        else setError('Enter the 6-digit code from your authenticator app.');
      }}
    >
      <div>
        <h1 className="text-3xl font-semibold">{challenge.enrolmentRequired ? 'Set up your authenticator' : 'Authenticator code'}</h1>
        <p className="mt-2 text-ink/70">
          {challenge.enrolmentRequired
            ? 'Staff and operator accounts need a second step. Scan this with Google Authenticator, 1Password or a similar app, then enter the code it shows.'
            : 'Open your authenticator app and enter the current Hajjly code.'}
        </p>
      </div>

      {challenge.enrolmentRequired && (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-sand-100 p-4">
          {enrolment?.qr ? (
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(enrolment.qr)}`} alt="QR code for your authenticator app" width={200} height={200} className="rounded-lg bg-white" />
          ) : (
            <div className="size-[200px] animate-pulse rounded-lg bg-white" aria-busy />
          )}
          {enrolment && (
            <p className="text-center text-xs text-ink/70">
              Cannot scan? Enter this key: <code className="break-all font-mono text-ink">{enrolment.secret}</code>
            </p>
          )}
        </div>
      )}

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
          if (v.length === 6 && !busy) void verify(v);
        }}
      />
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" block loading={busy}>
        Continue
      </Button>
      <Button type="button" variant="ghost" onClick={onRestart}>
        Start again
      </Button>
    </form>
  );
}
