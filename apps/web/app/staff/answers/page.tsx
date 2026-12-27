'use client';

import type { AnswerCategory, AnswerGuideView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';
import { useIsAdmin } from '@/lib/use-role';

type Cat = 'ALL' | AnswerCategory;

export default function StaffAnswersPage() {
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Cat>('ALL');
  const [openId, setOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newCat, setNewCat] = useState<AnswerCategory>('PAYING');
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');

  const query = useQuery({
    queryKey: ['staff', 'answers'],
    queryFn: () => api<AnswerGuideView[]>('/staff/answers'),
  });

  const saveAnswer = useMutation({
    mutationFn: () =>
      api<AnswerGuideView>('/staff/admin/answers', {
        method: 'POST',
        body: { category: newCat, question: newQuestion.trim(), answer: newAnswer.trim() },
      }),
    onSuccess: () => {
      setNewQuestion('');
      setNewAnswer('');
      void qc.invalidateQueries({ queryKey: ['staff', 'answers'] });
      toast.success('Answer added to the guide.');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const items = useMemo(() => {
    const all = query.data ?? [];
    const term = q.trim().toLowerCase();
    return all.filter((a) => {
      if (cat !== 'ALL' && a.category !== cat) return false;
      if (!term) return true;
      return a.question.toLowerCase().includes(term) || a.answer.toLowerCase().includes(term);
    });
  }, [query.data, q, cat]);

  const copy = async (item: AnswerGuideView) => {
    try {
      await navigator.clipboard.writeText(item.answer);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Answer guide">
        Approved answers, so everyone at Hajjly says the same thing.
      </PageHead>

      <Panel>
        <div className="flex flex-col gap-4">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the answers…" aria-label="Search the answers" />
          <div className="tp-pills" role="group" aria-label="Filter answers">
            {([['ALL', 'Everything'], ['REFUNDS', 'Refunds'], ['PAYING', 'Paying'], ['VISAS', 'Visas'], ['JOINING', 'Joining'], ['STAYING_SAFE', 'Staying safe']] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={cat === k} onClick={() => setCat(k)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </Panel>

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel>
          {items.length === 0 ? (
            <p className="tp-soft">No matching answers in the guide.</p>
          ) : (
            <div className="tp-list">
              {items.map((item, idx) => {
                const isOpen = openId ? openId === item.id : idx === 0;
                return (
                  <div key={item.id} className="tp-item flex-col items-stretch">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-4 text-left font-semibold"
                      aria-expanded={isOpen}
                      onClick={() => setOpenId(isOpen ? '' : item.id)}
                    >
                      <span>{item.question}</span>
                      <span>{isOpen ? '−' : '+'}</span>
                    </button>
                    {isOpen && (
                      <div className="mt-3 flex flex-col gap-3">
                        <p>{item.answer}</p>
                        <div className="tp-row justify-between">
                          <button type="button" className="tp-b tp-pale" onClick={() => void copy(item)}>
                            {copiedId === item.id ? 'Copied' : 'Copy this answer'}
                          </button>
                          <span className="tp-soft text-[14px]">
                            Checked by {item.checkedBy} on {formatDate(item.checkedAt)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Always say no to these">
            <ul className="tp-dots">
              <li>Never take card details, PINs or OTP codes over the phone.</li>
              <li>Never give a personal bank account for a trip payment.</li>
              <li>Never promise a visa approval date or a refund amount before an admin checks.</li>
              <li>Never share one traveller’s passport or phone number with another.</li>
            </ul>
          </Panel>

          <Panel title="Questions about worship">
            <p className="tp-soft">
              For fiqh questions about Umrah rituals, refer the traveller to their departure’s scholar guide rather than answering yourself.
            </p>
          </Panel>

          {isAdmin && (
            <Panel title="Add an approved answer">
              <div className="flex flex-col gap-2">
                <label htmlFor="ans-cat">Category</label>
                <select id="ans-cat" value={newCat} onChange={(e) => setNewCat(e.target.value as AnswerCategory)}>
                  <option value="PAYING">Paying</option>
                  <option value="REFUNDS">Refunds</option>
                  <option value="VISAS">Visas</option>
                  <option value="JOINING">Joining</option>
                  <option value="STAYING_SAFE">Staying safe</option>
                </select>
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="ans-q">Question</label>
                <input id="ans-q" value={newQuestion} onChange={(e) => setNewQuestion(e.target.value)} placeholder="What travellers ask…" />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="ans-a">Approved answer</label>
                <textarea id="ans-a" rows={3} value={newAnswer} onChange={(e) => setNewAnswer(e.target.value)} placeholder="Clear, accurate reply…" />
              </div>
              <button
                type="button"
                className="tp-b"
                disabled={saveAnswer.isPending || newQuestion.trim().length < 5 || newAnswer.trim().length < 10}
                onClick={() => saveAnswer.mutate()}
              >
                {saveAnswer.isPending ? 'Saving…' : 'Add to guide'}
              </button>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
