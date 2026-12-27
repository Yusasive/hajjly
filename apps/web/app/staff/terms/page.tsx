'use client';

import type { PublishedTermsDoc } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AdminSetupTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function AdminTermsPage() {
  const qc = useQueryClient();
  const termsQuery = useQuery({
    queryKey: ['staff', 'admin', 'terms'],
    queryFn: () => api<PublishedTermsDoc[]>('/staff/admin/terms'),
  });

  const docs = termsQuery.data ?? [];
  const [docId, setDocId] = useState('');
  const [version, setVersion] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string>();

  useEffect(() => {
    if (docs.length > 0 && !docId) {
      setDocId(docs[0]!.id);
      setBody(docs[0]!.body);
    }
  }, [docs, docId]);

  const activeDoc = docs.find((d) => d.id === docId);

  const requestApproval = useMutation({
    mutationFn: () =>
      api('/staff/admin/approvals', {
        method: 'POST',
        body: {
          kind: 'TERMS',
          entityType: 'Terms',
          entityId: docId,
          title: `Publish ${version.trim() || 'updated'} ${activeDoc?.title ?? 'terms'}`,
          summary,
          payload: { docId, version: version.trim() || undefined, title: activeDoc?.title, body },
        },
      }),
    onSuccess: () => {
      setErr(undefined);
      setSent(true);
      setSummary('');
      setVersion('');
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'approvals'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (termsQuery.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Terms and agreements">
        Versioned legal agreements. Publishing a new version always requires a second super admin to approve.
      </PageHead>

      <AdminSetupTabs />

      <div className="tp-two">
        <Panel title="Current published versions">
          <div className="tp-list">
            {docs.map((d) => (
              <div key={d.id} className="tp-item">
                <div>
                  <strong>{d.title}</strong>
                  <p className="tp-soft">Updated {d.updated} — {d.body.slice(0, 120)}</p>
                </div>
                <Tag tone="good">{d.version}</Tag>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Propose a new version">
          <div className="flex flex-col gap-2">
            <label htmlFor="tm-doc">Document</label>
            <select
              id="tm-doc"
              value={docId}
              onChange={(e) => {
                setDocId(e.target.value);
                const found = docs.find((x) => x.id === e.target.value);
                if (found) setBody(found.body);
              }}
            >
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="tm-ver">New version label</label>
            <input id="tm-ver" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="e.g. v4" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="tm-sum">What changed?</label>
            <textarea id="tm-sum" rows={2} value={summary} onChange={(e) => { setSummary(e.target.value); setSent(false); }} placeholder="Explain the change in plain language for the second super admin…" />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="tm-body">Agreement wording</label>
            <textarea id="tm-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          {err && <p className="tp-error">{err}</p>}
          {sent && <p className="font-medium text-[#0b3c49]">Sent for second-person approval in Decisions → Approvals.</p>}
          <button
            type="button"
            className="tp-b"
            disabled={requestApproval.isPending || summary.trim().length < 5 || !docId}
            onClick={() => requestApproval.mutate()}
          >
            {requestApproval.isPending ? 'Sending…' : 'Send for second-person approval'}
          </button>
        </Panel>
      </div>
    </div>
  );
}
