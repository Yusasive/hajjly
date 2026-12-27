'use client';

import type { AgentPaperItem, ViewLink } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const CHECKS = [
  'Document is clear, complete and easy to read',
  'Full name matches the booking and passport',
  'All edges visible, no glare or cropped text',
  'Valid dates and requirements met for Umrah visa',
];

export default function StaffPapersPage() {
  const qc = useQueryClient();
  const [index, setIndex] = useState(0);
  const [ticks, setTicks] = useState<boolean[]>([false, false, false, false]);
  const [reason, setReason] = useState('');
  const [sendingBack, setSendingBack] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string>();

  const query = useQuery({
    queryKey: ['staff', 'agent', 'papers'],
    queryFn: () => api<AgentPaperItem[]>('/staff/agent/papers'),
  });

  const items = query.data ?? [];
  const current = items[Math.min(index, Math.max(0, items.length - 1))];

  useEffect(() => {
    setTicks([false, false, false, false]);
    setReason('');
    setSendingBack(false);
    setZoomed(false);
    setPreviewUrl(null);
    if (!current) return;
    let active = true;
    void api<ViewLink>(`/documents/${current.documentId}/view-url`)
      .then((res) => {
        if (active) setPreviewUrl(res.url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [current?.documentId]);

  const review = useMutation({
    mutationFn: (decision: 'APPROVE' | 'NEEDS_FIXING') =>
      api(`/staff/documents/${current!.documentId}/review`, {
        method: 'POST',
        body: { decision, ...(decision === 'NEEDS_FIXING' ? { reason } : {}) },
      }),
    onSuccess: () => {
      setErr(undefined);
      setSendingBack(false);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['staff', 'agent', 'papers'] });
      void qc.invalidateQueries({ queryKey: ['staff', 'agent', 'home'] });
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Papers">
        Check each one against the list. If something’s off, say exactly how to fix it.
      </PageHead>

      {!current ? (
        <Panel>
          <p className="tp-soft">No papers waiting to be checked right now. Great work!</p>
          <Link href="/staff/travellers" className="tp-link">
            See all travellers
          </Link>
        </Panel>
      ) : (
        <div className="tp-two" style={{ '--l': '1.2fr', '--r': '1fr' } as React.CSSProperties}>
          <Panel>
            <div className="tp-row justify-between">
              <div>
                <h2>{current.label}</h2>
                <p className="tp-soft">
                  <Link href={`/staff/bookings/${current.bookingId}`} className="tp-link">
                    {current.travellerName}
                  </Link>{' '}
                  · {current.cohortTitle} · Sent {formatDate(current.uploadedAt)}
                </p>
              </div>
              <Tag>
                {Math.min(index + 1, items.length)} of {items.length}
              </Tag>
            </div>

            <div className="overflow-hidden rounded-2xl bg-[#eff4f5] p-4 text-center">
              {previewUrl ? (
                <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="block">
                  <img
                    src={previewUrl}
                    alt={`${current.label} uploaded by ${current.travellerName}`}
                    className={`mx-auto rounded-xl object-contain transition ${zoomed ? 'max-h-[720px] scale-110' : 'max-h-[380px]'}`}
                  />
                </a>
              ) : (
                <p className="tp-soft py-12">Document preview loading or PDF file — open in a new tab once ready.</p>
              )}
            </div>

            <div className="tp-row justify-between">
              <div className="tp-row">
                <button type="button" className="tp-b tp-pale" onClick={() => setZoomed((z) => !z)}>
                  {zoomed ? 'Zoom out' : 'Zoom in'}
                </button>
                {items.length > 1 && (
                  <button type="button" className="tp-link" onClick={() => setIndex((i) => (i + 1) % items.length)}>
                    Skip to next
                  </button>
                )}
              </div>
              <Link href="/staff/report" className="tp-link">
                Report it privately
              </Link>
            </div>
            <p className="tp-soft">Every document view is recorded in your Activity log.</p>
          </Panel>

          <Panel title="Tick what’s right">
            {current.attempt > 1 && (
              <div className="tp-item tp-hot">
                <div>
                  <strong>Look closely: attempt #{current.attempt}</strong>
                  {current.previousReason && <p className="tp-soft">Previous note: {current.previousReason}</p>}
                </div>
              </div>
            )}

            <div className="tp-ticks">
              {CHECKS.map((label, i) => (
                <label key={label}>
                  <input
                    type="checkbox"
                    checked={ticks[i]}
                    onChange={() => setTicks((prev) => prev.map((v, idx) => (idx === i ? !v : v)))}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {sendingBack && (
              <div className="flex flex-col gap-2">
                <label htmlFor="fix-reason">Tell {current.travellerName.split(' ')[0]} exactly how to fix it</label>
                <textarea
                  id="fix-reason"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Please take the photo against a plain white wall with no shadows."
                />
              </div>
            )}

            {err && <p className="tp-error">{err}</p>}

            <div className="tp-row">
              {!sendingBack ? (
                <>
                  <button
                    type="button"
                    className="tp-b"
                    disabled={!ticks.every(Boolean) || review.isPending}
                    onClick={() => review.mutate('APPROVE')}
                  >
                    {review.isPending ? 'Saving…' : 'Approve'}
                  </button>
                  <button type="button" className="tp-b tp-pale" onClick={() => setSendingBack(true)}>
                    Send it back
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="tp-b tp-dark"
                    disabled={reason.trim().length < 5 || review.isPending}
                    onClick={() => review.mutate('NEEDS_FIXING')}
                  >
                    {review.isPending ? 'Sending…' : 'Send back for fixing'}
                  </button>
                  <button type="button" className="tp-link" onClick={() => setSendingBack(false)}>
                    Cancel
                  </button>
                </>
              )}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
