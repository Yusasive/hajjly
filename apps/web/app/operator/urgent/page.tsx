'use client';

import type { OperatorTravellerRow, UrgentCaseView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { UrgentCases } from '@/components/console/urgent-cases';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

const KINDS = [
  { key: 'LOST_PASSPORT', label: 'Lost passport' },
  { key: 'UNWELL', label: 'Unwell' },
  { key: 'MISSING', label: 'Missing' },
  { key: 'FEELS_UNSAFE', label: 'Feels unsafe' },
  { key: 'OTHER', label: 'Something else' },
] as const;

export default function OperatorUrgentPage() {
  const qc = useQueryClient();
  const [bookingId, setBookingId] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]['key']>('UNWELL');
  const [where, setWhere] = useState('');
  const [wantsWoman, setWantsWoman] = useState(false);
  const [sent, setSent] = useState(false);

  const travellers = useQuery({
    queryKey: ['operator', 'travellers', 'all'],
    queryFn: () => api<OperatorTravellerRow[]>('/operator/travellers'),
  });

  const openCase = useMutation({
    mutationFn: () =>
      api<UrgentCaseView>('/urgent-cases/operator', {
        method: 'POST',
        body: {
          bookingId: bookingId || paidTravellers[0]?.bookingId,
          requestId: crypto.randomUUID(),
          kind,
          where,
          wantsWoman,
          askedAt: new Date().toISOString(),
        },
      }),
    onSuccess: () => {
      setSent(true);
      setWhere('');
      void qc.invalidateQueries({ queryKey: ['urgent-cases'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const paidTravellers = (travellers.data ?? []).filter((t) => t.status === 'PAID');

  return (
    <div className="tp-page">
      <PageHead title="Someone needs help">
        Alert Hajjly’s 24/7 duty team immediately when a traveller is unwell, missing or in trouble during a trip.
      </PageHead>

      <div className="tp-item tp-hot">
        <div>
          <strong>In danger, or very ill? Call first, then come back here.</strong>
          <p className="tp-soft">Local emergency services in Saudi Arabia: Ambulance 997, Police 999.</p>
        </div>
        <a href="tel:997" className="tp-b tp-dark">
          Call emergency services, 997
        </a>
      </div>

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Tell Hajjly">
          {travellers.isLoading ? (
            <Loading />
          ) : paidTravellers.length === 0 ? (
            <p className="tp-soft">No active paid travellers found.</p>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <label htmlFor="urg-who">Who needs help?</label>
                <select id="urg-who" value={bookingId || paidTravellers[0]?.bookingId || ''} onChange={(e) => setBookingId(e.target.value)}>
                  {paidTravellers.map((t) => (
                    <option key={t.bookingId} value={t.bookingId}>
                      {t.traveller.name} ({t.cohortTitle})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label>What’s happened?</label>
                <div className="tp-pills" role="group" aria-label="Incident type">
                  {KINDS.map((k) => (
                    <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="urg-where">Where are they, and who’s with them?</label>
                <textarea
                  id="urg-where"
                  rows={3}
                  value={where}
                  onChange={(e) => { setWhere(e.target.value); setSent(false); }}
                  placeholder="Hotel name, room number, gate or clinic, and who is staying with them…"
                />
              </div>

              <label className="tp-check">
                <input type="checkbox" checked={wantsWoman} onChange={(e) => setWantsWoman(e.target.checked)} />
                <span>Ask for a female member of staff to call</span>
              </label>

              {sent && <p className="font-medium text-[#0b3c49]">Sent to Hajjly’s duty team now.</p>}

              <button
                type="button"
                className="tp-b w-full"
                disabled={where.trim().length < 2 || openCase.isPending}
                onClick={() => openCase.mutate()}
              >
                {openCase.isPending ? 'Sending…' : 'Send it now'}
              </button>
            </>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Call someone">
            <div className="tp-list">
              <div className="tp-item">
                <strong>Hajjly, day or night</strong>
                <a href="tel:+2348004255590" className="tp-link">
                  +234 800 425 5590
                </a>
              </div>
              <div className="tp-item">
                <strong>Nigerian mission (Jeddah)</strong>
                <a href="tel:+966126716865" className="tp-link">
                  +966 12 671 6865
                </a>
              </div>
              <div className="tp-item">
                <strong>Saudi ambulance</strong>
                <a href="tel:997" className="tp-link">
                  997
                </a>
              </div>
            </div>
          </Panel>

          <Panel title="Look after the group">
            <ul className="tp-dots">
              <li>Leave a second guide with the rest of the group before going to the clinic or police station.</li>
              <li>Do not share medical or passport details on group WhatsApp chats.</li>
              <li>Keep receipts if emergency transport or medical fees are paid.</li>
            </ul>
          </Panel>
        </div>
      </div>

      <Panel title="Active and recent urgent cases">
        <UrgentCases />
      </Panel>
    </div>
  );
}
