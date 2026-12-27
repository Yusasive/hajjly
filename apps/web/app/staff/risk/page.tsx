'use client';

import type { AdminRiskView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { AdminMoneyTabs } from '@/components/admin/ui';
import { Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export default function AdminRiskPage() {
  const query = useQuery({
    queryKey: ['staff', 'admin', 'risk'],
    queryFn: () => api<AdminRiskView>('/staff/admin/risk'),
  });

  if (query.isLoading) return <Loading />;
  const data = query.data;
  if (!data) return <p className="tp-soft">Could not load payment risk view.</p>;

  const maxWeek = Math.max(1, ...data.weeklyDue.map((w) => Number(w.amountMinor)));

  return (
    <div className="tp-page">
      <PageHead title="Payments at risk">
        Spot overdue or upcoming instalments early so agents can offer kind reminders or extra time.
      </PageHead>

      <AdminMoneyTabs />

      <div className="tp-two" style={{ '--l': '1.3fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Who may need a hand">
          {data.atRisk.length === 0 ? (
            <p className="tp-soft">No instalments overdue or at risk in the next 4 weeks.</p>
          ) : (
            <div className="tp-list">
              {data.atRisk.map((r) => (
                <div key={`${r.bookingId}-${r.dueDate}`} className={r.severity === 'ACT_NOW' ? 'tp-item tp-hot' : 'tp-item'}>
                  <div>
                    <strong>
                      {r.travellerName} · {formatMoney({ amountMinor: r.amountMinor, currency: r.currency })}
                    </strong>
                    <p className="tp-soft">
                      {r.cohortTitle} · Due {formatDate(r.dueDate)} · {r.reason}
                    </p>
                  </div>
                  <div className="tp-row">
                    <Tag tone={r.severity === 'ACT_NOW' ? 'warn' : undefined}>{r.severity === 'ACT_NOW' ? 'Act now' : 'Watch'}</Tag>
                    <Link href={`/staff/bookings/${r.bookingId}`} className="tp-link">
                      Open
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Payments due by week">
            <div className="flex items-end gap-4 pt-4" style={{ height: 210 }}>
              {data.weeklyDue.map((w) => {
                const pct = Math.max(8, Math.round((Number(w.amountMinor) / maxWeek) * 100));
                return (
                  <div key={w.week} className="flex flex-1 flex-col items-center gap-2">
                    <span className="text-[12px] font-medium text-[#355963]">
                      {formatMoney({ amountMinor: w.amountMinor, currency: 'NGN' })}
                    </span>
                    <div className="w-full rounded-t-xl bg-[#0b3c49]" style={{ height: `${pct}%`, minHeight: 16 }} />
                    <span className="text-[12px] text-[#355963]">{w.week}</span>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel title="Kind reminders only">
            <p className="tp-soft">
              Risk flags look only at payment dates and failed attempts — never personal traits. Reach out warmly and offer extra time before releasing any seat.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
