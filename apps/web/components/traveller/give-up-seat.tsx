'use client';

import type { BookingView, RefundQuote, TwoStepStatus } from '@hajjly/shared';
import { Button, Field, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, ApiClientError, idempotencyKey } from '@/lib/api';
import { naira } from '@/lib/format';
import { errorText, Facts, Panel } from './ui';

/** The exact refund first, then a clear yes. With two-step sign-in on, a code too. */
export function GiveUpSeat({ booking: b, title = 'Give up your seat', now, tick }: { booking: BookingView; title?: string; /** Ask them to tick that they have seen the figure. */ tick?: boolean; /** They already chose this: show the figure straight away. */ now?: { yes: string; no: string; onNo: () => void } }) {
  const queryClient = useQueryClient();
  const [quote, setQuote] = useState<RefundQuote>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [seen, setSeen] = useState(false);
  const key = useRef('');
  const twoStep = useQuery({ queryKey: ['me', 'two-step'], queryFn: () => api<TwoStepStatus>('/me/two-step'), enabled: !!quote });

  const load = async () => {
    setQuote(await api<RefundQuote>(`/bookings/${b.id}/refund-quote`));
    key.current = idempotencyKey();
  };
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await job();
    } catch (err) {
      setError(errorText(err));
      key.current = idempotencyKey();
      // The amount depends on the day: show the new figure before asking again.
      if (err instanceof ApiClientError && err.status === 409) await load().then(() => setSeen(false)).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () =>
    run(async () => {
      if (tick && !seen) return setError('Tick the box first.');
      if (twoStep.data?.enabled && !code.trim()) return setError('Enter the code from your authenticator app.');
      const done = await api<BookingView>(`/bookings/${b.id}/cancel-seat`, {
        method: 'POST',
        body: { expectedRefundMinor: quote!.calculation.amountMinor, ...(code.trim() ? { code: code.trim() } : {}) },
        headers: { 'idempotency-key': key.current },
      });
      queryClient.setQueryData(['booking', b.id], done);
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    });

  const straightAway = !!now;
  useEffect(() => {
    if (straightAway) void run(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, []);

  const amount = (amountMinor: string) => naira({ amountMinor, currency: b.price.total.currency });
  const kept = quote?.calculation.keptMinor ?? '0';
  return (
    <Panel title={title}>
      {!quote ? (
        <>
          <p>We’ll show what you’d get back before anything is cancelled.</p>
          {error && <Notice tone="error">{error}</Notice>}
          <Button className="tp-pale" loading={busy} onClick={() => run(load)}>See my refund</Button>
        </>
      ) : (
        <div className="ui-rise flex flex-col gap-4" aria-live="polite">
          <Facts
            rows={[
              ['Paid for your seat', naira(quote.paid)],
              ...(kept !== '0' ? [['Kept under the terms', `${amount(kept)}, not refunded`] as [string, string]] : []),
              ...(quote.charges.amountMinor !== '0' ? [['Transaction charges', `${naira(quote.charges)}, not refunded`] as [string, string]] : []),
            ]}
            total={['You’d get back', amount(quote.calculation.amountMinor)]}
          />
          <p>{quote.calculation.explanation}</p>
          <p className="tp-soft">It goes back to the card or account you paid from. {b.status === 'PAID' && ' Once you cancel, someone else can take your seat.'}</p>
          {tick && (
            <label className="tp-check">
              <input type="checkbox" checked={seen} onChange={(e) => { setSeen(e.target.checked); setError(undefined); }} />
              <span>I’ve seen what I’d get back, and I want to give up my seat.</span>
            </label>
          )}
          {twoStep.data?.enabled && <Field label="Code from your authenticator app" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} hint="Or one of your recovery codes." />}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="tp-row">
            <Button className="tp-dark" loading={busy} disabled={twoStep.isLoading} onClick={cancel}>{now?.yes ?? 'Cancel my seat'}</Button>
            <button type="button" className="tp-link" onClick={() => { if (now) return now.onNo(); setQuote(undefined); setError(undefined); setCode(''); }}>{now?.no ?? 'Keep my seat'}</button>
          </div>
        </div>
      )}
    </Panel>
  );
}
