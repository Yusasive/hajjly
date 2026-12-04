'use client';

import type { CohortAdminView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Blockers, CohortFacts } from '@/components/console/cohort-facts';
import { PageHeader } from '@/components/console/shell';
import { api } from '@/lib/api';

export default function OperatorCohort() {
  const { id } = useParams<{ id: string }>();
  const cohort = useQuery({ queryKey: ['operator', 'cohort', id], queryFn: () => api<CohortAdminView>(`/operator/cohorts/${id}`) });
  if (!cohort.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <PageHeader title={cohort.data.title} subtitle={cohort.data.status === 'DRAFT' ? 'Waiting for Hajjly to review and publish.' : undefined} />
      <div className="flex flex-col gap-6">
        <Blockers blockers={cohort.data.publishBlockers} />
        <CohortFacts cohort={cohort.data} />
      </div>
    </>
  );
}
