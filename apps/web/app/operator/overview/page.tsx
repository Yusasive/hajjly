'use client';

import type { CohortAdminView, PackageView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { formatDate, money } from '@/lib/format';

const ACTIVE_STATUSES = new Set(['OPEN', 'FULL', 'CONFIRMED', 'DEPARTED']);

function KpiIcon({ kind }: { kind: 'users' | 'ticket' | 'receipt' | 'check' }) {
  return (
    <span className="op-circle" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        {kind === 'users' && (
          <>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87" />
            <circle cx="9" cy="7" r="4" />
            <path d="M16 3.2a4 4 0 0 1 0 7.6" />
          </>
        )}
        {kind === 'ticket' && (
          <>
            <path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Z" />
            <path d="M15 6v2m0 3v2m0 3v2" />
          </>
        )}
        {kind === 'receipt' && (
          <>
            <path d="M5 3h14v18l-3-2-4 2-4-2-3 2Z" />
            <path d="M9 8h6m-6 4h6m-6 4h3" />
          </>
        )}
        {kind === 'check' && <path d="m5 12 4 4L19 6" />}
      </svg>
    </span>
  );
}

function formatMillions(minor: bigint): string {
  const naira = Number(minor) / 100;
  if (naira >= 1_000_000) return `₦${(naira / 1_000_000).toFixed(1)}m`;
  return `₦${Math.round(naira).toLocaleString('en-NG')}`;
}

export default function OperatorOverview() {
  const [selectedCohort, setSelectedCohort] = useState('all');

  const cohortsQuery = useQuery({
    queryKey: ['operator', 'cohorts'],
    queryFn: () => api<CohortAdminView[]>('/operator/cohorts'),
  });

  const packagesQuery = useQuery({
    queryKey: ['operator', 'packages'],
    queryFn: () => api<PackageView[]>('/operator/packages'),
  });

  const allCohorts = cohortsQuery.data ?? [];
  const packages = packagesQuery.data ?? [];

  const filtered = useMemo(
    () => (selectedCohort === 'all' ? allCohorts : allCohorts.filter((c) => c.id === selectedCohort)),
    [allCohorts, selectedCohort],
  );

  const activeCohorts = filtered.filter((c) => ACTIVE_STATUSES.has(c.status));
  const draftCohorts = filtered.filter((c) => c.status === 'DRAFT');
  const totalPaidSeats = filtered.reduce((acc, c) => acc + c.seatsPaid, 0);
  const totalTakenSeats = filtered.reduce((acc, c) => acc + c.seatsTaken, 0);
  const totalCapacity = filtered.reduce((acc, c) => acc + c.capacity, 0);
  const totalPackageRevenueMinor = filtered.reduce(
    (acc, c) => acc + BigInt(c.seatsPaid) * BigInt(c.price.packagePrice.amountMinor),
    0n,
  );
  const belowMinimum = activeCohorts.filter((c) => c.seatsPaid < c.minimumSize);
  const withBlockers = draftCohorts.filter((c) => c.publishBlockers.length > 0);

  // Chart data points (up to 6 cohorts)
  const chartCohorts = filtered.slice(0, 6);
  const maxSeats = Math.max(10, ...chartCohorts.map((c) => Math.max(c.capacity, c.seatsTaken)));
  const chartPoints = chartCohorts.map((c, i) => {
    const x = chartCohorts.length === 1 ? 310 : 55 + (i * 510) / (chartCohorts.length - 1);
    const y = 174 - (c.seatsPaid / maxSeats) * 146;
    return { x, y, c };
  });
  const polyline = chartPoints.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div>
      {/* Header + Cohort Filter + Primary Action */}
      <div className="op-row">
        <div>
          <h1>Overview</h1>
          <p className="op-mut">Monitor your cohorts, paid seats, packages, and departure readiness.</p>
        </div>

        <div className="op-line">
          <select
            aria-label="Filter by cohort"
            value={selectedCohort}
            onChange={(e) => setSelectedCohort(e.target.value)}
            className="op-select"
          >
            <option value="all">All cohorts</option>
            {allCohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <Link href="/operator/cohorts/new" className="op-primary">
            ＋ New departure
          </Link>
        </div>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="op-metrics">
        <section className="op-card">
          <div className="op-row">
            <span>Active cohorts</span>
            <KpiIcon kind="users" />
          </div>
          <div className="op-num">{activeCohorts.length}</div>
          <p className="op-mut">{draftCohorts.length} awaiting publication</p>
        </section>

        <section className="op-card">
          <div className="op-row">
            <span>Paid seats</span>
            <KpiIcon kind="ticket" />
          </div>
          <div className="op-num">{totalPaidSeats}</div>
          <p className="op-mut">
            {totalTakenSeats} reserved of {totalCapacity} capacity
          </p>
        </section>

        <section className="op-card">
          <div className="op-row">
            <span>Operator package total</span>
            <KpiIcon kind="receipt" />
          </div>
          <div className="op-num">{formatMillions(totalPackageRevenueMinor)}</div>
          <p className="op-mut">Settled to your subaccount on paid seats</p>
        </section>

        <section className="op-card">
          <div className="op-row">
            <span>Minimum readiness</span>
            <KpiIcon kind="check" />
          </div>
          <div className="op-num">
            {activeCohorts.length - belowMinimum.length} / {activeCohorts.length}
          </div>
          <p className="op-mut">{belowMinimum.length} building toward minimum</p>
        </section>
      </div>

      {/* Split Row: Seat Fill Chart + Needs Attention */}
      <div className="op-split">
        <section className="op-card">
          <div className="op-row">
            <h2>Paid seats by departure</h2>
            <span className="op-badge">{filtered.length} cohorts</span>
          </div>
          <div className="op-num">{totalPaidSeats} paid</div>
          <p className="op-mut">Live paid bookings across your selected departures</p>

          {chartPoints.length > 0 ? (
            <div className="mt-2 overflow-x-auto">
              <svg className="op-spark" viewBox="0 0 600 215" role="img" aria-label="Paid seats across departures">
                <defs>
                  <linearGradient id="opfill" x2="0" y2="1">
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
                    <polygon points={`55,174 ${polyline} 565,174`} fill="url(#opfill)" />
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
            <p className="op-mut mt-6">Propose a departure to see seat fill progress here.</p>
          )}
        </section>

        <section className="op-card">
          <h2>Needs attention</h2>
          <div className="mt-2">
            <Link href={draftCohorts[0] ? `/operator/cohorts/${draftCohorts[0].id}` : '/operator/cohorts/new'} className="op-task">
              <div>
                <strong className="block text-[#153a30]">Draft departures</strong>
                <p className="op-mut">Awaiting Hajjly review and publication</p>
              </div>
              <span className={`op-badge ${draftCohorts.length > 0 ? 'op-badge-gold' : ''}`}>{draftCohorts.length}</span>
            </Link>

            <Link href={belowMinimum[0] ? `/operator/cohorts/${belowMinimum[0].id}` : '/operator/overview'} className="op-task">
              <div>
                <strong className="block text-[#153a30]">Below minimum group size</strong>
                <p className="op-mut">Monitor before payment deadline</p>
              </div>
              <span className={`op-badge ${belowMinimum.length > 0 ? 'op-badge-gold' : ''}`}>{belowMinimum.length}</span>
            </Link>

            <Link href={withBlockers[0] ? `/operator/cohorts/${withBlockers[0].id}` : '/operator/packages'} className="op-task">
              <div>
                <strong className="block text-[#153a30]">Publish blockers</strong>
                <p className="op-mut">Missing package or deadline details</p>
              </div>
              <span className={`op-badge ${withBlockers.length > 0 ? 'op-badge-gold' : ''}`}>{withBlockers.length}</span>
            </Link>

            <Link href="/operator/packages" className="op-task">
              <div>
                <strong className="block text-[#153a30]">Manage packages</strong>
                <p className="op-mut">Inclusions, pricing, refund schedule &amp; checklist</p>
              </div>
              <span className="op-badge">{packages.length}</span>
            </Link>
          </div>
        </section>
      </div>

      {/* Cohort Overview Table */}
      <section className="op-card">
        <div className="op-row">
          <h2>Cohort overview</h2>
          <Link href="/operator/cohorts/new" className="op-bare">
            Propose a departure →
          </Link>
        </div>

        <div className="op-scroll" tabIndex={0}>
          <table className="op-table">
            <thead>
              <tr>
                <th>Cohort</th>
                <th>Departure</th>
                <th>Seats taken</th>
                <th>Paid</th>
                <th>Minimum</th>
                <th>Package price</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center text-[#60736f]">
                    No departures yet. Propose your first departure to get started.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const pct = Math.min(100, Math.round((c.seatsTaken / Math.max(1, c.capacity)) * 100));
                  const isPublished = ACTIVE_STATUSES.has(c.status);
                  return (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/operator/cohorts/${c.id}`} className="font-semibold text-[#07644e] hover:underline">
                          {c.title}
                        </Link>
                        <div className="text-xs text-[#60736f]">{c.packageName}</div>
                      </td>
                      <td>
                        {formatDate(c.departureDate)}
                        <div className="text-xs text-[#60736f]">Pay by {formatDate(c.paymentDeadline)}</div>
                      </td>
                      <td>
                        {c.seatsTaken} / {c.capacity}
                        <div className="op-track">
                          <span style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td>{c.seatsPaid}</td>
                      <td>{c.minimumSize}</td>
                      <td>{money(c.price.packagePrice)}</td>
                      <td>
                        <span className={`op-badge ${isPublished ? '' : 'op-badge-gold'}`}>{c.status}</span>
                      </td>
                      <td>
                        <Link href={`/operator/cohorts/${c.id}`} className="op-bare">
                          Manage &amp; manifest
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
