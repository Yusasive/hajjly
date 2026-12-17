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
    <div className="mx-auto flex max-w-2xl flex-col gap-4 px-5 py-10">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Notifications</h1>
        {!!inbox.data?.unread && <Button variant="ghost" onClick={() => mark()}>Mark all as read</Button>}
      </div>
      {inbox.data?.items.length === 0 && <Card><p className="text-ink/60">Nothing yet. Updates about your bookings will appear here.</p></Card>}
      <ul className="flex flex-col gap-2">
        {inbox.data?.items.map((n) => (
          <li key={n.id}>
            <Link
              href={n.link ?? '#'}
              onClick={() => !n.read && void mark(n.id)}
              className={cn('block rounded-2xl border p-4 hover:bg-sand-100', n.read ? 'border-ink/10 bg-white' : 'border-pine/30 bg-pine/5')}
            >
              <p className={cn('font-medium', !n.read && 'text-pine')}>{n.subject}</p>
              <p className="text-sm text-ink/80">{n.body}</p>
              <p className="mt-1 text-xs text-ink/50">{formatDateTime(n.createdAt)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
