'use client';

import type { StaffTaskView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorText, Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type Outcome = 'REACHED' | 'NO_ANSWER' | 'WRONG_NUMBER';

export default function StaffTasksPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>('REACHED');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'tasks'],
    queryFn: () => api<StaffTaskView[]>('/staff/tasks'),
  });

  const complete = useMutation({
    mutationFn: () => api(`/staff/tasks/${active!.id}/complete`, { method: 'POST', body: { outcome, note } }),
    onSuccess: () => {
      setNote('');
      setErr(undefined);
      void qc.invalidateQueries({ queryKey: ['staff', 'tasks'] });
      void qc.invalidateQueries({ queryKey: ['staff', 'agent', 'home'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const tasks = query.data ?? [];
  const openTasks = tasks.filter((t) => !t.completedAt);
  const active = tasks.find((t) => t.id === selectedId) ?? openTasks[0] ?? tasks[0];

  return (
    <div className="tp-page">
      <PageHead title="Asked by an admin">
        Things only you can do, because you know the traveller. Admins see it when you’re done.
      </PageHead>

      {!active ? (
        <Panel>
          <p className="tp-soft">No tasks assigned by an admin right now.</p>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '0.95fr', '--r': '1.35fr' } as React.CSSProperties}>
          <Panel title="For you">
            <div className="tp-list">
              {tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={t.id === active.id ? 'tp-item tp-hot text-left' : 'tp-item text-left'}
                  onClick={() => setSelectedId(t.id)}
                >
                  <div>
                    <strong>{t.title}</strong>
                    <p className="tp-soft text-[15px]">{t.dueAt ? `By ${formatDate(t.dueAt)}` : formatDate(t.createdAt)}</p>
                  </div>
                  <Tag tone={t.completedAt ? 'good' : 'warn'}>{t.completedAt ? 'Done' : 'Open'}</Tag>
                </button>
              ))}
            </div>
          </Panel>

          <Panel title={active.title}>
            <div className="tp-item">
              <div>
                <strong>Note from {active.assignedBy}</strong>
                <p className="tp-soft">{active.note}</p>
              </div>
            </div>

            {active.travellerName && (
              <Facts
                rows={[
                  ['Traveller', active.travellerName],
                  ...(active.cohortTitle ? [['Departure', active.cohortTitle] as [string, string]] : []),
                ]}
              />
            )}

            {active.travellerPhone && (
              <a href={`tel:${active.travellerPhone}`} className="tp-b tp-dark">
                Call {active.travellerName?.split(' ')[0] ?? 'traveller'}, {active.travellerPhone}
              </a>
            )}

            {active.completedAt ? (
              <p className="font-medium text-[#0b3c49]">
                Completed ({active.outcome?.toLowerCase().replaceAll('_', ' ')}) — {active.outcomeNote}
              </p>
            ) : (
              <>
                <div className="tp-pills" role="group" aria-label="Call outcome">
                  {([['REACHED', 'I reached them'], ['NO_ANSWER', 'No answer'], ['WRONG_NUMBER', 'Wrong number']] as const).map(([k, label]) => (
                    <button key={k} type="button" aria-pressed={outcome === k} onClick={() => setOutcome(k)}>
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col gap-2">
                  <label htmlFor="task-note">What did you agree?</label>
                  <textarea id="task-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write what happened so the admin knows what to do next…" />
                </div>

                {err && <p className="tp-error">{err}</p>}

                <button type="button" className="tp-b w-full" disabled={note.trim().length < 2 || complete.isPending} onClick={() => complete.mutate()}>
                  {complete.isPending ? 'Saving…' : 'Tell the admin'}
                </button>
              </>
            )}
          </Panel>
        </div>
      )}

      <div className="tp-two">
        <Panel title="On the call">
          <ul className="tp-dots">
            <li>Never ask for a sign-in code, PIN or card number.</li>
            <li>Confirm their name and departure before sharing booking details.</li>
            <li>Direct them to their Payments page or a payment link for any payment.</li>
          </ul>
        </Panel>
        <Panel title="Can’t reach them?">
          <p className="tp-soft">Try 3 times over 2 working days. Their seat stays safe while an admin holds their due date.</p>
        </Panel>
      </div>
    </div>
  );
}
