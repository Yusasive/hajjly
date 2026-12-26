'use client';

import type { MfaChallenge, MfaEnrolment, SessionResult } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useEffect, useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { CodeInput } from './code-input';

/** Second factor: required for staff and operators (first sign-in shows a QR code), optional for travellers. */
export function MfaStep({ challenge, onSession, onRestart }: { challenge: MfaChallenge; onSession: (session: SessionResult) => void; onRestart: () => void }) {
  const [enrolment, setEnrolment] = useState<MfaEnrolment & { qr?: string }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [recovery, setRecovery] = useState(false);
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
      onSession(session);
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
        if (recovery ? code.trim() : /^\d{6}$/.test(code)) void verify(code.trim());
        else setError(recovery ? 'Enter one of your recovery codes.' : 'Enter the 6-digit code from your authenticator app.');
      }}
    >
      <div>
        <h1 className="text-[clamp(38px,4vw,54px)]">{challenge.enrolmentRequired ? 'Set up your authenticator' : recovery ? 'Recovery code' : 'Authenticator code'}</h1>
        <p className="mt-2 text-ink/70">
          {challenge.enrolmentRequired
            ? 'Staff and operator accounts need a second step. Scan this with Google Authenticator, 1Password or a similar app, then enter the code it shows.'
            : recovery
              ? 'Enter one of the codes you saved when you set up two-step sign-in. Each works once.'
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

      {recovery ? (
        <Field label="Recovery code" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" maxLength={9} value={code} onChange={(e) => setCode(e.target.value)} />
      ) : (
      <CodeInput
        value={code}
        onChange={setCode}
        onComplete={(v) => {
          if (!busy) void verify(v);
        }}
        errorId={error ? 'mfa-error' : undefined}
      />
      )}
      {error && (
        <div id="mfa-error">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <Button type="submit" block loading={busy}>
        Continue
      </Button>
      {!challenge.enrolmentRequired && (
        <Button type="button" variant="ghost" onClick={() => { setRecovery(!recovery); setCode(''); setError(undefined); }}>
          {recovery ? 'Use my authenticator app' : 'Lost your phone? Use a recovery code'}
        </Button>
      )}
      <Button type="button" variant="ghost" onClick={onRestart}>
        Start again
      </Button>
    </form>
  );
}
