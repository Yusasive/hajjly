'use client';

import type { NoticeList } from '@hajjly/shared';
import { Button, Card } from '@hajjly/ui';
import { cn } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMe } from '@/lib/session';

/** In-app notices, newest first. Opening one marks it read. */
export default function NotificationsPage() {
  const me = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const inbox = useQuery({ queryKey: ['notices'], queryFn: () => api<NoticeList>('/notifications'), enabled: !!me.data });

  useEffect(() => {
    if (me.data === null) router.replace('/auth?next=/notifications');
  }, [me.data, router]);

  const mark = async (id?: string) => queryClient.setQueryData(['notices'], await api<NoticeList>(id ? `/notifications/${id}/read` : '/notifications/read-all', { method: 'POST', body: {} }));

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-bold uppercase tracking-wider text-[#5c7267]">Inbox</p>
          <h1 className="font-serif text-2xl font-semibold text-[#11241c] sm:text-3xl">Notifications</h1>
        </div>
        {!!inbox.data?.unread && <Button variant="ghost" onClick={() => mark()}>Mark all as read</Button>}
      </div>
      {inbox.data?.items.length === 0 && <Card><p className="text-sm text-[#5c7267]">Nothing yet. Updates about your bookings, documents, and visa progress will appear here.</p></Card>}
      <ul className="flex flex-col gap-2.5">
        {inbox.data?.items.map((n) => (
          <li key={n.id}>
            <Link
              href={n.link ?? '#'}
              onClick={() => !n.read && void mark(n.id)}
              className={cn(
                'block rounded-2xl border p-4 transition-colors hover:bg-[#f7faf8]',
                n.read ? 'border-[#e4ebe6] bg-white' : 'border-[#b9dec9] bg-[#f2faf5]',
              )}
            >
              <p className={cn('text-sm font-semibold', n.read ? 'text-[#11241c]' : 'text-[#0d6b47]')}>{n.subject}</p>
              <p className="mt-0.5 text-sm text-[#3c5448]">{n.body}</p>
              <p className="mt-1.5 text-xs text-[#6d8277]">{formatDateTime(n.createdAt)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
