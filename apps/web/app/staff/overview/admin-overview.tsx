'use client';

import type { AdminHomeView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';

const DIRECTORY: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: 'Money',
    links: [
      { href: '/staff/payments', label: 'Payments' },
      { href: '/staff/refunds', label: 'Refunds' },
      { href: '/staff/payouts', label: 'Payouts' },
      { href: '/staff/reconciliation', label: 'Daily check' },
      { href: '/staff/risk', label: 'Payments at risk' },
      { href: '/staff/disputes', label: 'Bank disputes' },
      { href: '/staff/reports', label: 'Reports' },
    ],
  },
  {
    title: 'Trips',
    links: [
      { href: '/staff/cohorts', label: 'All trips' },
      { href: '/staff/batches', label: 'Batches' },
      { href: '/staff/proposals', label: 'To check' },
      { href: '/staff/waiting-lists', label: 'Waiting lists' },
      { href: '/staff/cohort-types', label: 'Cohorts' },
      { href: '/staff/cohorts/new', label: 'Create a trip' },
    ],
  },
  {
    title: 'People',
    links: [
      { href: '/staff/travellers', label: 'Travellers' },
      { href: '/staff/operators', label: 'Operators' },
      { href: '/staff/team', label: 'Staff' },
      { href: '/staff/privacy', label: 'Privacy' },
    ],
  },
  {
    title: 'Words and rules',
    links: [
      { href: '/staff/rules', label: 'Rules' },
      { href: '/staff/templates', label: 'Emails' },
      { href: '/staff/mail', label: 'Didn’t arrive' },
      { href: '/staff/answers', label: 'Answer guide' },
      { href: '/staff/terms', label: 'Terms and agreements' },
      { href: '/staff/content', label: 'Website and guide' },
      { href: '/staff/feedback', label: 'Reviews' },
      { href: '/staff/notices', label: 'Notices and pauses' },
      { href: '/staff/audit', label: 'Audit log' },
    ],
  },
];

export function AdminPlatformOverview() {
  const me = useMe();
  const query = useQuery({
    queryKey: ['staff', 'admin', 'home'],
    queryFn: () => api<AdminHomeView>('/staff/admin/home'),
    refetchInterval: 60_000,
  });

  if (query.isLoading) return <Loading />;
  const data = query.data;
  const firstName = me.data?.firstName || 'Admin';
  const todayLabel = new Intl.DateTimeFormat('en-NG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  if (!data) {
    return (
      <div className="tp-page">
        <PageHead title={`Assalamu alaikum, ${firstName}`}>
          {todayLabel}. Platform overview is ready.
        </PageHead>
      </div>
    );
  }

  return (
    <div className="tp-page">
      <PageHead title={`Assalamu alaikum, ${firstName}`}>
        {todayLabel}. {data.needsYou.length} {data.needsYou.length === 1 ? 'thing needs' : 'things need'} you across {data.kpis.activeTrips} active departures.
      </PageHead>

      <section aria-label="Hajjly today" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/staff/cohorts" className="tp-card hb-harbour transition hover:opacity-95">
          <small className="text-[#d5e1e4]">Seats taken</small>
          <strong className="tp-big text-[#fcfdfd]">
            {data.kpis.seatsTaken} of {data.kpis.totalCapacity}
          </strong>
          <small className="text-[#d5e1e4]">across {data.kpis.activeTrips} active trips</small>
        </Link>

        <Link href="/staff/reconciliation" className="tp-card transition hover:shadow-[inset_0_0_0_2px_var(--hb-harbour)]">
          <small className="tp-soft">Paid in yesterday</small>
          <strong className="tp-big">{formatMoney({ amountMinor: data.kpis.paidYesterdayMinor, currency: 'NGN' })}</strong>
          <small className="tp-soft">{data.kpis.paidYesterdayCount} payments received</small>
        </Link>

        <Link href="/staff/payouts" className="tp-card transition hover:shadow-[inset_0_0_0_2px_var(--hb-harbour)]">
          <small className="tp-soft">Ready for operators</small>
          <strong className="tp-big">{formatMoney({ amountMinor: data.kpis.readyForOperatorsMinor, currency: 'NGN' })}</strong>
          <small className="tp-soft">{data.kpis.readyForOperatorsSeats} seats paid off recently</small>
        </Link>

        <Link href="/staff/reports" className="tp-card transition hover:shadow-[inset_0_0_0_2px_var(--hb-harbour)]">
          <small className="tp-soft">Seats paid in full</small>
          <strong className="tp-big">{data.kpis.seatsPaidInFull}</strong>
          <small className="tp-soft">of {data.kpis.seatsTaken} taken</small>
        </Link>
      </section>

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Needs you">
          {data.needsYou.length === 0 ? (
            <p className="tp-soft">Everything is clear right now. Nothing urgent is waiting on you.</p>
          ) : (
            <div className="tp-list">
              {data.needsYou.map((item) => (
                <div key={item.id} className={item.urgent ? 'tp-item tp-hot' : 'tp-item'}>
                  <div>
                    <strong>{item.title}</strong>
                    <p className="tp-soft">{item.detail}</p>
                  </div>
                  <div className="tp-row">
                    <Tag tone={item.urgent ? 'warn' : undefined}>{item.badge}</Tag>
                    <Link href={item.href} className="tp-link">
                      {item.actionLabel}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Trips to watch">
            {data.tripsToWatch.length === 0 ? (
              <p className="tp-soft">Every active trip has met its minimum paid seat count.</p>
            ) : (
              <div className="tp-list">
                {data.tripsToWatch.map((t) => (
                  <Link key={t.id} href={`/staff/cohorts/${t.id}`} className="tp-item">
                    <div>
                      <strong>{t.title}</strong>
                      <p className="tp-soft">Final payment {formatDate(t.paymentDeadline)}</p>
                    </div>
                    <Tag tone="warn">
                      {t.fullyPaid} / {t.minimumSize}
                    </Tag>
                  </Link>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="The team this week">
            <Facts
              rows={[
                ['Applications on time', `${data.teamThisWeek.appsOnTime[0]} of ${data.teamThisWeek.appsOnTime[1]}`],
                ['Papers checked on time', `${data.teamThisWeek.papersOnTime[0]} of ${data.teamThisWeek.papersOnTime[1]}`],
                ['Messages same day', `${data.teamThisWeek.messagesSameDay[0]} of ${data.teamThisWeek.messagesSameDay[1]}`],
                ['Open complaints', String(data.teamThisWeek.openComplaints)],
              ]}
            />
            <Link href="/staff/team" className="tp-link">
              See the staff
            </Link>
          </Panel>
        </div>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-[21px] font-normal">Everything else</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DIRECTORY.map((group) => (
            <Panel key={group.title} title={group.title}>
              <div className="flex flex-col gap-1">
                {group.links.map((l) => (
                  <Link key={l.href} href={l.href} className="tp-link">
                    {l.label}
                  </Link>
                ))}
              </div>
            </Panel>
          ))}
        </div>
      </section>
    </div>
  );
}
