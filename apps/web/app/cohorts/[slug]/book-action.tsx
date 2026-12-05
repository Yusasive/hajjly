'use client';

import type { BookingView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { useMe } from '@/lib/session';

/** T-05 / T-06 entry point. Sends signed-out or not-yet-onboarded travellers through sign-up first. */
export function BookAction({ cohortId, slug, access, bookable }: { cohortId: string; slug: string; access: 'OPEN' | 'APPLICATION'; bookable: boolean }) {
  const router = useRouter();
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; bookingId?: string }>();
  const here = `/cohorts/${slug}`;
  const label = access === 'APPLICATION' ? 'Apply for a seat' : 'Reserve a seat';

  if (!bookable) return <Button block disabled>Not taking bookings</Button>;
  if (me.data && me.data.role !== 'TRAVELLER') return <p className="text-center text-sm text-ink/60">Signed in as staff. Travellers book from their own account.</p>;

  const start = async () => {
    setError(undefined);
    if (!me.data) return router.push(`/auth?next=${encodeURIComponent(here)}`);
    if (!me.data.onboardedAt) return router.push(`/onboarding?next=${encodeURIComponent(here)}`);
    if (access === 'APPLICATION') return router.push(`${here}/apply`);

    setBusy(true);
    try {
      const booking = await api<BookingView>(`/cohorts/${cohortId}/reservations`, { method: 'POST' });
      router.push(`/bookings/${booking.id}`);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiClientError && err.code === 'PRECONDITION_FAILED') return router.push(`/onboarding?next=${encodeURIComponent(here)}`);
      setError({ text: err instanceof Error ? err.message : 'Something went wrong.', bookingId: err instanceof ApiClientError ? (err.details.bookingId as string | undefined) : undefined });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Button block loading={busy} onClick={start}>{label}</Button>
      {error && (
        <Notice tone="error">
          {error.text} {error.bookingId && <a className="font-medium underline" href={`/bookings/${error.bookingId}`}>View your booking</a>}
        </Notice>
      )}
    </div>
  );
}
