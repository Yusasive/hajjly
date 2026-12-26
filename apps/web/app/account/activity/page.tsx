'use client';

import type { ActivityEntry, ActivityKind, ActivityPage } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { errorText, Loading, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { dayOf, timeOf } from '@/lib/format';
import { messageLink } from '@/lib/traveller';

const KINDS: [ActivityKind | '', string][] = [['', 'Everything'], ['PAYMENT', 'Payments'], ['DOCUMENT', 'Documents'], ['SIGN_IN', 'Sign-ins']];

function byDay(entries: ActivityEntry[]): [string, ActivityEntry[]][] {
  const today = dayOf(new Date().toISOString());
  const days = new Map<string, ActivityEntry[]>();
  for (const e of entries) {
    const day = dayOf(e.at) === today ? 'Today' : dayOf(e.at);
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return [...days];
}

export default function Activity() {
  const [kind, setKind] = useState<ActivityKind | ''>('');
  const log = useInfiniteQuery({
    queryKey: ['me', 'activity', kind],
    queryFn: ({ pageParam }) => api<ActivityPage>(`/me/activity?${new URLSearchParams({ ...(kind ? { kind } : {}), ...(pageParam ? { before: pageParam } : {}) })}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];
  return (
    <>
      <Panel>
        <div role="group" aria-label="Show" className="tp-pills">
          {KINDS.map(([k, text]) => <button key={text} type="button" aria-pressed={k === kind} onClick={() => setKind(k)}>{text}</button>)}
        </div>
        {log.isLoading && <Loading />}
        {log.error && <Notice tone="error">{errorText(log.error, 'We couldn’t load your activity.')}</Notice>}
        {log.data && entries.length === 0 && <p>Nothing here yet.</p>}
        <div aria-live="polite" className="flex flex-col gap-6">
          {byDay(entries).map(([day, rows]) => (
            <section key={day} className="flex flex-col gap-3">
              <h2 className="tp-day">{day}</h2>
              <ul className="tp-list">
                {rows.map((e) => (
                  <li key={e.id} className="tp-item">
                    <strong className="font-semibold">{e.text}</strong>
                    <span className="tp-soft">{e.by}</span>
                    <span className="tp-soft">{timeOf(e.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {log.hasNextPage && <Button className="tp-pale" loading={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>Show older</Button>}
      </Panel>
      <Panel>
        <p><strong className="font-semibold">See something you didn’t do?</strong> Sign out your other devices, then message us. Nobody can edit or delete this list, including our staff.</p>
        <div className="tp-row">
          <Link href="/account/security" className="tp-b tp-dark">Check my devices</Link>
          <Link href={messageLink('account')} className="tp-link">Message us</Link>
        </div>
      </Panel>
    </>
  );
}
