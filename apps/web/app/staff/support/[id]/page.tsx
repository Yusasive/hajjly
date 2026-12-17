'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { Button } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/console/shell';
import { StatusBadge } from '@/components/status-badge';
import { SupportConversation } from '@/components/support-thread';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';

export default function StaffSupportThread() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const queryClient = useQueryClient();
  const key = ['staff', 'support', 'thread', id];
  const thread = useQuery({ queryKey: key, queryFn: () => api<SupportThreadView>(`/staff/support/threads/${id}`), refetchInterval: 30_000 });
  const set = (t: SupportThreadView) => {
    queryClient.setQueryData(key, t);
    void queryClient.invalidateQueries({ queryKey: ['staff', 'support'] });
  };
  const t = thread.data;
  if (!t || !me.data) return <p aria-busy>Loading…</p>;
  return (
    <>
      <Link href="/staff/support" className="text-sm text-pine underline">Back to inbox</Link>
      <PageHeader
        title={t.subject}
        subtitle={<>{t.traveller.name} · {[t.traveller.phone, t.traveller.email].filter(Boolean).join(' · ')}{t.booking && <> · <Link href={`/staff/bookings/${t.booking.id}`} className="text-pine underline">{t.booking.reference}</Link></>}</>}
        action={
          <div className="flex items-center gap-2">
            <StatusBadge status={t.status} />
            {t.assignee?.id !== me.data.id && <Button variant="secondary" onClick={async () => set(await api(`/staff/support/threads/${id}`, { method: 'PATCH', body: { assigneeId: me.data!.id } }))}>Assign to me</Button>}
            {t.status !== 'RESOLVED' && <Button variant="secondary" onClick={async () => set(await api(`/staff/support/threads/${id}`, { method: 'PATCH', body: { status: 'RESOLVED' } }))}>Mark resolved</Button>}
          </div>
        }
      />
      <SupportConversation staffView thread={t} onReply={async (body) => set(await api(`/staff/support/threads/${id}/messages`, { method: 'POST', body: { body } }))} />
    </>
  );
}
