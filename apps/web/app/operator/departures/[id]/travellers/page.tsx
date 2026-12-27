'use client';

import type { CohortAdminView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { OperatorTravellersView } from '@/components/operator/travellers-view';
import { Loading } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function DepartureTravellersPage() {
  const { id } = useParams<{ id: string }>();
  const cohort = useQuery({ queryKey: ['operator', 'cohort', id], queryFn: () => api<CohortAdminView>(`/operator/cohorts/${id}`) });

  const subtitle = cohort.data
    ? `${cohort.data.title}, ${formatDate(cohort.data.departureDate)} to ${formatDate(cohort.data.returnDate)}.`
    : undefined;

  return (
    <Suspense fallback={<Loading />}>
      <OperatorTravellersView cohortId={id} subtitle={subtitle} />
    </Suspense>
  );
}
