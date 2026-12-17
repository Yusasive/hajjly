'use client';

import type { ApplicationReviewView, QueueRow, Stage, SupportThreadView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useMe } from '@/lib/session';
import { AdminPlatformOverview } from './admin-overview';

const OVERVIEW_STAGES: Array<{ key: Stage; label: string }> = [
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'UNDER_REVIEW', label: 'Under review' },
  { key: 'SENT_TO_OPERATOR', label: 'Sent to operator' },
  { key: 'VISA_PROCESSING', label: 'Visa processing' },
  { key: 'VISA_APPROVED', label: 'Visa approved' },
  { key: 'READY_TO_TRAVEL', label: 'Ready to travel' },
];

function priorityOf(r: QueueRow): { rank: number; label: string; warn: boolean } {
  if (r.operatorDecision === 'REJECTED' || r.stage === 'VISA_REFUSED') return { rank: 0, label: 'Escalated', warn: true };
  if (r.awaitingReview > 0) return { rank: 1, label: `${r.awaitingReview} to review`, warn: true };
  if (r.needsFixing.length > 0) return { rank: 2, label: 'Needs fixing', warn: true };
  if (r.missing.length > 0) return { rank: 3, label: `${r.missing.length} missing`, warn: true };
  return { rank: 4, label: 'On track', warn: false };
}

function initialsFor(name: string): string {
  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'TR'
  );
}

export default function StaffOverviewPage() {
  const me = useMe();
  if (me.data?.role === 'ADMIN') return <AdminPlatformOverview />;
  return <AgentOverview />;
}

function AgentOverview() {
  const me = useMe();
  const [scope, setScope] = useState('all');
  const [mineOnly, setMineOnly] = useState(false);

  const queueQuery = useQuery({
    queryKey: ['staff', 'queue', mineOnly ? 'mine=true' : ''],
    queryFn: () => api<QueueRow[]>(`/staff/queue${mineOnly ? '?mine=true' : ''}`),
    refetchInterval: 60_000,
  });

  const appsQuery = useQuery({
    queryKey: ['staff', 'applications', 'PENDING'],
    queryFn: () => api<ApplicationReviewView[]>('/staff/applications?status=PENDING'),
    refetchInterval: 60_000,
  });

  const threadsQuery = useQuery({
    queryKey: ['staff', 'support', mineOnly ? 'mine' : ''],
    queryFn: () => api<SupportThreadView[]>(`/staff/support/threads${mineOnly ? '?mine=true' : ''}`),
    refetchInterval: 30_000,
  });

  const allQueue = queueQuery.data ?? [];
  const cohortOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of allQueue) map.set(r.cohort.id, r.cohort.title);
    return [...map.entries()];
  }, [allQueue]);

  const queue = useMemo(
    () => (scope === 'all' ? allQueue : allQueue.filter((r) => r.cohort.id === scope)),
    [allQueue, scope],
  );

  const pendingApps = appsQuery.data ?? [];
  const openThreads = (threadsQuery.data ?? []).filter((t) => t.status !== 'RESOLVED');
  const docsReadyCount = queue.filter((r) => r.awaitingReview > 0).length;
  const flaggedCount = queue.filter(
    (r) => r.needsFixing.length > 0 || r.operatorDecision === 'REJECTED' || r.stage === 'VISA_REFUSED',
  ).length;

  const priorityList = useMemo(
    () =>
      [...queue]
        .filter((r) => priorityOf(r).rank < 4)
        .sort((a, b) => priorityOf(a).rank - priorityOf(b).rank)
        .slice(0, 6),
    [queue],
  );

  const stageCounts = useMemo(
    () => OVERVIEW_STAGES.map((s) => ({ ...s, count: queue.filter((r) => r.stage === s.key).length })),
    [queue],
  );

  const firstName = me.data?.firstName || 'Staff';

  return (
    <div>
      {/* Greeting + Scope Filters */}
      <div className="op-row">
        <div>
          <h1>Assalamu alaikum, {firstName}</h1>
          <p className="op-mut">Review urgent cases, document checklists, and traveller enquiries.</p>
        </div>

        <div className="op-line">
          <select
            aria-label="Assignee filter"
            value={mineOnly ? 'mine' : 'all'}
            onChange={(e) => setMineOnly(e.target.value === 'mine')}
            className="op-select"
          >
            <option value="all">All agents</option>
            <option value="mine">Assigned to me</option>
          </select>

          <select aria-label="Cohort filter" value={scope} onChange={(e) => setScope(e.target.value)} className="op-select">
            <option value="all">All cohorts</option>
            {cohortOptions.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 Clickable KPI Cards */}
      <div className="op-metrics">
        <Link href="/staff/applications" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Applications</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M6 3h8l4 4v14H6Z" />
                <path d="M14 3v5h5M9 13h6m-6 4h6" />
              </svg>
            </span>
          </div>
          <div className="op-num">{pendingApps.length}</div>
          <p className="op-mut">Awaiting decision</p>
        </Link>

        <Link href="/staff/queue" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Documents</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="m12 22-1.3-.8C6.5 18.6 4 15.3 4 11V5l8-3 8 3v6c0 4.3-2.5 7.6-6.7 10.2Z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </span>
          </div>
          <div className="op-num">{docsReadyCount}</div>
          <p className="op-mut">Ready for review</p>
        </Link>

        <Link href="/staff/support" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Support inbox</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M3 14v-2a9 9 0 0 1 18 0v2m0 3v1a4 4 0 0 1-4 4h-3" />
                <rect x="3" y="12" width="4" height="7" rx="2" />
                <rect x="17" y="12" width="4" height="7" rx="2" />
              </svg>
            </span>
          </div>
          <div className="op-num">{openThreads.length}</div>
          <p className="op-mut">Open conversations</p>
        </Link>

        <Link href="/staff/queue" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Needs attention</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v4m0 4h.01" />
              </svg>
            </span>
          </div>
          <div className="op-num">{flaggedCount}</div>
          <p className="op-mut">Needs fixing or escalated</p>
        </Link>
      </div>

      {/* Split Row: Priority Queue + Application Stages Breakdown */}
      <div className="op-split">
        <section className="op-card">
          <div className="op-row">
            <h2>Priority queue</h2>
            <Link href="/staff/queue" className="op-bare">
              All cases →
            </Link>
          </div>

          <div className="mt-2">
            {priorityList.length === 0 ? (
              <p className="op-mut py-4">No outstanding cases in this view.</p>
            ) : (
              priorityList.map((r) => {
                const pr = priorityOf(r);
                return (
                  <div key={r.bookingId} className="op-task">
                    <div className="op-line">
                      <span className="op-circle op-person">{initialsFor(r.traveller.name)}</span>
                      <div>
                        <strong className="block text-[#153a30]">{r.traveller.name}</strong>
                        <p className="op-mut">
                          {r.reference} · {r.cohort.title}
                        </p>
                      </div>
                    </div>
                    <div className="op-line">
                      <span className={`op-badge ${pr.warn ? 'op-badge-gold' : ''}`}>{pr.label}</span>
                      <Link href={`/staff/bookings/${r.bookingId}`} className="op-bare">
                        Review
                      </Link>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="op-card">
          <h2>Application stages</h2>
          <div className="op-num">{queue.length}</div>
          <p className="op-mut">Paid travellers in this view</p>

          <div className="mt-5 grid gap-4">
            {stageCounts.map((s) => {
              const pct = Math.round((s.count / Math.max(1, queue.length)) * 100);
              return (
                <div key={s.key}>
                  <div className="op-row text-sm">
                    <span>{s.label}</span>
                    <strong>{s.count}</strong>
                  </div>
                  <div className="op-track" style={{ width: '100%', height: '8px' }}>
                    <span style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Recent Support Messages */}
      <section className="op-card">
        <div className="op-row">
          <h2>Recent messages</h2>
          <Link href="/staff/support" className="op-bare">
            View inbox →
          </Link>
        </div>

        <div className="mt-2">
          {openThreads.length === 0 ? (
            <p className="op-mut py-4">No active support conversations.</p>
          ) : (
            openThreads.slice(0, 4).map((t) => (
              <div key={t.id} className="op-task">
                <div>
                  <div className="op-line">
                    <strong className="text-[#153a30]">{t.traveller.name}</strong>
                    {t.awaitingStaff && <span className="op-badge op-badge-gold">Needs reply</span>}
                  </div>
                  <p className="op-mut">
                    {t.subject} · {formatDateTime(t.lastMessageAt)}
                  </p>
                </div>
                <Link href={`/staff/support/${t.id}`} className="op-bare">
                  Reply
                </Link>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
