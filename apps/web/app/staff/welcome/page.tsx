'use client';

import type { AgentProfileView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';

const TASKS = [
  { key: 'mfa', title: 'Set up two-step sign-in', href: '/staff/profile/security' },
  { key: 'answers', title: 'Read the answer guide', href: '/staff/answers' },
  { key: 'practice', title: 'Do the practice questions', href: '#practice' },
  { key: 'profile', title: 'Add your photo and languages', href: '/staff/profile' },
  { key: 'cohort', title: 'Look at a cohort', href: '/staff/overview' },
  { key: 'urgent', title: 'Know what to do in an emergency', href: '/staff/urgent' },
];

const QUIZ = [
  {
    q: 'A traveller emails asking to pay their next instalment into your personal bank account so it clears faster. What do you do?',
    options: [
      'Say no politely, explain that all payments happen only on Hajjly’s Payments page, and report the worry if someone else asked them.',
      'Give them the operator’s WhatsApp number so they can send a transfer directly.',
      'Take their card number over the phone and pay for them.',
    ],
    right: 0,
  },
  {
    q: 'You helped an elderly traveller fill in their application over the phone. Should you approve it yourself?',
    options: [
      'Yes, to save them waiting.',
      'No — another agent must review it to keep decisions fair.',
      'Only if the departure has plenty of seats left.',
    ],
    right: 1,
  },
  {
    q: 'A traveller asks for a refund after cancelling. What do you tell them?',
    options: [
      'Promise the exact naira amount and say it will arrive tomorrow.',
      'Explain the package refund schedule from the Answer Guide and send the request to an admin to calculate and process.',
      'Tell them refunds are never possible.',
    ],
    right: 1,
  },
];

export default function StaffWelcomePage() {
  const qc = useQueryClient();
  const [quizIdx, setQuizIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  const profile = useQuery({
    queryKey: ['staff', 'agent', 'profile'],
    queryFn: () => api<AgentProfileView>('/staff/agent/profile'),
  });

  const saveChecklist = useMutation({
    mutationFn: (next: Record<string, boolean>) => api<AgentProfileView>('/staff/agent/profile', { method: 'PATCH', body: { onboardingChecklist: next } }),
    onSuccess: (updated) => qc.setQueryData(['staff', 'agent', 'profile'], updated),
  });

  if (profile.isLoading) return <Loading />;
  const p = profile.data;
  const checklist = p?.onboardingChecklist ?? {};
  const doneCount = TASKS.filter((t) => checklist[t.key]).length;
  const currentQ = QUIZ[quizIdx]!;

  const toggle = (key: string) => {
    saveChecklist.mutate({ ...checklist, [key]: !checklist[key] });
  };

  return (
    <div className="tp-page">
      <PageHead title={`Welcome to Hajjly, ${p?.firstName ?? 'there'}`}>
        Take today slowly. Finish the first three steps before handling live traveller cases.
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <Panel title={`Your first day (${doneCount} of ${TASKS.length} done)`}>
          <div className="tp-list">
            {TASKS.map((t) => {
              const done = !!checklist[t.key];
              return (
                <div key={t.key} className={done ? 'tp-item' : 'tp-item tp-hot'}>
                  <div>
                    <strong>{t.title}</strong>
                  </div>
                  <div className="tp-row">
                    {t.href !== '#practice' && (
                      <Link href={t.href} className="tp-link">
                        Open
                      </Link>
                    )}
                    <button type="button" className="tp-b tp-pale" disabled={saveChecklist.isPending} onClick={() => toggle(t.key)}>
                      {done ? 'Undo' : 'Mark as done'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title={`Practise (${quizIdx + 1} of ${QUIZ.length})`}>
            <p className="tp-soft">Nobody sees your score.</p>
            <strong>{currentQ.q}</strong>
            <div className="tp-options">
              {currentQ.options.map((opt, idx) => (
                <button key={opt} type="button" aria-pressed={picked === idx} onClick={() => setPicked(idx)}>
                  <span>{opt}</span>
                </button>
              ))}
            </div>
            {picked !== null && (
              <p className={picked === currentQ.right ? 'font-medium text-[#0b3c49]' : 'tp-error'}>
                {picked === currentQ.right ? 'Spot on — that keeps travellers safe and fair.' : 'Not quite — check the Answer Guide and try another option.'}
              </p>
            )}
            <div className="tp-row">
              <button
                type="button"
                className="tp-b tp-dark"
                onClick={() => {
                  setPicked(null);
                  setQuizIdx((i) => (i + 1) % QUIZ.length);
                }}
              >
                Next question
              </button>
            </div>
          </Panel>

          <Panel title="Who to ask">
            <p className="tp-soft">
              {p?.colleagues[0]
                ? `Your teammate ${p.colleagues[0].name} (${p.colleagues[0].email}) is always happy to help.`
                : 'Message an admin whenever you are unsure about a case.'}
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
