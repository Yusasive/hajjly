'use client';

import type { CohortAdminView, OperatorCohortNeedRow } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { DepartureTabs } from '@/components/operator/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

export default function OperatorSupportNeedsPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [arranged, setArranged] = useState(true);

  const cohort = useQuery({ queryKey: ['operator', 'cohort', id], queryFn: () => api<CohortAdminView>(`/operator/cohorts/${id}`) });
  const needs = useQuery({ queryKey: ['operator', 'needs', id], queryFn: () => api<OperatorCohortNeedRow[]>(`/operator/cohorts/${id}/needs`) });

  const saveReply = useMutation({
    mutationFn: (bookingId: string) =>
      api(`/operator/bookings/${bookingId}/needs-reply`, { method: 'POST', body: { text: replyText, arranged } }),
    onSuccess: () => {
      setEditingId(null);
      setReplyText('');
      void qc.invalidateQueries({ queryKey: ['operator', 'needs', id] });
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (cohort.isLoading || needs.isLoading) return <Loading />;

  const rows = needs.data ?? [];
  const toPlan = rows.filter((r) => !r.arranged).length;

  return (
    <div className="tp-page">
      <PageHead title={cohort.data?.title ?? 'Support needs'}>
        Accessibility, medical and dietary support requested by travellers on this departure.
      </PageHead>

      <DepartureTabs cohortId={id} />

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.85fr' } as React.CSSProperties}>
        <Panel title={rows.length === 0 ? 'No support requests yet' : `${toPlan} of ${rows.length} still to plan`}>
          {rows.length === 0 ? (
            <p className="tp-soft">When travellers share mobility, health or dietary needs, they appear here.</p>
          ) : (
            <div className="tp-list">
              {rows.map((r) => (
                <div key={r.bookingId} className={r.arranged ? 'tp-item' : 'tp-item tp-hot'}>
                  <div className="flex flex-col gap-1">
                    <strong>{r.summary}</strong>
                    <p className="tp-soft">
                      {r.travellerName}
                      {r.detail ? ` · ${r.detail}` : ''}
                    </p>
                    {r.replyText && <p className="text-[15px] font-medium">Plan: {r.replyText}</p>}
                  </div>
                  <div className="tp-row">
                    <Tag tone={r.arranged ? 'good' : 'warn'}>{r.arranged ? 'Arranged' : 'To plan'}</Tag>
                    <button
                      type="button"
                      className="tp-link"
                      onClick={() => {
                        setEditingId(r.bookingId);
                        setReplyText(r.replyText ?? '');
                        setArranged(true);
                      }}
                    >
                      {r.arranged ? 'Update' : `Plan for ${r.travellerName.split(' ')[0]}`}
                    </button>
                  </div>

                  {editingId === r.bookingId && (
                    <div className="tp-full mt-2 flex flex-col gap-3 rounded-xl bg-[#fcfdfd] p-4">
                      <label htmlFor={`reply-${r.bookingId}`}>What have you arranged?</label>
                      <textarea
                        id={`reply-${r.bookingId}`}
                        rows={3}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Describe the arrangement so the traveller sees it in their dashboard…"
                      />
                      <label className="tp-check">
                        <input type="checkbox" checked={arranged} onChange={(e) => setArranged(e.target.checked)} />
                        <span>Mark as arranged</span>
                      </label>
                      <div className="tp-row">
                        <button
                          type="button"
                          className="tp-b tp-dark"
                          disabled={replyText.trim().length < 2 || saveReply.isPending}
                          onClick={() => saveReply.mutate(r.bookingId)}
                        >
                          {saveReply.isPending ? 'Saving…' : 'Save plan'}
                        </button>
                        <button type="button" className="tp-link" onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Keep this private">
            <p className="tp-soft">
              Only Operations, your trip guides and the Hajjly agent can see this page. Every view is logged in Activity, and all support notes are automatically deleted 90 days after the trip returns.
            </p>
          </Panel>

          <Panel title="For the whole group">
            <ul className="tp-dots">
              <li>Confirm ground-floor or lift-access rooms before arrival.</li>
              <li>Brief guides on slower walking pace and rest stops.</li>
              <li>Share allergen notes with hotel catering ahead of time.</li>
              <li>Keep cold-chain storage ready at airport and hotel check-in.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
