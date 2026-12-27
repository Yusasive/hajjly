'use client';

import type { WorryCategory, WorryReportView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { errorText, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const CATS: { key: WorryCategory; label: string }[] = [
  { key: 'FAKE_PAPER', label: 'Paper doesn’t look real' },
  { key: 'ASKING_MONEY', label: 'Someone’s asking for money' },
  { key: 'UNSAFE', label: 'Someone isn’t safe' },
  { key: 'ACCOUNT', label: 'Someone’s account' },
  { key: 'OTHER', label: 'Something else' },
];

export default function StaffReportWorryPage() {
  const qc = useQueryClient();
  const [category, setCategory] = useState<WorryCategory>('FAKE_PAPER');
  const [about, setAbout] = useState('');
  const [details, setDetails] = useState('');
  const [aboutAdmin, setAboutAdmin] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string>();

  const past = useQuery({
    queryKey: ['staff', 'worry-reports'],
    queryFn: () => api<WorryReportView[]>('/staff/worry-reports'),
  });

  const submit = useMutation({
    mutationFn: () => api('/staff/worry-reports', { method: 'POST', body: { category, about, details, aboutAdmin } }),
    onSuccess: () => {
      setErr(undefined);
      setSent(true);
      setAbout('');
      setDetails('');
      setAboutAdmin(false);
      void qc.invalidateQueries({ queryKey: ['staff', 'worry-reports'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  return (
    <div className="tp-page">
      <PageHead title="Report a worry">
        For fraud, or someone’s safety. Only admins can read this. The person you’re writing about isn’t told.
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Send a private report">
          <div className="flex flex-col gap-2">
            <label>What’s it about?</label>
            <div className="tp-pills" role="group" aria-label="Report category">
              {CATS.map((c) => (
                <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="wr-about">Who’s it about?</label>
            <input id="wr-about" value={about} onChange={(e) => { setAbout(e.target.value); setSent(false); }} placeholder="Name, booking reference, or operator" />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="wr-details">What did you see or hear?</label>
            <textarea id="wr-details" rows={4} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Share dates, exact wording, and why it concerned you…" />
          </div>

          <label className="tp-check">
            <input type="checkbox" checked={aboutAdmin} onChange={(e) => setAboutAdmin(e.target.checked)} />
            <span>It’s about an admin. Send it to a different one.</span>
          </label>

          {err && <p className="tp-error">{err}</p>}
          {sent && <p className="font-medium text-[#0b3c49]">Sent privately to an admin.</p>}

          <button
            type="button"
            className="tp-b tp-dark w-full"
            disabled={about.trim().length < 2 || details.trim().length < 10 || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? 'Sending…' : 'Send privately'}
          </button>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Is someone in danger?">
            <p className="tp-soft">Don’t wait for a private report if a traveller on a trip is unsafe or unwell right now.</p>
            <Link href="/staff/urgent" className="tp-link">
              Open an urgent case
            </Link>
          </Panel>

          <Panel title="What happens next">
            <ul className="tp-dots">
              <li>Only senior admins can read this report.</li>
              <li>The person you wrote about is never notified.</li>
              <li>Don’t confront the person or mention the report in traveller notes.</li>
            </ul>
          </Panel>

          <Panel title="What you’ve reported">
            {!past.data || past.data.length === 0 ? (
              <p className="tp-soft">You haven’t filed any reports.</p>
            ) : (
              <div className="tp-list">
                {past.data.map((r) => (
                  <div key={r.id} className="tp-item">
                    <div>
                      <strong>{CATS.find((c) => c.key === r.category)?.label ?? r.category}</strong>
                      <p className="tp-soft">{formatDate(r.createdAt)}</p>
                    </div>
                    <Tag tone={r.status === 'CLOSED' ? 'good' : 'warn'}>{r.status === 'CLOSED' ? 'Closed' : 'Open'}</Tag>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
