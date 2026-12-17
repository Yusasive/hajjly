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
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <Link href="/support" className="text-xs font-semibold text-[#0d6b47] hover:underline">← All support requests</Link>
      {thread.error && <Notice tone="error">{thread.error instanceof ApiClientError ? thread.error.message : 'Could not load this request.'}</Notice>}
      {thread.data && (
        <>
          <div className="flex flex-col gap-1">
            <h1 className="font-serif text-2xl font-semibold text-[#11241c]">{thread.data.subject}</h1>
            {thread.data.booking && <p className="text-xs font-semibold uppercase tracking-wider text-[#5c7267]">Booking {thread.data.booking.reference}</p>}
          </div>
          <SupportConversation thread={thread.data} onReply={async (body) => void queryClient.setQueryData(['support', id], await api<SupportThreadView>(`/support/threads/${id}/messages`, { method: 'POST', body: { body } }))} />
        </>
      )}
    </div>
  );
}
