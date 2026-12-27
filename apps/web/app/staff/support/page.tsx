'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';

type InboxFilter = 'mine' | 'unassigned' | 'all';

export default function StaffSupportInboxPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [err, setErr] = useState<string>();

  const listQuery = useQuery({
    queryKey: ['staff', 'support', 'inbox'],
    queryFn: () => api<SupportThreadView[]>('/staff/support/threads'),
    refetchInterval: 30_000,
  });

  const threads = listQuery.data ?? [];
  const counts = useMemo(
    () => ({
      mine: threads.filter((t) => t.assignee?.id === me.data?.id).length,
      unassigned: threads.filter((t) => !t.assignee).length,
      all: threads.length,
    }),
    [threads, me.data?.id],
  );

  const visible = useMemo(() => {
    if (filter === 'mine') return threads.filter((t) => t.assignee?.id === me.data?.id);
    if (filter === 'unassigned') return threads.filter((t) => !t.assignee);
    return threads;
  }, [threads, filter, me.data?.id]);

  const activeId = selectedId ?? visible[0]?.id ?? threads[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['staff', 'support', 'thread', activeId],
    queryFn: () => api<SupportThreadView>(`/staff/support/threads/${activeId}`),
    enabled: !!activeId,
  });

  const sendReply = useMutation({
    mutationFn: () =>
      api<SupportThreadView>(`/staff/support/threads/${activeId}/messages`, {
        method: 'POST',
        body: { body: replyBody, internal },
      }),
    onSuccess: (updated) => {
      setReplyBody('');
      setInternal(false);
      setErr(undefined);
      qc.setQueryData(['staff', 'support', 'thread', activeId], updated);
      void qc.invalidateQueries({ queryKey: ['staff', 'support', 'inbox'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  const resolve = useMutation({
    mutationFn: () => api<SupportThreadView>(`/staff/support/threads/${activeId}`, { method: 'PATCH', body: { status: 'RESOLVED' } }),
    onSuccess: (updated) => {
      qc.setQueryData(['staff', 'support', 'thread', activeId], updated);
      void qc.invalidateQueries({ queryKey: ['staff', 'support', 'inbox'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (listQuery.isLoading) return <Loading />;
  const active = detailQuery.data;

  return (
    <div className="tp-page">
      <PageHead title="Messages">
        One inbox for the whole team. Take a conversation and it’s yours to answer.
      </PageHead>

      <div className="tp-two" style={{ '--l': '0.95fr', '--r': '1.35fr' } as React.CSSProperties}>
        <Panel>
          <div className="tp-pills" role="group" aria-label="Filter inbox">
            <button type="button" aria-pressed={filter === 'mine'} onClick={() => setFilter('mine')}>
              Yours {counts.mine}
            </button>
            <button type="button" aria-pressed={filter === 'unassigned'} onClick={() => setFilter('unassigned')}>
              Nobody’s yet {counts.unassigned}
            </button>
            <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              Everyone’s {counts.all}
            </button>
          </div>

          {visible.length === 0 ? (
            <p className="tp-soft">No open conversations in this view.</p>
          ) : (
            <div className="tp-list">
              {visible.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={t.id === activeId ? 'tp-item tp-hot text-left' : 'tp-item text-left'}
                  onClick={() => setSelectedId(t.id)}
                >
                  <div>
                    <strong>{t.traveller.name}</strong>
                    <p className="tp-soft text-[15px]">{t.subject}</p>
                  </div>
                  {t.assignee?.id === me.data?.id ? <Tag tone="good">Yours</Tag> : t.awaitingStaff ? <Tag tone="warn">Waiting</Tag> : null}
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          {!active ? (
            <p className="tp-soft">Choose a conversation on the left to reply.</p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="tp-row justify-between items-start">
                <div>
                  <h2>{active.traveller.name}</h2>
                  <p className="tp-soft">
                    {active.subject}
                    {active.booking ? (
                      <>
                        {' · '}
                        <Link href={`/staff/bookings/${active.booking.id}`} className="tp-link">
                          See their trip
                        </Link>
                      </>
                    ) : null}
                  </p>
                </div>
                {active.status !== 'RESOLVED' && (
                  <button type="button" className="tp-b tp-pale" disabled={resolve.isPending} onClick={() => resolve.mutate()}>
                    Mark as done
                  </button>
                )}
              </div>

              <ul className="tp-chat" role="log" aria-label="Conversation">
                {(active.messages ?? []).map((m) => (
                  <li
                    key={m.id}
                    className={m.internal ? 'border border-[#e27d26] bg-[#f9e7d7] text-[#06222a]' : m.fromStaff ? 'tp-mine' : undefined}
                  >
                    {m.internal && <strong className="mb-1 block text-[14px]">Team note only</strong>}
                    <p>{m.body}</p>
                    <small>
                      {m.senderName} · {formatDate(m.createdAt)}
                    </small>
                  </li>
                ))}
              </ul>

              <div className="tp-row text-[15px]">
                <span className="tp-soft">Quick answers:</span>
                <Link href="/staff/answers" className="tp-link">
                  Open the answer guide
                </Link>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="ag-reply">Your reply</label>
                <textarea id="ag-reply" rows={3} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Write your reply or team note…" />
              </div>

              <label className="tp-check">
                <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                <span>Team note only. {active.traveller.name.split(' ')[0]} won’t see it.</span>
              </label>

              {err && <p className="tp-error">{err}</p>}

              <button
                type="button"
                className={internal ? 'tp-b tp-dark' : 'tp-b'}
                disabled={!replyBody.trim() || sendReply.isPending}
                onClick={() => sendReply.mutate()}
              >
                {sendReply.isPending ? 'Sending…' : internal ? 'Save team note' : `Send to ${active.traveller.name.split(' ')[0]}`}
              </button>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
