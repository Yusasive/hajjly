'use client';

import type { BookingView, PaymentStart } from '@hajjly/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, idempotencyKey } from './api';

/** Opens the payment partner's page. The same choice reuses its key, so a double click cannot open two checkouts. */
export function useCheckout(bookingId: string) {
  const keys = useRef(new Map<string, string>());
  return useCallback(
    async (pay: 'NEXT' | 'ALL', choice: string, email?: string) => {
      const name = `${pay} ${choice} ${email ?? ''}`;
      const key = keys.current.get(name) ?? idempotencyKey();
      keys.current.set(name, key);
      try {
        const start = await api<PaymentStart>(`/bookings/${bookingId}/payments`, { method: 'POST', body: { pay, ...(email ? { email } : {}) }, headers: { 'idempotency-key': key } });
        window.location.assign(start.authorizationUrl);
      } catch (err) {
        keys.current.delete(name);
        throw err;
      }
    },
    [bookingId],
  );
}

export type PaymentReturn = 'checking' | 'done' | 'waiting' | undefined;

/** Back from checkout with ?reference=: confirm it now instead of waiting for the webhook. */
export function usePaymentReturn(bookingId: string, path: string): [PaymentReturn, () => void] {
  const reference = useSearchParams().get('reference');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [state, setState] = useState<PaymentReturn>(reference ? 'checking' : undefined);
  useEffect(() => {
    if (!reference) return;
    setState('checking');
    api<BookingView>(`/bookings/${bookingId}/payments/verify`, { method: 'POST', body: { reference } })
      .then((b) => {
        queryClient.setQueryData(['booking', bookingId], b);
        void queryClient.invalidateQueries({ queryKey: ['bookings'] });
        setState(b.payments.some((p) => p.reference === reference) ? 'done' : 'waiting');
      })
      .catch(() => setState('waiting')) // the webhook or stale check will still apply it
      .finally(() => router.replace(path));
  }, [reference, bookingId, path, queryClient, router]);
  return [state, () => setState(undefined)];
}
