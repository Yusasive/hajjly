'use client';

import type { NoticeList } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

function dayBucket(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffDays = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return formatDate(iso);
}

export default function OperatorNotificationsPage() {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['notices'],
    queryFn: () => api<NoticeList>('/notifications'),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notices'] }),
  });

  const markAll = useMutation({
    mutationFn: () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notices'] }),
  });

  const grouped = useMemo(() => {
    const map = new Map<string, NoticeList['items']>();
    for (const item of query.data?.items ?? []) {
      const key = dayBucket(item.createdAt);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [query.data]);

  if (query.isLoading) return <Loading />;

  const unread = query.data?.unread ?? 0;

  return (
    <div className="tp-page">
      <PageHead title="Notifications">
        Everything Hajjly has emailed or sent to your operator account.
      </PageHead>

      <Panel>
        <div className="tp-row justify-between">
          <h2 className="font-serif text-[27px] font-normal">
            {unread === 0 ? 'All caught up' : `${unread} new`}
          </h2>
          {unread > 0 && (
            <button type="button" className="tp-b tp-pale" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
              {markAll.isPending ? 'Marking…' : 'Mark all as read'}
            </button>
          )}
        </div>

        {grouped.length === 0 ? (
          <p className="tp-soft">No notifications yet.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {grouped.map(([day, items]) => (
              <div key={day} className="flex flex-col gap-3">
                <h3>{day}</h3>
                <div className="tp-list">
                  {items.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      className={n.read ? 'tp-item text-left' : 'tp-item tp-hot text-left'}
                      onClick={() => {
                        if (!n.read) markRead.mutate(n.id);
                      }}
                    >
                      <div>
                        <strong>{n.subject ?? 'Update from Hajjly'}</strong>
                        {n.body && <p className="tp-soft">{n.body}</p>}
                      </div>
                      {!n.read && <Tag tone="warn">New</Tag>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
