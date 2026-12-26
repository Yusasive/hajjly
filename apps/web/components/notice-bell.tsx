'use client';

import type { NoticeList } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';

/** TRD 11.2 in-app channel: polled every 30 seconds and when the tab regains focus. */
export function NoticeBell() {
  const me = useMe();
  const inbox = useQuery({ queryKey: ['notices'], queryFn: () => api<NoticeList>('/notifications'), enabled: !!me.data, refetchInterval: 30_000, refetchOnWindowFocus: true });
  if (!me.data) return null;
  const unread = inbox.data?.unread ?? 0;
  return (
    <Link href="/notifications" className="relative hover:text-ink" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {unread > 0 && <span key={unread} className="ui-pop absolute -right-2 -top-2 min-w-5 rounded-full bg-clay px-1 text-center text-xs font-semibold text-sand-50">{unread > 9 ? '9+' : unread}</span>}
    </Link>
  );
}
