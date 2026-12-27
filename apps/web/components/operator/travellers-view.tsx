'use client';

import type { OperatorTravellerRow } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { TravellerStageChip } from '@/components/operator/ui';
import { ConfirmAction, errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

type FilterKey = 'all' | 'ready' | 'processing' | 'missing' | 'paid';

export function OperatorTravellersView({ cohortId, subtitle }: { cohortId?: string; subtitle?: string }) {
  const searchParams = useSearchParams();
  const initialFilter = (searchParams.get('filter') as FilterKey | null) ?? 'all';
  const [filter, setFilter] = useState<FilterKey>(initialFilter);
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['operator', 'travellers', cohortId ?? 'all'],
    queryFn: () => api<OperatorTravellerRow[]>(cohortId ? `/operator/travellers?cohortId=${cohortId}` : '/operator/travellers'),
  });

  const decide = useMutation({
    mutationFn: ({ bookingId, decision }: { bookingId: string; decision: 'CONFIRM' | 'REJECT' }) =>
      api(`/operator/bookings/${bookingId}/decision`, {
        method: 'POST',
        body: { decision, ...(decision === 'REJECT' ? { reason: 'Not able to take this traveller on this departure.' } : {}) },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operator', 'travellers'] });
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const rows = query.data ?? [];

  const pendingConfirm = useMemo(() => rows.filter((r) => r.needsConfirming), [rows]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      ready: rows.filter((r) => r.stage === 'SENT_TO_OPERATOR').length,
      processing: rows.filter((r) => r.stage === 'VISA_PROCESSING').length,
      missing: rows.filter((r) => r.status === 'PAID' && r.documentsApproved < r.documentsRequired).length,
      paid: rows.filter((r) => r.fullyPaid).length,
    }),
    [rows],
  );

  const filtered = useMemo(() => {
    if (filter === 'ready') return rows.filter((r) => r.stage === 'SENT_TO_OPERATOR');
    if (filter === 'processing') return rows.filter((r) => r.stage === 'VISA_PROCESSING');
    if (filter === 'missing') return rows.filter((r) => r.status === 'PAID' && r.documentsApproved < r.documentsRequired);
    if (filter === 'paid') return rows.filter((r) => r.fullyPaid);
    return rows;
  }, [rows, filter]);

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Travellers">
        {subtitle ?? 'Everyone booked across your departures.'}
      </PageHead>

      {pendingConfirm.length > 0 && (
        <Panel title="New travellers to confirm">
          <p className="tp-soft">
            They’ve paid for a trip people apply for. Tell us if you can take them. Open trips don’t need confirming.
          </p>
          <div className="tp-list">
            {pendingConfirm.map((r) => (
              <div key={r.bookingId} className="tp-item tp-hot">
                <div>
                  <strong>{r.traveller.name}</strong>
                  <p className="tp-soft">
                    {[r.traveller.profession, r.traveller.city].filter(Boolean).join(', ') || r.cohortTitle}
                    {r.paymentsTotal > 1 ? ` · Wants to pay in ${r.paymentsTotal}.` : ''}
                  </p>
                </div>
                <div className="tp-row">
                  <button
                    type="button"
                    className="tp-b tp-dark"
                    disabled={decide.isPending}
                    onClick={() => decide.mutate({ bookingId: r.bookingId, decision: 'CONFIRM' })}
                  >
                    Confirm
                  </button>
                  <ConfirmAction
                    label="Can’t take"
                    question={`${r.traveller.name} has already paid. If you can’t take them, Hajjly will sort out their refund. You can’t undo this.`}
                    yes="Yes, I can’t take them"
                    no="Go back"
                    onConfirm={() => decide.mutateAsync({ bookingId: r.bookingId, decision: 'REJECT' }).then(() => undefined, () => undefined)}
                  />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel>
        <div className="tp-row justify-between">
          <div className="tp-pills" role="group" aria-label="Filter travellers">
            <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              Everyone {counts.all}
            </button>
            <button type="button" aria-pressed={filter === 'ready'} onClick={() => setFilter('ready')}>
              Ready for visa {counts.ready}
            </button>
            <button type="button" aria-pressed={filter === 'processing'} onClick={() => setFilter('processing')}>
              Visa processing {counts.processing}
            </button>
            <button type="button" aria-pressed={filter === 'missing'} onClick={() => setFilter('missing')}>
              Papers missing {counts.missing}
            </button>
            <button type="button" aria-pressed={filter === 'paid'} onClick={() => setFilter('paid')}>
              Paid in full {counts.paid}
            </button>
          </div>
          <div className="tp-row">
            <Link href="/operator/departures" className="tp-link">
              Change departure
            </Link>
            {cohortId && (
              <Link href={`/operator/departures/${cohortId}`} className="tp-link">
                Manifest
              </Link>
            )}
          </div>
        </div>

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Traveller</th>
                <th>Payments</th>
                <th>Papers</th>
                <th>Stage</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="tp-soft">
                    No travellers match this filter right now.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.bookingId}>
                    <td>
                      {r.status === 'PAID' ? <Link href={`/operator/bookings/${r.bookingId}`} className="tp-link">{r.traveller.name}</Link> : r.traveller.name}
                      {!cohortId && <div className="tp-soft text-[15px]">{r.cohortTitle}</div>}
                    </td>
                    <td>
                      {r.status === 'CANCELLED'
                        ? 'Cancelled'
                        : r.fullyPaid
                          ? 'Paid in full'
                          : r.paymentsPaid === 0
                            ? 'Not paid yet'
                            : `${r.paymentsPaid} of ${r.paymentsTotal} payments`}
                    </td>
                    <td>
                      {r.documentsApproved} of {r.documentsRequired}
                    </td>
                    <td>
                      <TravellerStageChip status={r.status} stage={r.stage} decision={r.operatorDecision} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
