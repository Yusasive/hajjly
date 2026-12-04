'use client';

import type { SeatCount } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** The page is cached; the seat count is always fetched live (TRD 12.2). */
export function SeatsLeft({ cohortId, initial }: { cohortId: string; initial: SeatCount }) {
  const { data } = useQuery({ queryKey: ['seats', cohortId], queryFn: () => api<SeatCount>(`/cohorts/${cohortId}/seats`), initialData: initial, refetchInterval: 30_000 });
  if (data.status === 'CANCELLED') return <p className="font-medium text-clay">This cohort has been cancelled.</p>;
  if (data.seatsLeft === 0) return <p className="font-medium text-clay">Full: all {data.capacity} seats are taken.</p>;
  return (
    <p className="font-medium text-pine" aria-live="polite">
      {data.seatsLeft} of {data.capacity} seats left
    </p>
  );
}
