'use client';

import type { SiteContentConfig } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AdminSetupTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

type Tab = 'faq' | 'guide' | 'photos';

export default function AdminContentPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('faq');
  const [draft, setDraft] = useState<SiteContentConfig | null>(null);
  const [newQ, setNewQ] = useState('');
  const [newA, setNewA] = useState('');

  const query = useQuery({
    queryKey: ['staff', 'admin', 'content'],
    queryFn: () => api<SiteContentConfig>('/staff/admin/content'),
  });

  useEffect(() => {
    if (query.data && !draft) setDraft(query.data);
  }, [query.data, draft]);

  const save = useMutation({
    mutationFn: (next: SiteContentConfig) => api<SiteContentConfig>('/staff/admin/content', { method: 'PUT', body: next }),
    onSuccess: (saved) => {
      setDraft(saved);
      qc.setQueryData(['staff', 'admin', 'content'], saved);
      toast.success('Website content saved.');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading || !draft) return <Loading />;

  const addFaq = () => {
    if (newQ.trim().length < 5 || newA.trim().length < 5) return;
    const next: SiteContentConfig = {
      ...draft,
      faqs: [...draft.faqs, { id: `faq-${Date.now()}`, question: newQ.trim(), answer: newA.trim() }],
    };
    setNewQ('');
    setNewA('');
    save.mutate(next);
  };

  return (
    <div className="tp-page">
      <PageHead title="Website and Umrah guide">
        Manage public FAQ wording, scholar-checked Umrah guide copy, and modest trip photography.
      </PageHead>

      <AdminSetupTabs />

      <div className="tp-pills" role="group" aria-label="Content sections">
        <button type="button" aria-pressed={tab === 'faq'} onClick={() => setTab('faq')}>
          Questions ({draft.faqs.length})
        </button>
        <button type="button" aria-pressed={tab === 'guide'} onClick={() => setTab('guide')}>
          Umrah guide ({draft.guideSteps.length})
        </button>
        <button type="button" aria-pressed={tab === 'photos'} onClick={() => setTab('photos')}>
          Trip photos
        </button>
      </div>

      {tab === 'faq' && (
        <div className="tp-two">
          <Panel title="Public questions">
            <div className="tp-list">
              {draft.faqs.map((f) => (
                <div key={f.id} className="tp-item">
                  <div>
                    <strong>{f.question}</strong>
                    <p className="tp-soft">{f.answer}</p>
                  </div>
                  <div className="tp-row">
                    <Tag tone="good">Live</Tag>
                    <button
                      type="button"
                      className="tp-link"
                      disabled={save.isPending}
                      onClick={() => save.mutate({ ...draft, faqs: draft.faqs.filter((x) => x.id !== f.id) })}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Add a question">
            <div className="flex flex-col gap-2">
              <label htmlFor="faq-q">Question</label>
              <input id="faq-q" value={newQ} onChange={(e) => setNewQ(e.target.value)} placeholder="e.g. Can I pay in Naira by bank transfer?" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="faq-a">Answer</label>
              <textarea id="faq-a" rows={4} value={newA} onChange={(e) => setNewA(e.target.value)} placeholder="Clear, plain-language answer…" />
            </div>
            <button type="button" className="tp-b" disabled={save.isPending || newQ.trim().length < 5 || newA.trim().length < 5} onClick={addFaq}>
              {save.isPending ? 'Saving…' : 'Publish question'}
            </button>
          </Panel>
        </div>
      )}

      {tab === 'guide' && (
        <Panel title="Umrah guide steps">
          <div className="tp-list">
            {draft.guideSteps.map((g, idx) => (
              <div key={g.id} className="tp-item flex-col items-stretch gap-2">
                <input
                  value={g.title}
                  onChange={(e) => {
                    const next = [...draft.guideSteps];
                    next[idx] = { ...g, title: e.target.value };
                    setDraft({ ...draft, guideSteps: next });
                  }}
                />
                <textarea
                  rows={2}
                  value={g.body}
                  onChange={(e) => {
                    const next = [...draft.guideSteps];
                    next[idx] = { ...g, body: e.target.value };
                    setDraft({ ...draft, guideSteps: next });
                  }}
                />
              </div>
            ))}
          </div>
          <button type="button" className="tp-b" disabled={save.isPending} onClick={() => save.mutate(draft)}>
            {save.isPending ? 'Saving…' : 'Save Umrah guide'}
          </button>
        </Panel>
      )}

      {tab === 'photos' && (
        <Panel title="Trip photos">
          <p className="tp-soft">
            Use real, modest photographs with traveller permission. Never publish AI-generated people or identifiable faces without consent.
          </p>
        </Panel>
      )}
    </div>
  );
}
