'use client';

import type { CohortAdminView, OperatorBookingRow } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Blockers, CohortFacts } from '@/components/console/cohort-facts';
import { PageHeader, Table } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { api, downloadFile } from '@/lib/api';

/** O-04, O-06: the cohort, its paid travellers and the manifest. */
export default function OperatorCohort() {
  const { id } = useParams<{ id: string }>();
  const cohort = useQuery({ queryKey: ['operator', 'cohort', id], queryFn: () => api<CohortAdminView>(`/operator/cohorts/${id}`) });
  const live = !!cohort.data && cohort.data.status !== 'DRAFT';
  const bookings = useQuery({ queryKey: ['operator', 'cohort', id, 'bookings'], queryFn: () => api<OperatorBookingRow[]>(`/operator/cohorts/${id}/bookings`), enabled: live });
  const [error, setError] = useState<string>();
  const [downloading, setDownloading] = useState(false);

  if (!cohort.data) return <p aria-busy>Loading…</p>;
  const manifest = async () => {
    setDownloading(true);
    setError(undefined);
    try {
      await downloadFile(`/operator/cohorts/${id}/manifest`, 'manifest.csv');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <PageHeader
        title={cohort.data.title}
        subtitle={cohort.data.status === 'DRAFT' ? 'Waiting for Hajjly to review and publish.' : undefined}
        action={live ? <Button variant="secondary" onClick={manifest} loading={downloading}>Download manifest (CSV)</Button> : undefined}
      />
      <div className="flex flex-col gap-6">
        {error && <Notice tone="error">{error}</Notice>}
        {live && (
          <section className="flex flex-col gap-3">
            <h2 className="font-sans text-lg font-semibold">Paid travellers</h2>
            <Table head={['Traveller', 'Stage', 'Documents approved', 'Your decision']} empty={bookings.data?.length === 0}>
              {bookings.data?.map((b) => (
                <tr key={b.bookingId}>
                  <td className="px-4 py-3">
                    <Link href={`/operator/bookings/${b.bookingId}`} className="font-medium text-pine underline">{b.traveller.name}</Link>
                    <p className="text-xs text-ink/60">{b.reference}</p>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={b.stage ?? 'MISSING'} /></td>
                  <td className="px-4 py-3">{b.documents.approved} of {b.documents.required}</td>
                  <td className="px-4 py-3">{b.operatorDecision ? <StatusBadge status={b.operatorDecision} /> : <span className="text-ink/50">Not yet</span>}</td>
                </tr>
              ))}
            </Table>
            <p className="text-xs text-ink/60">You see travellers once they have paid. The manifest lists each traveller and the status of every checklist item; open files from each traveller’s page. Every download and view is recorded.</p>
          </section>
        )}
        <Blockers blockers={cohort.data.publishBlockers} />
        <CohortFacts cohort={cohort.data} />
      </div>
    </>
  );
}
