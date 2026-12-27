'use client';

import type { BookingView, WaitingCount } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { useMe } from '@/lib/session';

/** T-05 / T-06 entry point. Sends signed-out or not-yet-onboarded travellers through sign-up first. */
export function BookAction({ cohortId, slug, access, bookable, full = false }: { cohortId: string; slug: string; access: 'OPEN' | 'APPLICATION'; bookable: boolean; /** Every seat is taken, but people can wait for one. */ full?: boolean }) {
  const router = useRouter();
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; bookingId?: string }>();
  const [waitFor, setWaitFor] = useState(full); // also when others are already ahead of them for a free seat
  const here = `/cohorts/${slug}`;
  const listed = waitFor && access === 'OPEN';
  const label = access === 'APPLICATION' ? (full ? 'Apply for the waiting list' : 'Apply to join') : listed ? 'Join the waiting list' : 'Reserve a seat';
  const waiting = useQuery({ queryKey: ['waiting', cohortId], queryFn: () => api<WaitingCount>(`/cohorts/${cohortId}/waiting-list`), enabled: waitFor && me.data?.role === 'TRAVELLER' }).data?.waiting;

  if (!bookable && !full) return <Button block disabled>Not taking bookings</Button>;
  if (me.data && me.data.role !== 'TRAVELLER') return <p className="text-center text-sm text-ink/60">Signed in as staff. Travellers book from their own account.</p>;

  const start = async () => {
    setError(undefined);
    if (!me.data) return router.push(`/auth?next=${encodeURIComponent(here)}`);
    if (!me.data.onboardedAt) return router.push(`/onboarding?next=${encodeURIComponent(here)}`);
    if (access === 'APPLICATION') return router.push(`${here}/apply`);

    setBusy(true);
    try {
      const booking = await api<BookingView>(`/cohorts/${cohortId}/${listed ? 'waiting-list' : 'reservations'}`, { method: 'POST' });
      router.push(`/bookings/${booking.id}`);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiClientError && err.code === 'PRECONDITION_FAILED') return router.push(`/onboarding?next=${encodeURIComponent(here)}`);
      if (!listed && err instanceof ApiClientError && err.code === 'COHORT_FULL') setWaitFor(true);
      setError({ text: err instanceof Error ? err.message : 'Something went wrong.', bookingId: err instanceof ApiClientError ? (err.details.bookingId as string | undefined) : undefined });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {waitFor && (
        <p>
          {waiting === undefined ? 'Every seat is taken for now.' : waiting === 0 ? 'Every seat is taken. Nobody’s waiting yet.' : `Every seat is taken. ${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting.`}{' '}
          Joining is free, and a seat goes to whoever’s waited longest.
        </p>
      )}
      <Button block loading={busy} onClick={start}>{label}</Button>
      {error && (
        <Notice tone="error">
          {error.text} {error.bookingId && <Link className="font-medium underline" href={`/bookings/${error.bookingId}`}>View your booking</Link>}
        </Notice>
      )}
    </div>
  );
}
