'use client';

import type { OperatorHomeView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';

export default function OperatorHomePage() {
  const me = useMe();
  const home = useQuery({
    queryKey: ['operator', 'home'],
    queryFn: () => api<OperatorHomeView>('/operator/home'),
  });

  if (home.isLoading) return <Loading />;
  if (!home.data) return <p className="tp-soft">Could not load your operator dashboard.</p>;

  const data = home.data;
  const firstName = me.data?.firstName || data.operator.name;
  const todayLabel = new Intl.DateTimeFormat('en-NG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const activeDepartures = data.departures.filter((d) => d.status !== 'CANCELLED').slice(0, 6);

  return (
    <div className="tp-page">
      <PageHead title={`Assalamu alaikum, ${firstName}`}>
        {todayLabel}. {data.seatsTakenThisYear} {data.seatsTakenThisYear === 1 ? 'seat is' : 'seats are'} taken across your trips this year.
      </PageHead>

      {!data.operator.onboardingComplete && (
        <div className="tp-item tp-hot">
          <div>
            <strong>Finish setting up {data.operator.name}</strong>
            <p className="tp-soft">Complete your onboarding checklist so travellers can book your departures.</p>
          </div>
          <Link href="/operator/welcome" className="tp-link">
            Finish setup
          </Link>
        </div>
      )}

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Waiting for you">
          {data.waiting.length === 0 ? (
            <p className="tp-soft">You’re all caught up. Nothing is waiting for your action right now.</p>
          ) : (
            <div className="tp-list">
              {data.waiting.map((item) => (
                <div key={item.id} className={item.urgent ? 'tp-item tp-hot' : 'tp-item'}>
                  <div>
                    <strong>{item.title}</strong>
                    <p className="tp-soft">{item.detail}</p>
                  </div>
                  <Link href={item.href} className="tp-link">
                    {item.actionLabel}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <section className="tp-card hb-harbour">
          <p className="text-[17px] text-[#d5e1e4]">On its way to your bank</p>
          <p className="tp-big text-[#fcfdfd]">
            {formatMoney({ amountMinor: data.payoutOnItsWay.amountMinor, currency: data.payoutOnItsWay.currency })}
          </p>
          <p className="text-[17px] text-[#d5e1e4]">
            {data.payoutOnItsWay.seatsCount > 0
              ? `For ${data.payoutOnItsWay.seatsCount} ${data.payoutOnItsWay.seatsCount === 1 ? 'seat' : 'seats'} paid off recently. You’re paid for a seat once the traveller has paid for all of it.`
              : 'You’re paid for a seat once the traveller has paid for all of it.'}
          </p>
          <Link href="/operator/payouts" className="tp-b tp-pale">
            See payouts
          </Link>
        </section>
      </div>

      <section className="flex flex-col gap-4">
        <div className="tp-row justify-between">
          <h2 className="font-serif text-[27px] font-normal">Your departures</h2>
          <Link href="/operator/departures/new" className="tp-link">
            Propose a departure
          </Link>
        </div>

        {activeDepartures.length === 0 ? (
          <Panel>
            <p className="tp-soft">No departures yet. Propose your first departure and Hajjly will review and publish it.</p>
            <Link href="/operator/departures/new" className="tp-b">
              Propose a departure
            </Link>
          </Panel>
        ) : (
          <div className="tp-trips">
            {activeDepartures.map((d) => (
              <Link
                key={d.id}
                href={d.status === 'DRAFT' ? '/operator/departures' : `/operator/departures/${d.id}/readiness`}
                className="tp-card transition hover:shadow-[inset_0_0_0_2px_var(--hb-harbour)]"
              >
                <strong className="font-serif text-[23px] font-normal">{d.title}</strong>
                <p className="tp-soft">
                  {formatDate(d.departureDate)} to {formatDate(d.returnDate)}
                  {d.originCity ? `, from ${d.originCity}` : ''}
                </p>
                <p className="font-medium">
                  {d.seatsTaken} of {d.capacity} seats taken, {d.fullyPaidCount} paid in full
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
