'use client';

import type { ApplicationReviewView, CohortAdminView, OperatorView, QueueRow, RefundView, SupportThreadView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { formatDate, money } from '@/lib/format';

const PUBLISHED_STATUSES = new Set(['OPEN', 'FULL', 'CONFIRMED', 'DEPARTED']);

function formatMillions(minor: bigint): string {
  const naira = Number(minor) / 100;
  if (naira >= 1_000_000) return `₦${(naira / 1_000_000).toFixed(1)}m`;
  return `₦${Math.round(naira).toLocaleString('en-NG')}`;
}

export function AdminPlatformOverview() {
  const cohortsQuery = useQuery({
    queryKey: ['staff', 'cohorts'],
    queryFn: () => api<CohortAdminView[]>('/staff/cohorts'),
    refetchInterval: 60_000,
  });

  const operatorsQuery = useQuery({
    queryKey: ['staff', 'operators'],
    queryFn: () => api<OperatorView[]>('/staff/operators'),
    refetchInterval: 60_000,
  });

  const queueQuery = useQuery({
    queryKey: ['staff', 'queue', ''],
    queryFn: () => api<QueueRow[]>('/staff/queue'),
    refetchInterval: 60_000,
  });

  const appsQuery = useQuery({
    queryKey: ['staff', 'applications', 'PENDING'],
    queryFn: () => api<ApplicationReviewView[]>('/staff/applications?status=PENDING'),
    refetchInterval: 60_000,
  });

  const refundsRequestedQuery = useQuery({
    queryKey: ['staff', 'refunds', { status: 'REQUESTED' }],
    queryFn: () => api<RefundView[]>('/staff/refunds?status=REQUESTED'),
    refetchInterval: 30_000,
  });

  const refundsFailedQuery = useQuery({
    queryKey: ['staff', 'refunds', { status: 'FAILED' }],
    queryFn: () => api<RefundView[]>('/staff/refunds?status=FAILED'),
    refetchInterval: 30_000,
  });

  const threadsQuery = useQuery({
    queryKey: ['staff', 'support', ''],
    queryFn: () => api<SupportThreadView[]>('/staff/support/threads'),
    refetchInterval: 30_000,
  });

  const cohorts = cohortsQuery.data ?? [];
  const operators = operatorsQuery.data ?? [];
  const queue = queueQuery.data ?? [];
  const pendingApps = appsQuery.data ?? [];
  const openRefunds = [...(refundsRequestedQuery.data ?? []), ...(refundsFailedQuery.data ?? [])];
  const openThreads = (threadsQuery.data ?? []).filter((t) => t.status !== 'RESOLVED');

  const publishedCohorts = cohorts.filter((c) => PUBLISHED_STATUSES.has(c.status));
  const draftCohorts = cohorts.filter((c) => c.status === 'DRAFT');
  const pendingOperators = operators.filter((o) => o.status !== 'ACTIVE');
  const totalPaid = cohorts.reduce((acc, c) => acc + c.seatsPaid, 0);
  const totalTaken = cohorts.reduce((acc, c) => acc + c.seatsTaken, 0);
  const totalCapacity = cohorts.reduce((acc, c) => acc + c.capacity, 0);
  const totalServiceFeeMinor = cohorts.reduce(
    (acc, c) => acc + BigInt(c.seatsPaid) * BigInt(c.price.serviceFee.amountMinor),
    0n,
  );
  const needsFixingCount = queue.filter((r) => r.needsFixing.length > 0).length;

  // Chart data points (up to 6 cohorts)
  const chartCohorts = cohorts.slice(0, 6);
  const maxSeats = Math.max(10, ...chartCohorts.map((c) => Math.max(c.capacity, c.seatsTaken)));
  const chartPoints = chartCohorts.map((c, i) => {
    const x = chartCohorts.length === 1 ? 310 : 55 + (i * 510) / (chartCohorts.length - 1);
    const y = 174 - (c.seatsPaid / maxSeats) * 146;
    return { x, y, c };
  });
  const polyline = chartPoints.map((p) => `${p.x},${p.y}`).join(' ');

  const reviewQueue = [
    { href: '/staff/cohorts', label: 'Cohort proposals (drafts)', count: draftCohorts.length },
    { href: '/staff/operators', label: 'Operator checks', count: pendingOperators.length },
    { href: '/staff/applications', label: 'Pending applications', count: pendingApps.length },
    { href: '/staff/refunds', label: 'Refund requests & failures', count: openRefunds.length },
    { href: '/staff/support', label: 'Active support conversations', count: openThreads.length },
    { href: '/staff/queue', label: 'Document corrections', count: needsFixingCount },
  ];

  return (
    <div>
      {/* Header */}
      <div className="op-row">
        <div>
          <h1>Platform overview</h1>
          <p className="op-mut">Umrah operations across all licensed partners, cohorts, and queues.</p>
        </div>

        <div className="op-line">
          <Link href="/staff/reconciliation" className="op-select font-semibold hover:bg-[#eaf5ef]">
            Reconciliation
          </Link>
          <Link href="/staff/cohorts/new" className="op-primary">
            ＋ New cohort
          </Link>
        </div>
      </div>

      {/* 4 Platform KPI Cards */}
      <div className="op-metrics">
        <Link href="/staff/queue" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Paid bookings</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87" />
                <circle cx="9" cy="7" r="4" />
                <path d="M16 3.2a4 4 0 0 1 0 7.6" />
              </svg>
            </span>
          </div>
          <div className="op-num">{totalPaid}</div>
          <p className="op-mut">
            {totalTaken} seats taken of {totalCapacity} capacity
          </p>
        </Link>

        <Link href="/staff/reconciliation" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Service fee total</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M5 3h14v18l-3-2-4 2-4-2-3 2Z" />
                <path d="M9 8h6m-6 4h6m-6 4h3" />
              </svg>
            </span>
          </div>
          <div className="op-num">{formatMillions(totalServiceFeeMinor)}</div>
          <p className="op-mut">Hajjly fee across paid seats</p>
        </Link>

        <Link href="/staff/cohorts" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Published cohorts</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M16 3v4M8 3v4M3 10h18" />
              </svg>
            </span>
          </div>
          <div className="op-num">{publishedCohorts.length}</div>
          <p className="op-mut">{cohorts.length} departures in total</p>
        </Link>

        <Link href="/staff/refunds" className="op-card block transition hover:border-[#07644e]/40">
          <div className="op-row">
            <span>Open refunds</span>
            <span className="op-circle" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Z" />
                <path d="M15 6v2m0 3v2m0 3v2" />
              </svg>
            </span>
          </div>
          <div className="op-num">{openRefunds.length}</div>
          <p className="op-mut">{(refundsFailedQuery.data ?? []).length} failed requiring action</p>
        </Link>
      </div>

      {/* Split Row: Chart + Review Queue */}
      <div className="op-split">
        <section className="op-card">
          <div className="op-row">
            <h2>Paid seats across cohorts</h2>
            <Link href="/staff/cohorts" className="op-bare">
              All cohorts →
            </Link>
          </div>
          <div className="op-num">{totalPaid} paid</div>
          <p className="op-mut">Live paid seat counts across platform departures</p>

          {chartPoints.length > 0 ? (
            <div className="mt-2 overflow-x-auto">
              <svg className="op-spark" viewBox="0 0 600 215" role="img" aria-label="Paid seats across cohorts">
                <defs>
                  <linearGradient id="adminfill" x2="0" y2="1">
                    <stop stopColor="#35ac85" stopOpacity="0.28" />
                    <stop offset="1" stopColor="#35ac85" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {[0, 1, 2, 3, 4].map((i) => (
                  <g key={i}>
                    <path d={`M55 ${174 - i * 36.5}h510`} stroke="#e3ebe8" strokeDasharray="4 4" strokeWidth="1" />
                    <text x="0" y={179 - i * 36.5} fill="#60736f" fontSize="12">
                      {Math.round((maxSeats * i) / 4)}
                    </text>
                  </g>
                ))}
                {chartPoints.length > 1 && (
                  <>
                    <polygon points={`55,174 ${polyline} 565,174`} fill="url(#adminfill)" />
                    <polyline points={polyline} stroke="#08795b" strokeWidth="3" fill="none" />
                  </>
                )}
                {chartPoints.map(({ x, y, c }) => (
                  <g key={c.id}>
                    <circle cx={x} cy={y} r="5" fill="#08795b" stroke="#fff" strokeWidth="2">
                      <title>
                        {c.title}: {c.seatsPaid} paid / {c.capacity} capacity
                      </title>
                    </circle>
                    <text x={x} y="201" textAnchor="middle" fontSize="11" fill="#56706a">
                      {c.title.length > 14 ? `${c.title.slice(0, 13)}…` : c.title}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          ) : (
            <p className="op-mut mt-6">Create or publish a cohort to see paid seat trends here.</p>
          )}
        </section>

        <section className="op-card">
          <h2>Review queue</h2>
          <div className="mt-2">
            {reviewQueue.map((item) => (
              <Link key={item.label} href={item.href} className="op-task">
                <span className="font-medium text-[#153a30]">{item.label}</span>
                <span className={`op-badge ${item.count > 0 ? 'op-badge-gold' : ''}`}>{item.count}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* Cohort Performance Table */}
      <section className="op-card">
        <div className="op-row">
          <h2>Cohort performance</h2>
          <Link href="/staff/cohorts" className="op-bare">
            Manage all cohorts →
          </Link>
        </div>

        <div className="op-scroll" tabIndex={0}>
          <table className="op-table">
            <thead>
              <tr>
                <th>Departure</th>
                <th>Operator</th>
                <th>Seats taken</th>
                <th>Paid</th>
                <th>Total price</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {cohorts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-[#60736f]">
                    No cohorts yet. Create your first cohort to begin.
                  </td>
                </tr>
              ) : (
                cohorts.map((c) => {
                  const pct = Math.min(100, Math.round((c.seatsTaken / Math.max(1, c.capacity)) * 100));
                  const published = PUBLISHED_STATUSES.has(c.status);
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong className="block text-[#153a30]">{c.title}</strong>
                        <span className="text-xs text-[#60736f]">{formatDate(c.departureDate)}</span>
                      </td>
                      <td>{c.operatorName}</td>
                      <td>
                        {c.seatsTaken} / {c.capacity}
                        <div className="op-track">
                          <span style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td>{c.seatsPaid}</td>
                      <td>{money(c.price.total)}</td>
                      <td>
                        <span className={`op-badge ${published ? '' : 'op-badge-gold'}`}>{c.status}</span>
                      </td>
                      <td>
                        <Link href={`/staff/cohorts/${c.id}`} className="op-bare">
                          Manage
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
