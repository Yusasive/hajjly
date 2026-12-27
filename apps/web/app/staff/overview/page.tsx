'use client';

import type { AgentHomeView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';
import { AdminPlatformOverview } from './admin-overview';

const MORE_LINKS: { href: string; label: string; detail: string }[] = [
  { href: '/staff/urgent', label: 'Start an urgent case', detail: 'Help someone who is unwell, missing or in trouble' },
  { href: '/staff/complaints', label: 'Log a complaint', detail: 'Record and answer a traveller complaint' },
  { href: '/staff/report', label: 'Report a worry', detail: 'Private report to admins for fraud or safety' },
  { href: '/staff/apply', label: 'Help someone apply', detail: 'Fill in an application for a parent or elder' },
  { href: '/staff/answers', label: 'Answer guide', detail: 'Approved answers checked by an admin' },
  { href: '/staff/visas', label: 'Visas', detail: 'Track every traveller’s visa stage' },
  { href: '/staff/sent', label: 'Sent to an admin', detail: 'Follow escalations waiting on an admin' },
  { href: '/staff/calendar', label: 'Calendar', detail: 'Deadlines, payment dates and departure days' },
  { href: '/staff/after', label: 'After a trip', detail: 'Review scores and follow up with travellers' },
];

export default function StaffOverviewPage() {
  const me = useMe();
  if (me.data?.role === 'ADMIN') return <AdminPlatformOverview />;
  return <AgentHome />;
}

function AgentHome() {
  const me = useMe();
  const query = useQuery({
    queryKey: ['staff', 'agent', 'home'],
    queryFn: () => api<AgentHomeView>('/staff/agent/home'),
    refetchInterval: 60_000,
  });

  if (query.isLoading) return <Loading />;
  const data = query.data;
  const firstName = me.data?.firstName || 'there';
  const todayLabel = new Intl.DateTimeFormat('en-NG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  if (!data) {
    return (
      <div className="tp-page">
        <PageHead title={`Assalamu alaikum, ${firstName}`}>
          {todayLabel}. Your agent workspace is ready.
        </PageHead>
      </div>
    );
  }

  const urgentCount = data.startHere.filter((i) => i.urgent).length;

  return (
    <div className="tp-page">
      <PageHead title={`Assalamu alaikum, ${firstName}`}>
        {todayLabel}. {data.startHere.length} {data.startHere.length === 1 ? 'thing is' : 'things are'} waiting
        {urgentCount > 0 ? `, and ${urgentCount} need attention today.` : '.'}
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Start here">
          {data.startHere.length === 0 ? (
            <p className="tp-soft">Nothing urgent is waiting on you right now. You’re all caught up.</p>
          ) : (
            <div className="tp-list">
              {data.startHere.map((item) => (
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
          <section className="tp-card hb-harbour">
            <h2 className="text-[#fcfdfd]">Your promises</h2>
            <Facts
              rows={[
                ['Applications answered in 5 working days', `${data.promises.applicationsOnTime[0]} of ${data.promises.applicationsOnTime[1]}`],
                ['Papers checked within 2 days', `${data.promises.papersOnTime[0]} of ${data.promises.papersOnTime[1]}`],
                ['Messages answered the same day', `${data.promises.messagesSameDay[0]} of ${data.promises.messagesSameDay[1]}`],
              ]}
            />
            <p className="text-[15px] text-[#d5e1e4]">Team service levels across active batches.</p>
          </section>

          <Panel title="Waiting on someone else">
            <Facts
              rows={[
                ['Operator to confirm a traveller', String(data.waitingOnOthers.operatorConfirm)],
                ['Admin to decide on extra time', String(data.waitingOnOthers.adminExtraTime)],
                ['Traveller to send papers', String(data.waitingOnOthers.travellerPapers)],
              ]}
            />
            <p className="tp-soft">Nothing for you to do. We’ll tell you when they answer.</p>
          </Panel>
        </div>
      </div>

      <section className="flex flex-col gap-4">
        <div className="tp-row justify-between">
          <h2 className="font-serif text-[27px] font-normal">Your cohorts</h2>
          <Link href="/staff/travellers" className="tp-link">
            See all travellers
          </Link>
        </div>
        {data.cohorts.length === 0 ? (
          <Panel>
            <p className="tp-soft">No active departures yet.</p>
          </Panel>
        ) : (
          <div className="tp-trips">
            {data.cohorts.map((c) => (
              <Link key={c.id} href={`/staff/cohorts/${c.id}`} className="tp-card transition hover:shadow-[inset_0_0_0_2px_var(--hb-harbour)]">
                <strong className="font-serif text-[23px] font-normal">{c.title}</strong>
                <p className="tp-soft">
                  {formatDate(c.departureDate)} to {formatDate(c.returnDate)}
                </p>
                <p className="font-medium">{c.summary}</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-[27px] font-normal">More you can do</h2>
        <div className="tp-trips">
          {MORE_LINKS.map((item) => (
            <Link key={item.href} href={item.href} className="tp-card transition hover:shadow-[inset_0_0_0_2px_var(--hb-harbour)]">
              <strong className="text-[19px] font-semibold">{item.label}</strong>
              <p className="tp-soft">{item.detail}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
