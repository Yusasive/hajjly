'use client';

import type { CohortAdminView, OperatorBroadcastView, OperatorReadinessView, PackageView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { DepartureTabs } from '@/components/operator/ui';
import { errorText, Facts, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api, downloadFile } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

export default function OperatorDepartureOverviewPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();

  const cohort = useQuery({ queryKey: ['operator', 'cohort', id], queryFn: () => api<CohortAdminView>(`/operator/cohorts/${id}`) });
  const readiness = useQuery({ queryKey: ['operator', 'readiness', id], queryFn: () => api<OperatorReadinessView>(`/operator/cohorts/${id}/readiness`) });
  const broadcasts = useQuery({ queryKey: ['operator', 'broadcasts', id], queryFn: () => api<OperatorBroadcastView[]>(`/operator/cohorts/${id}/broadcasts`) });
  const pkg = useQuery({
    queryKey: ['operator', 'package', cohort.data?.packageId],
    queryFn: () => api<PackageView>(`/operator/packages/${cohort.data!.packageId}`),
    enabled: !!cohort.data?.packageId,
  });

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [translate, setTranslate] = useState(true);
  const [msgOk, setMsgOk] = useState<string>();
  const [dlBusy, setDlBusy] = useState(false);

  const send = useMutation({
    mutationFn: () => api<OperatorBroadcastView>(`/operator/cohorts/${id}/broadcasts`, { method: 'POST', body: { subject, body, translatePerLanguage: translate } }),
    onSuccess: (created) => {
      setSubject('');
      setBody('');
      setMsgOk(`Sent to ${created.recipientCount} ${created.recipientCount === 1 ? 'traveller' : 'travellers'}.`);
      void qc.invalidateQueries({ queryKey: ['operator', 'broadcasts', id] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (cohort.isLoading) return <Loading />;
  if (!cohort.data) return <p className="tp-soft">Departure not found.</p>;

  const c = cohort.data;
  const r = readiness.data;

  const downloadManifest = async () => {
    setDlBusy(true);
    try {
      await downloadFile(`/operator/cohorts/${id}/manifest`, `manifest-${c.slug}.csv`);
    } catch (e) {
      toast.error(errorText(e, 'Could not download the manifest.'));
    } finally {
      setDlBusy(false);
    }
  };

  return (
    <div className="tp-page">
      <PageHead title={c.title}>
        {formatDate(c.departureDate)} to {formatDate(c.returnDate)}
        {c.originCity ? `, from ${c.originCity}` : ''}. Taking bookings until {formatDate(c.paymentDeadline)}.
      </PageHead>

      <DepartureTabs cohortId={id} />

      {c.status === 'CANCELLED' && (
        <div className="tp-item tp-hot">
          <div>
            <strong>This departure was cancelled</strong>
            <p className="tp-soft">Review the post-cancellation checklist and refund summary.</p>
          </div>
          <Link href={`/operator/departures/${id}/cancelled`} className="tp-link">
            Open cancellation steps
          </Link>
        </div>
      )}

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="Seats">
            <Facts
              rows={[
                ['Seats taken', `${c.seatsTaken} of ${c.capacity}`],
                ['Paid in full', String(r?.fullyPaid ?? c.seatsPaid)],
                ['Needed by final payment date to go ahead', `${c.minimumSize} paid in full`],
                ['Still paying in instalments', String(r?.stillPaying ?? Math.max(0, c.seatsPaid - (r?.fullyPaid ?? 0)))],
                ['Held, not paid yet', String(r?.heldUnpaid ?? Math.max(0, c.seatsTaken - c.seatsPaid))],
              ]}
            />
            <p className="tp-soft">
              If fewer than {c.minimumSize} travellers have paid in full by {formatDate(c.paymentDeadline)}, Hajjly cancels the departure and refunds everyone.
            </p>
            <div className="tp-row">
              <Link href={`/operator/departures/${id}/travellers`} className="tp-link">
                See all travellers
              </Link>
              <Link href={`/operator/departures/${id}/readiness`} className="tp-link">
                Check readiness
              </Link>
            </div>
          </Panel>

          <Panel title="Tell the group something">
            <div className="flex flex-col gap-2">
              <label htmlFor="bc-subject">Subject</label>
              <input id="bc-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Flight times are confirmed" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="bc-body">Message</label>
              <textarea id="bc-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a clear update for every paid traveller in this departure…" />
            </div>
            <label className="tp-check">
              <input type="checkbox" checked={translate} onChange={(e) => setTranslate(e.target.checked)} />
              <span>Send it in each person’s language. You’ll check the translations first.</span>
            </label>
            {msgOk && <p className="font-medium text-[#0b3c49]">{msgOk}</p>}
            <div className="tp-row">
              <button
                type="button"
                className="tp-b"
                disabled={subject.trim().length < 2 || body.trim().length < 5 || send.isPending}
                onClick={() => send.mutate()}
              >
                {send.isPending ? 'Sending…' : `Send to ${c.seatsPaid} ${c.seatsPaid === 1 ? 'traveller' : 'travellers'}`}
              </button>
            </div>

            {broadcasts.data && broadcasts.data.length > 0 && (
              <div className="mt-2 flex flex-col gap-2">
                <h3>Sent before</h3>
                <div className="tp-list">
                  {broadcasts.data.map((b) => (
                    <div key={b.id} className="tp-item">
                      <div>
                        <strong>{b.subject}</strong>
                        <p className="tp-soft">
                          {formatDate(b.createdAt)}, by {b.senderName} · {b.recipientCount} travellers
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Manifest">
            <p className="tp-soft">Names, passport details, next of kin and approved papers, in one file.</p>
            <button type="button" className="tp-b tp-dark" disabled={dlBusy || c.status === 'DRAFT'} onClick={downloadManifest}>
              {dlBusy ? 'Preparing…' : 'Prepare the manifest'}
            </button>
            <p className="tp-soft">
              Every download is recorded in your Activity log. Don’t send it over WhatsApp, and delete it after the trip.
            </p>
          </Panel>

          <Panel title="What travellers were promised">
            <Facts
              rows={[
                ['Package', c.packageName],
                ...(pkg.data?.madinahHotel ? [['Madinah', `${pkg.data.madinahHotel}${pkg.data.madinahNights ? `, ${pkg.data.madinahNights} nights` : ''}`] as [string, string]] : []),
                ...(pkg.data?.makkahHotel ? [['Makkah', `${pkg.data.makkahHotel}${pkg.data.makkahNights ? `, ${pkg.data.makkahNights} nights` : ''}`] as [string, string]] : []),
                ...(pkg.data?.airline ? [['Airline', pkg.data.airline] as [string, string]] : []),
                ['Your price', formatMoney(c.price.packagePrice)],
              ]}
            />
            <p className="tp-soft">
              Once a departure is open, hotels and prices are locked so travellers get what they paid for. If something must change,{' '}
              <Link href="/operator/messages" className="tp-link">
                message Hajjly
              </Link>
              .
            </p>
            <Link href={`/operator/packages/${c.packageId}`} className="tp-link">
              See the package
            </Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
