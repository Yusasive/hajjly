'use client';

import type { SupportThreadView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Listen } from '@/components/traveller/listen';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

export default function OperatorMessagesPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'needs' | 'all'>('needs');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newBody, setNewBody] = useState('');
  const [replyBody, setReplyBody] = useState('');

  const listQuery = useQuery({
    queryKey: ['operator', 'messages'],
    queryFn: () => api<SupportThreadView[]>('/operator/messages/threads'),
  });

  const threads = listQuery.data ?? [];
  const needsReply = useMemo(() => threads.filter((t) => t.status === 'PENDING_TRAVELLER'), [threads]);
  const visible = filter === 'needs' ? needsReply : threads;
  const activeId = selectedId ?? visible[0]?.id ?? threads[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['operator', 'messages', activeId],
    queryFn: () => api<SupportThreadView>(`/operator/messages/threads/${activeId}`),
    enabled: !!activeId && !composing,
  });

  const createThread = useMutation({
    mutationFn: () =>
      api<SupportThreadView>('/operator/messages/threads', {
        method: 'POST',
        body: { subject: newSubject, body: newBody },
      }),
    onSuccess: (created) => {
      setNewSubject('');
      setNewBody('');
      setComposing(false);
      setFilter('all');
      setSelectedId(created.id);
      void qc.invalidateQueries({ queryKey: ['operator', 'messages'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const sendReply = useMutation({
    mutationFn: () =>
      api<SupportThreadView>(`/operator/messages/threads/${activeId}/messages`, {
        method: 'POST',
        body: { body: replyBody },
      }),
    onSuccess: (updated) => {
      setReplyBody('');
      qc.setQueryData(['operator', 'messages', activeId], updated);
      void qc.invalidateQueries({ queryKey: ['operator', 'messages'] });
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (listQuery.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Messages">
        Questions and changes from Hajjly, in one place. We email you when there’s a new one.
      </PageHead>

      <div className="tp-two" style={{ '--l': '0.95fr', '--r': '1.35fr' } as React.CSSProperties}>
        <Panel title="From Hajjly">
          <div className="tp-pills" role="group" aria-label="Filter threads">
            <button type="button" aria-pressed={filter === 'needs'} onClick={() => setFilter('needs')}>
              Needs a reply {needsReply.length}
            </button>
            <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              Everything {threads.length}
            </button>
          </div>

          {visible.length === 0 ? (
            <p className="tp-soft">
              {filter === 'needs' ? 'No threads waiting on your reply right now.' : 'No messages yet.'}
            </p>
          ) : (
            <div className="tp-list">
              {visible.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={t.id === activeId && !composing ? 'tp-item tp-hot text-left' : 'tp-item text-left'}
                  onClick={() => {
                    setComposing(false);
                    setSelectedId(t.id);
                  }}
                >
                  <div>
                    <strong>{t.subject}</strong>
                    <p className="tp-soft text-[15px]">{formatDate(t.lastMessageAt)}</p>
                  </div>
                  {t.status === 'PENDING_TRAVELLER' && <Tag tone="warn">Needs a reply</Tag>}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="tp-b tp-dark w-full"
            onClick={() => {
              setComposing(true);
            }}
          >
            Write to Hajjly
          </button>
        </Panel>

        <Panel title={composing ? 'Write to Hajjly' : detailQuery.data?.subject ?? 'Conversation'}>

          {composing ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <label htmlFor="msg-subject">Subject</label>
                <input id="msg-subject" value={newSubject} onChange={(e) => setNewSubject(e.target.value)} placeholder="e.g. Updated licence or hotel change" />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="msg-body">Message</label>
                <textarea id="msg-body" rows={5} value={newBody} onChange={(e) => setNewBody(e.target.value)} placeholder="Write your message to Hajjly…" />
              </div>
              <div className="tp-row">
                <button
                  type="button"
                  className="tp-b"
                  disabled={newSubject.trim().length < 2 || newBody.trim().length < 2 || createThread.isPending}
                  onClick={() => createThread.mutate()}
                >
                  {createThread.isPending ? 'Sending…' : 'Send'}
                </button>
                <button type="button" className="tp-link" onClick={() => setComposing(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : detailQuery.isLoading ? (
            <Loading />
          ) : !detailQuery.data ? (
            <p className="tp-soft">Pick a conversation on the left, or start a new one with Hajjly.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {detailQuery.data.status === 'PENDING_TRAVELLER' && <Tag tone="warn">Needs a reply</Tag>}
              <ul className="tp-chat" role="log" aria-label="Conversation">
                {(detailQuery.data.messages ?? []).map((m) => (
                  <li key={m.id} className={m.fromStaff ? undefined : 'tp-mine'}>
                    <p>{m.body}</p>
                    <small>
                      {m.senderName} · {formatDate(m.createdAt)}
                    </small>
                    {m.fromStaff && <Listen text={m.body} label={`message from ${m.senderName}`} />}
                  </li>
                ))}
              </ul>

              <div className="flex flex-col gap-2">
                <label htmlFor="reply-box">Your reply</label>
                <textarea id="reply-box" rows={3} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Write your reply…" />
              </div>
              <button
                type="button"
                className="tp-b"
                disabled={replyBody.trim().length < 2 || sendReply.isPending}
                onClick={() => sendReply.mutate()}
              >
                {sendReply.isPending ? 'Sending…' : 'Send'}
              </button>
            </div>
          )}
        </Panel>
      </div>

      <div className="tp-two">
        <Panel title="Keep it here">
          <p className="tp-soft">
            Hajjly will never ask for bank account changes or password codes over WhatsApp. Always confirm settlement details inside Messages.
          </p>
        </Panel>

        <Panel title="Something urgent?">
          <p className="tp-soft">If a traveller is unwell, missing or needs immediate help on a trip, don’t wait for a message reply.</p>
          <Link href="/operator/urgent" className="tp-link">
            Open an urgent case
          </Link>
        </Panel>
      </div>
    </div>
  );
}
