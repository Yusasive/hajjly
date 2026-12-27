'use client';

import type { OperatorReviewsView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

type TopicFilter = 'ALL' | 'GUIDES' | 'HOTELS' | 'TRAVEL';

const BAR_COLORS = ['#0b3c49', '#3f7583', '#d3dee1', '#e27d26'];

export default function OperatorReviewsPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<TopicFilter>('ALL');
  const [note, setNote] = useState('');

  const query = useQuery({
    queryKey: ['operator', 'reviews', id],
    queryFn: () => api<OperatorReviewsView>(`/operator/cohorts/${id}/reviews`),
  });

  useEffect(() => {
    if (query.data?.improvementNote !== undefined) {
      setNote(query.data.improvementNote ?? '');
    }
  }, [query.data?.improvementNote]);

  const saveNote = useMutation({
    mutationFn: () => api<OperatorReviewsView>(`/operator/cohorts/${id}/reviews/note`, { method: 'PUT', body: { note } }),
    onSuccess: (updated) => {
      toast.success('Saved.');
      qc.setQueryData(['operator', 'reviews', id], updated);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const data = query.data;
  const lowest = useMemo(() => {
    if (!data || data.respondedCount === 0) return null;
    return [...data.scores].sort((a, b) => a.average - b.average)[0] ?? null;
  }, [data]);

  if (query.isLoading) return <Loading />;
  if (!data) return <p className="tp-soft">Could not load traveller feedback.</p>;

  const quotes = filter === 'ALL' ? data.quotes : data.quotes.filter((q) => q.topic === filter);

  return (
    <div className="tp-page">
      <div>
        <Link href={`/operator/departures/${id}`} className="tp-link">
          Back to departure
        </Link>
        <PageHead title="What travellers said">
          {data.cohortTitle}. {data.respondedCount} of {data.totalTravellers} answered.
        </PageHead>
      </div>

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <Panel title="Scores">
          {data.respondedCount === 0 ? (
            <p className="tp-soft">No scores submitted yet. Travellers can leave anonymous feedback once the trip returns.</p>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="tp-row tp-soft text-[14px]">
                <span>■ Excellent</span>
                <span>■ Good</span>
                <span>■ Fine</span>
                <span>■ Not great</span>
              </div>
              {data.scores.map((s) => {
                const total = Math.max(1, s.distribution.reduce((a, b) => a + b, 0));
                return (
                  <div key={s.key} className="flex flex-col gap-2">
                    <div className="tp-row justify-between">
                      <strong>{s.label}</strong>
                      <strong className="text-[20px]">{s.average.toFixed(1)}</strong>
                    </div>
                    <div className="tp-stack">
                      {s.distribution.map((count, i) => (
                        <span key={i} style={{ width: `${(count / total) * 100}%`, background: BAR_COLORS[i] }} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel title={lowest ? `Start with ${lowest.label.toLowerCase()}` : 'Notes for next time'}>
          <p className="tp-soft">
            {lowest
              ? `${lowest.label} scored ${lowest.average.toFixed(1)} — the lowest area on this trip. Write down what you’ll improve for the next batch.`
              : 'Keep a note of what worked well and what to improve for your next departure.'}
          </p>
          <div className="flex flex-col gap-2">
            <label htmlFor="imp-note">What will you change?</label>
            <textarea id="imp-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Confirm closer Makkah hotel or shuttle frequency…" />
          </div>
          <button type="button" className="tp-b tp-dark" disabled={saveNote.isPending} onClick={() => saveNote.mutate()}>
            {saveNote.isPending ? 'Saving…' : 'Save'}
          </button>
        </Panel>
      </div>

      <Panel title="In their words">
        <div className="tp-pills" role="group" aria-label="Filter comments">
          <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>
            Everything
          </button>
          <button type="button" aria-pressed={filter === 'GUIDES'} onClick={() => setFilter('GUIDES')}>
            Guides
          </button>
          <button type="button" aria-pressed={filter === 'HOTELS'} onClick={() => setFilter('HOTELS')}>
            Hotels
          </button>
          <button type="button" aria-pressed={filter === 'TRAVEL'} onClick={() => setFilter('TRAVEL')}>
            Travel
          </button>
        </div>

        {quotes.length === 0 ? (
          <p className="tp-soft">No written comments in this category yet.</p>
        ) : (
          <div className="tp-trips">
            {quotes.map((q) => (
              <div key={q.id} className="tp-room">
                <Tag>
                  {q.topic === 'GUIDES'
                    ? 'About the guides'
                    : q.topic === 'HOTELS'
                      ? 'About the hotels'
                      : q.topic === 'TRAVEL'
                        ? 'About the travel'
                        : 'About the trip'}
                </Tag>
                <p>“{q.text}”</p>
              </div>
            ))}
          </div>
        )}
        <p className="tp-soft">Comments are anonymous so travellers can be honest.</p>
      </Panel>
    </div>
  );
}
