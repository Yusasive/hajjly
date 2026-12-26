'use client';

import type { SeatCount } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { SeatMeter, seatsText } from '@/components/brand/seat-meter';
import { api } from '@/lib/api';

/** The page is cached; the seat count is always fetched live (TRD 12.2). */
export function SeatsLeft({ cohortId, initial }: { cohortId: string; initial: SeatCount }) {
  const { data } = useQuery({ queryKey: ['seats', cohortId], queryFn: () => api<SeatCount>(`/cohorts/${cohortId}/seats`), initialData: initial, refetchInterval: 30_000 });
  if (data.status === 'CANCELLED') return <p className="font-medium text-clay">This cohort has been cancelled.</p>;
  return (
    <div className="hb-stack gap-2.5">
      <SeatMeter capacity={data.capacity} seatsLeft={data.seatsLeft} />
      <p className="font-medium" aria-live="polite">
        {seatsText(data.capacity, data.seatsLeft)}
      </p>
    </div>
  );
}
