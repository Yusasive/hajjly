'use client';

import type { ApplicationReviewView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorText, Facts, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type Decision = 'APPROVE' | 'WAITLIST' | 'DECLINE';

export default function StaffApplicationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();

  const [decision, setDecision] = useState<Decision>('APPROVE');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'applications', 'ALL'],
    queryFn: () => api<ApplicationReviewView[]>('/staff/applications'),
  });

  const submit = useMutation({
    mutationFn: () =>
      api(`/staff/applications/${id}/decision`, {
        method: 'POST',
        body: { decision, note: note.trim() || undefined },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff', 'applications'] });
      void qc.invalidateQueries({ queryKey: ['staff', 'agent', 'home'] });
      router.push('/staff/applications');
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const app = query.data?.find((a) => a.id === id);
  if (!app) return <p className="tp-soft">Application not found.</p>;

  const answers = (app.answers ?? {}) as Record<string, unknown>;
  const name = [app.traveller.firstName, app.traveller.lastName].filter(Boolean).join(' ') || app.traveller.email || 'Applicant';

  return (
    <div className="tp-page">
      <div>
        <Link href="/staff/applications" className="tp-link">
          Back to applications
        </Link>
        <PageHead title={name}>
          Applied to {app.cohort.title} on {formatDate(app.createdAt)}.
        </PageHead>
      </div>

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.9fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="What they told us">
            <div className="flex flex-col gap-4">
              {Object.entries(answers).map(([k, v]) => (
                <div key={k} className="tp-item">
                  <div>
                    <strong className="capitalize">{k.replaceAll('_', ' ')}</strong>
                    <p className="tp-soft">{typeof v === 'string' ? v : JSON.stringify(v)}</p>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Your answer">
            {app.status !== 'PENDING' ? (
              <p className="tp-soft">
                Decision already recorded: <strong>{app.status}</strong>
                {app.reviewNote ? ` — ${app.reviewNote}` : ''}
              </p>
            ) : (
              <>
                <div className="tp-pills" role="group" aria-label="Decision">
                  <button type="button" aria-pressed={decision === 'APPROVE'} onClick={() => setDecision('APPROVE')}>
                    Accept
                  </button>
                  <button type="button" aria-pressed={decision === 'WAITLIST'} onClick={() => setDecision('WAITLIST')}>
                    Waiting list
                  </button>
                  <button type="button" aria-pressed={decision === 'DECLINE'} onClick={() => setDecision('DECLINE')}>
                    Not this time
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  <label htmlFor="app-note">Note for the applicant (optional for accept, helpful for decline)</label>
                  <textarea id="app-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write a warm, clear note…" />
                </div>

                {err && <p className="tp-error">{err}</p>}

                <button type="button" className="tp-b w-full" disabled={submit.isPending} onClick={() => submit.mutate()}>
                  {submit.isPending
                    ? 'Sending…'
                    : decision === 'APPROVE'
                      ? 'Accept and send to operator'
                      : decision === 'WAITLIST'
                        ? 'Add to waiting list'
                        : 'Send decline'}
                </button>
              </>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="This cohort">
            <Facts
              rows={[
                ['Departure', app.cohort.title],
                ['Seats left', `${app.cohort.seatsLeft} of ${app.cohort.capacity}`],
              ]}
            />
          </Panel>

          <Panel title="About them">
            <Facts
              rows={[
                ['Email', app.traveller.email ?? '—'],
                ['Phone', app.traveller.phone ?? '—'],
                ...(app.traveller.city ? [['City', app.traveller.city] as [string, string]] : []),
                ...(app.traveller.profession ? [['Work', app.traveller.profession] as [string, string]] : []),
              ]}
            />
            <p className="tp-soft">You’ll see their passport only after they have a paid seat.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
