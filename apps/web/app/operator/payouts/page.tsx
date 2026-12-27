'use client';

import type { OperatorPayoutsView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function OperatorPayoutsPage() {
  const [showAll, setShowAll] = useState(false);

  const query = useQuery({
    queryKey: ['operator', 'payouts'],
    queryFn: () => api<OperatorPayoutsView>('/operator/payouts'),
  });

  if (query.isLoading) return <Loading />;
  if (!query.data) return <p className="tp-soft">Could not load payout information.</p>;

  const p = query.data;
  const visibleRows = showAll ? p.rows : p.rows.slice(0, 8);

  return (
    <div className="tp-page">
      <PageHead title="Payouts">
        You’re paid for a seat once the traveller has paid for all of it.
      </PageHead>

      <section className="tp-kpi-strip hb-harbour">
        <div>
          <small>In your bank</small>
          <strong className="tp-big text-[#fcfdfd]">{formatMoney({ amountMinor: p.inBankMinor, currency: p.currency })}</strong>
          <small>{p.inBankSeats} {p.inBankSeats === 1 ? 'seat' : 'seats'}</small>
        </div>
        <div>
          <small>On its way</small>
          <strong className="tp-big text-[#fcfdfd]">{formatMoney({ amountMinor: p.onItsWayMinor, currency: p.currency })}</strong>
          <small>{p.onItsWaySeats} {p.onItsWaySeats === 1 ? 'seat' : 'seats'}</small>
        </div>
        <div>
          <small>Still being paid for</small>
          <strong className="tp-big text-[#fcfdfd]">{p.stillPayingSeats} {p.stillPayingSeats === 1 ? 'seat' : 'seats'}</strong>
          <small>You’re paid as each one finishes</small>
        </div>
      </section>

      <Panel title="Latest payouts">
        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Traveller</th>
                <th>Departure</th>
                <th>Paid in full on</th>
                <th>Your share</th>
                <th>Payout</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="tp-soft">
                    No fully paid seats yet. Payouts appear here as soon as travellers finish paying.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => (
                  <tr key={row.bookingId}>
                    <td>
                      <Link href={`/operator/bookings/${row.bookingId}`} className="tp-link">
                        {row.travellerName}
                      </Link>
                    </td>
                    <td>{row.cohortTitle}</td>
                    <td>{formatDate(row.fullyPaidAt)}</td>
                    <td className="font-semibold">{formatMoney({ amountMinor: row.operatorShareMinor, currency: row.currency })}</td>
                    <td>
                      {row.status === 'ON_ITS_WAY' ? <Tag tone="warn">On its way</Tag> : <Tag tone="good">In your bank</Tag>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {p.rows.length > 8 && !showAll && (
          <button type="button" className="tp-link" onClick={() => setShowAll(true)}>
            See all {p.rows.length}
          </button>
        )}
      </Panel>

      <div className="tp-two">
        <Panel title="How it’s worked out">
          <Facts
            rows={[
              ['The traveller pays', formatMoney({ amountMinor: p.sampleBreakdown.travellerPaysMinor, currency: p.currency })],
              ['Hajjly service fee', formatMoney({ amountMinor: p.sampleBreakdown.serviceFeeMinor, currency: p.currency })],
            ]}
            total={['Your share', formatMoney({ amountMinor: p.sampleBreakdown.operatorShareMinor, currency: p.currency })]}
          />
          <p className="tp-soft">
            Payments are processed through our licensed payment partner and split straight to your settlement subaccount. Hajjly never holds traveller funds.
          </p>
        </Panel>

        <Panel title="Where we send it">
          <Facts
            rows={[
              ['Account name', p.bank.accountName],
              ['Bank account', p.bank.bankName ? `${p.bank.bankName}${p.bank.accountLast4 ? `, ending ${p.bank.accountLast4}` : ''}` : p.bank.subaccountCode ?? 'Not connected yet'],
            ]}
          />
          <Link href="/operator/business" className="tp-link">
            Change account
          </Link>
        </Panel>
      </div>
    </div>
  );
}
