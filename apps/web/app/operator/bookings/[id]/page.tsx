'use client';

import type { BookingFileView, Stage, ViewLink } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction, errorText, Facts, Loading, PageHead, Panel, Steps, Tag } from '@/components/traveller/ui';
import { api, ApiClientError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

const VISA_STEPS: { stage: Stage; title: string; text: string }[] = [
  { stage: 'SENT_TO_OPERATOR', title: 'Papers approved', text: 'Checked and approved by Hajjly.' },
  { stage: 'VISA_PROCESSING', title: 'Apply for the visa', text: 'Submit to the embassy and mark as applied.' },
  { stage: 'VISA_APPROVED', title: 'Visa approved', text: 'Record approval once the visa arrives.' },
  { stage: 'READY_TO_TRAVEL', title: 'Ready to travel', text: 'Visa in hand and seat fully paid.' },
];

/** Steps where the operator may have paid for the visa. */
const COSTED: readonly Stage[] = ['VISA_PROCESSING', 'VISA_REFUSED'];

export default function OperatorTravellerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [cost, setCost] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);

  const fileQuery = useQuery({
    queryKey: ['operator', 'file', id],
    queryFn: () => api<BookingFileView>(`/operator/bookings/${id}/file`),
  });

  const stageMutation = useMutation({
    mutationFn: (stage: Stage) => api<BookingFileView>(`/operator/bookings/${id}/stage`, { method: 'POST', body: { stage, ...(COSTED.includes(stage) && cost ? { visaCostMinor: String(Math.round(Number(cost) * 100)) } : {}) } }),
    onSuccess: (updated) => {
      setCost('');
      qc.setQueryData(['operator', 'file', id], updated);
      void qc.invalidateQueries({ queryKey: ['operator', 'travellers'] });
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (fileQuery.isLoading) return <Loading />;
  if (!fileQuery.data) {
    const closed = fileQuery.error instanceof ApiClientError && fileQuery.error.status === 404;
    return (
      <div className="tp-page">
        <PageHead title={closed ? 'You can’t open this traveller' : 'We couldn’t load this traveller'} />
        <Panel>
          <p>{closed ? 'You can see someone’s details once they’ve paid, and for as long as they have a seat with you. They may not have paid yet, or they’ve given up their seat.' : 'Check your connection and try again.'}</p>
          <div className="tp-row">
            {!closed && <button type="button" className="tp-b" onClick={() => void fileQuery.refetch()}>Try again</button>}
            <Link href="/operator/travellers" className="tp-b tp-pale">See all travellers</Link>
          </div>
        </Panel>
      </div>
    );
  }

  const f = fileQuery.data;
  const stageIdx = Math.max(0, VISA_STEPS.findIndex((s) => s.stage === f.stage));
  const currentStep = f.stage === 'SENT_TO_OPERATOR' ? 1 : f.stage === 'VISA_PROCESSING' ? 2 : f.stage === 'VISA_APPROVED' ? 3 : f.stage === 'READY_TO_TRAVEL' ? 4 : 0;

  const openDocument = async (docId: string) => {
    setOpeningId(docId);
    try {
      const res = await api<ViewLink>(`/documents/${docId}/view-url`);
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(errorText(e, 'Could not open this document.'));
    } finally {
      setOpeningId(null);
    }
  };

  const nextAction = f.nextStages.includes('VISA_PROCESSING')
    ? { stage: 'VISA_PROCESSING' as Stage, label: 'I’ve applied for their visa' }
    : f.nextStages.includes('VISA_APPROVED')
      ? { stage: 'VISA_APPROVED' as Stage, label: 'Mark visa approved' }
      : f.nextStages.includes('READY_TO_TRAVEL')
        ? { stage: 'READY_TO_TRAVEL' as Stage, label: 'Mark ready to travel' }
        : null;

  return (
    <div className="tp-page">
      <div>
        <Link href={`/operator/departures/${f.cohort.id}/travellers`} className="tp-link">
          Back to travellers
        </Link>
        <PageHead title={f.traveller.name}>
          {f.cohort.title} · Booking {f.reference}
        </PageHead>
      </div>


      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.9fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="Their visa">
            <Steps items={VISA_STEPS.map((s) => ({ title: s.title, text: s.text }))} current={currentStep} label="Visa progress" />
            {nextAction ? (
              <div className="flex flex-col gap-4">
                {f.nextStages.some((s) => COSTED.includes(s)) && (
                  <div className="flex flex-col gap-2">
                    <label htmlFor="visa-cost">What has the visa cost you so far? In naira, if you’ve paid</label>
                    <input id="visa-cost" inputMode="decimal" value={cost} aria-describedby="visa-cost-hint" onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))} />
                    <p id="visa-cost-hint" className="tp-soft">
                      {f.visaCostMinor !== '0' && `You’ve recorded ${formatMoney({ amountMinor: f.visaCostMinor, currency: 'NGN' })}. A new figure replaces it. `}
                      If the visa is refused, this is taken off their refund, and they’ll see it.
                    </p>
                  </div>
                )}
                <div className="tp-row">
                  <button
                    type="button"
                    className="tp-b"
                    disabled={stageMutation.isPending}
                    onClick={() => stageMutation.mutate(nextAction.stage)}
                  >
                    {stageMutation.isPending ? 'Updating…' : nextAction.label}
                  </button>
                  {f.nextStages.includes('VISA_REFUSED') && (
                    <ConfirmAction
                      label="Visa refused"
                      question={`Record that ${f.traveller.name}’s visa was refused? We’ll tell them, and they can try again, move or take a refund.`}
                      yes="Yes, it was refused"
                      no="Go back"
                      onConfirm={() => stageMutation.mutateAsync('VISA_REFUSED').then(() => undefined, () => undefined)}
                    />
                  )}
                </div>
                <p className="tp-soft">They get an email each time this changes.</p>
              </div>
            ) : (
              <p className="tp-soft">
                {f.stage === 'READY_TO_TRAVEL'
                  ? 'All visa steps are complete.'
                  : stageIdx === 0 && !f.readyForOperator
                    ? 'Hajjly is still reviewing their papers.'
                    : 'No further visa action needed right now.'}
              </p>
            )}
          </Panel>

          <Panel title="Their papers">
            <div className="tp-list">
              {f.checklist.map((item) => (
                <div key={item.type} className="tp-item">
                  <div>
                    <strong>{item.label}</strong>
                    <p className="tp-soft">
                      {item.document?.status === 'APPROVED'
                        ? 'Approved by Hajjly'
                        : item.document
                          ? `Status: ${item.document.status.toLowerCase().replaceAll('_', ' ')}`
                          : 'Not uploaded yet'}
                    </p>
                  </div>
                  {item.document && item.kind === 'UPLOAD' ? (
                    <button
                      type="button"
                      className="tp-link"
                      disabled={openingId === item.document.id}
                      onClick={() => void openDocument(item.document!.id)}
                    >
                      {openingId === item.document.id ? 'Opening…' : `Open ${item.label.toLowerCase()}`}
                    </button>
                  ) : item.kind === 'FORM' && f.nextOfKin ? (
                    <Tag tone="good">Signed</Tag>
                  ) : (
                    <Tag>Pending</Tag>
                  )}
                </div>
              ))}
            </div>
            <p className="tp-soft">Every time someone opens a document, it is recorded in your Activity log.</p>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Their details">
            <Facts
              rows={[
                ['Name', f.traveller.name],
                ['Email', f.traveller.email ?? '—'],
                ['Phone', f.traveller.phone ?? '—'],
                ['Departure', `${formatDate(f.cohort.departureDate)} to ${formatDate(f.cohort.returnDate)}`],
                ['Next of kin', f.nextOfKin ? `${f.nextOfKin.fullName} (${f.nextOfKin.relationship})` : 'Not provided yet'],
                ['Next of kin phone', f.nextOfKin?.phone ?? '—'],
              ]}
            />
            <p className="tp-soft">
              Need something from them?{' '}
              <Link href="/operator/messages" className="tp-link">
                Ask their Hajjly agent{f.assignedAgent ? `, ${f.assignedAgent.name}` : ''}
              </Link>
              .
            </p>
          </Panel>

        </div>
      </div>
    </div>
  );
}
