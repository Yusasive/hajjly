'use client';

import type { ApplicationReviewView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

type Filter = 'PENDING' | 'APPROVED' | 'WAITLISTED' | 'ALL';

export default function StaffApplicationsPage() {
  const [filter, setFilter] = useState<Filter>('PENDING');

  const query = useQuery({
    queryKey: ['staff', 'applications', 'ALL'],
    queryFn: () => api<ApplicationReviewView[]>('/staff/applications'),
  });

  const rows = query.data ?? [];
  const counts = useMemo(
    () => ({
      PENDING: rows.filter((r) => r.status === 'PENDING').length,
      APPROVED: rows.filter((r) => r.status === 'APPROVED').length,
      WAITLISTED: rows.filter((r) => r.status === 'WAITLISTED' || r.status === 'DECLINED').length,
      ALL: rows.length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    if (filter === 'ALL') return rows;
    if (filter === 'WAITLISTED') return rows.filter((r) => r.status === 'WAITLISTED' || r.status === 'DECLINED');
    return rows.filter((r) => r.status === filter);
  }, [rows, filter]);

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <div className="tp-row justify-between items-start">
        <PageHead title="Applications">
          Answer each one within 5 working days. The operator’s check happens inside that time, so leave them a day or two.
        </PageHead>
        <Link href="/staff/apply" className="tp-b tp-dark">
          Help someone apply
        </Link>
      </div>

      <Panel>
        <div className="tp-pills" role="group" aria-label="Filter applications">
          <button type="button" aria-pressed={filter === 'PENDING'} onClick={() => setFilter('PENDING')}>
            To read {counts.PENDING}
          </button>
          <button type="button" aria-pressed={filter === 'APPROVED'} onClick={() => setFilter('APPROVED')}>
            With operator {counts.APPROVED}
          </button>
          <button type="button" aria-pressed={filter === 'WAITLISTED'} onClick={() => setFilter('WAITLISTED')}>
            Answered {counts.WAITLISTED}
          </button>
          <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>
            All {counts.ALL}
          </button>
        </div>

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Applicant</th>
                <th>Trip</th>
                <th>What they do</th>
                <th>Applied on</th>
                <th>Stage</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={5} className="tp-soft">
                    No applications in this view right now.
                  </td>
                </tr>
              ) : (
                visible.map((a) => {
                  const answers = (a.answers ?? {}) as Record<string, unknown>;
                  const name = [a.traveller.firstName, a.traveller.lastName].filter(Boolean).join(' ') || a.traveller.email || 'Applicant';
                  const work = a.traveller.profession || (typeof answers.work === 'string' ? answers.work : '—');
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link href={`/staff/applications/${a.id}`} className="tp-link">
                          {name}
                        </Link>
                      </td>
                      <td>{a.cohort.title}</td>
                      <td>{work}</td>
                      <td>{formatDate(a.createdAt)}</td>
                      <td>
                        <Tag tone={a.status === 'PENDING' ? 'warn' : a.status === 'APPROVED' ? 'good' : undefined}>
                          {a.status === 'PENDING' ? 'To read' : a.status === 'APPROVED' ? 'Approved' : a.status.toLowerCase()}
                        </Tag>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="tp-trips">
        <Panel title="How to decide">
          <ul className="tp-dots">
            <li>Check that they fit the cohort’s community or open rules.</li>
            <li>Never judge by age, gender or background.</li>
            <li>If something is unclear, ask a question before declining.</li>
            <li>Never review an application you helped fill in yourself.</li>
          </ul>
        </Panel>
        <Panel title="Full cohorts">
          <p className="tp-soft">
            When a departure has no seats left, approve eligible applicants onto the waiting list so they are offered a seat first if one opens.
          </p>
        </Panel>
        <Panel title="Someone needs a hand?">
          <p className="tp-soft">For parents, elders or anyone who prefers talking it through over the phone.</p>
          <Link href="/staff/apply" className="tp-link">
            Help someone apply
          </Link>
        </Panel>
      </div>
    </div>
  );
}
