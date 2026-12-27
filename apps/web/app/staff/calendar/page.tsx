'use client';

import type { AgentCalendarEvent, AgentCalendarView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type CatFilter = 'ALL' | AgentCalendarEvent['category'];

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default function StaffCalendarPage() {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [month, setMonth] = useState(todayIso.slice(0, 7));
  const [filter, setFilter] = useState<CatFilter>('ALL');
  const [selectedDay, setSelectedDay] = useState(todayIso);

  const query = useQuery({
    queryKey: ['staff', 'agent', 'calendar', month],
    queryFn: () => api<AgentCalendarView>(`/staff/agent/calendar?month=${month}`),
  });

  const events = useMemo(() => {
    const all = query.data?.events ?? [];
    return filter === 'ALL' ? all : all.filter((e) => e.category === filter);
  }, [query.data, filter]);

  const [year, mNum] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year!, mNum!, 0)).getUTCDate();
  const monthLabel = new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year!, mNum! - 1, 1)));

  const byDay = useMemo(() => {
    const map = new Map<string, AgentCalendarEvent[]>();
    for (const e of events) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return map;
  }, [events]);

  const dayEvents = byDay.get(selectedDay) ?? [];

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Calendar">
        Every date you’ve promised and every date your travellers have to meet.
      </PageHead>

      <Panel>
        <div className="tp-row justify-between">
          <h2>{monthLabel}</h2>
          <div className="tp-row">
            <button type="button" className="tp-b tp-pale" onClick={() => setMonth((m) => shiftMonth(m, -1))}>
              Month before
            </button>
            <button type="button" className="tp-b tp-pale" onClick={() => setMonth((m) => shiftMonth(m, 1))}>
              Month after
            </button>
          </div>
        </div>

        <div className="tp-pills" role="group" aria-label="Filter calendar">
          {([['ALL', 'Everything'], ['ANSWERS', 'Answers'], ['PAPERS', 'Papers'], ['PAYMENTS', 'Payments'], ['TRIPS', 'Trips']] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: daysInMonth }, (_, i) => {
            const dNum = i + 1;
            const iso = `${month}-${String(dNum).padStart(2, '0')}`;
            const count = byDay.get(iso)?.length ?? 0;
            const active = selectedDay === iso;
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedDay(iso)}
                className={`flex min-h-[64px] flex-col items-start justify-between rounded-2xl p-3 text-left transition ${
                  active ? 'bg-[#0b3c49] text-[#fcfdfd]' : count > 0 ? 'bg-[#f9e7d7] text-[#06222a]' : 'bg-[#eff4f5] text-[#0b3c49]'
                }`}
              >
                <strong className="text-[16px]">{dNum}</strong>
                {count > 0 && <span className="text-[13px] font-semibold">{count} {count === 1 ? 'item' : 'items'}</span>}
              </button>
            );
          })}
        </div>
      </Panel>

      <div className="tp-two">
        <Panel title={formatDate(selectedDay)}>
          {dayEvents.length === 0 ? (
            <p className="tp-soft">Nothing scheduled for this date.</p>
          ) : (
            <div className="tp-list">
              {dayEvents.map((e) => (
                <Link key={e.id} href={e.href} className="tp-item">
                  <div>
                    <strong>{e.title}</strong>
                    <p className="tp-soft">{e.detail}</p>
                  </div>
                  <Tag>{e.category.toLowerCase()}</Tag>
                </Link>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="The big dates">
          <Facts rows={(query.data?.bigDates ?? []).map((b) => [b.label, formatDate(b.date)])} />
        </Panel>
      </div>
    </div>
  );
}
