'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { SupportConversation } from '@/components/support-thread';
import { api, ApiClientError } from '@/lib/api';
import { useMe } from '@/lib/session';

export default function SupportThreadPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const queryClient = useQueryClient();
  const thread = useQuery({ queryKey: ['support', id], queryFn: () => api<SupportThreadView>(`/support/threads/${id}`), enabled: !!me.data, refetchInterval: 30_000 });
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 px-5 py-10">
      <Link href="/support" className="text-sm text-pine underline">All requests</Link>
      {thread.error && <Notice tone="error">{thread.error instanceof ApiClientError ? thread.error.message : 'Could not load this request.'}</Notice>}
      {thread.data && (
        <>
          <h1 className="text-2xl font-semibold">{thread.data.subject}</h1>
          {thread.data.booking && <p className="text-sm text-ink/60">Booking {thread.data.booking.reference}</p>}
          <SupportConversation thread={thread.data} onReply={async (body) => void queryClient.setQueryData(['support', id], await api<SupportThreadView>(`/support/threads/${id}/messages`, { method: 'POST', body: { body } }))} />
        </>
      )}
    </div>
  );
}
