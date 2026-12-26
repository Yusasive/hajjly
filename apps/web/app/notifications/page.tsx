'use client';

import type { InAppNotice, NoticeList } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { NotificationSettings } from '@/components/notification-settings';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { dayOf } from '@/lib/format';

function byDay(items: InAppNotice[]): [string, InAppNotice[]][] {
  const today = dayOf(new Date().toISOString());
  const yesterday = dayOf(new Date(Date.now() - 86_400_000).toISOString());
  const days = new Map<string, InAppNotice[]>();
  for (const n of items) {
    const d = dayOf(n.createdAt);
    const key = d === today ? 'Today' : d === yesterday ? 'Yesterday' : d;
    days.set(key, [...(days.get(key) ?? []), n]);
  }
  return [...days];
}

/** In-app notices, newest first. Opening one marks it read. */
export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const inbox = useQuery({ queryKey: ['notices'], queryFn: () => api<NoticeList>('/notifications') });
  const mark = async (id?: string) => queryClient.setQueryData(['notices'], await api<NoticeList>(id ? `/notifications/${id}/read` : '/notifications/read-all', { method: 'POST', body: {} }));

  const { items = [], unread = 0 } = inbox.data ?? {};
  return (
    <div className="tp-page">
      <PageHead title="Notifications">Everything we’ve told you, in one place.</PageHead>
      <div className="tp-two" style={{ '--l': '1.45fr' } as React.CSSProperties}>
        <section className="tp-card">
          <div className="tp-row justify-between">
            <h2>{unread ? `${unread} new` : items.length ? 'You’re all caught up' : 'Nothing yet'}</h2>
            {unread > 0 && <button type="button" className="tp-link" onClick={() => void mark().catch(() => undefined)}>Mark all as read</button>}
          </div>
          {inbox.isLoading && <Loading />}
          {inbox.error && <Notice tone="error">We couldn’t load your notifications. Refresh the page to try again.</Notice>}
          {inbox.data && items.length === 0 && <p>News about your booking, documents and visa will show here.</p>}
          {byDay(items).map(([day, notices]) => (
            <div key={day} className="flex flex-col gap-3">
              <h3>{day}</h3>
              <ul className="tp-list">
                {notices.map((n) => {
                  const inner = (
                    <>
                      <span><strong className="font-semibold">{n.subject}</strong><br /><span className="tp-soft">{n.body}</span></span>
                      {!n.read && <Tag tone="warn">New</Tag>}
                    </>
                  );
                  const look = `tp-item w-full text-left${n.read ? '' : ' tp-hot'}`;
                  const read = () => { if (!n.read) void mark(n.id).catch(() => undefined); };
                  return <li key={n.id}>{n.link ? <Link href={n.link} className={look} onClick={read}>{inner}</Link> : <button type="button" className={look} onClick={read}>{inner}</button>}</li>;
                })}
              </ul>
            </div>
          ))}
        </section>
        <NotificationSettings />
      </div>
    </div>
  );
}
