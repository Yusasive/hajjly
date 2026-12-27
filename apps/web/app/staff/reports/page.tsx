'use client';

import type { AdminReportsView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { AdminMoneyTabs } from '@/components/admin/ui';
import { Facts, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function AdminReportsPage() {
  const query = useQuery({
    queryKey: ['staff', 'admin', 'reports'],
    queryFn: () => api<AdminReportsView>('/staff/admin/reports'),
  });

  if (query.isLoading) return <Loading />;
  const r = query.data;
  if (!r) return <p className="tp-soft">Could not load platform reports.</p>;

  const maxMonth = Math.max(1, ...r.monthlyInflow.map((m) => Number(m.amountMinor)));

  return (
    <div className="tp-page">
      <PageHead title="Reports">
        Platform revenue, seat fill progress, instalment health and application acceptance.
      </PageHead>

      <AdminMoneyTabs />

      <section className="tp-kpi-strip hb-harbour">
        <div>
          <small>Service fees earned</small>
          <strong className="tp-big text-[#fcfdfd]">{formatMoney({ amountMinor: r.serviceFeesEarnedMinor, currency: r.currency })}</strong>
          <small>Hajjly service fee share</small>
        </div>
        <div>
          <small>Instalments paid on time</small>
          <strong className="tp-big text-[#fcfdfd]">{r.instalmentsOnTimePct} of 100</strong>
          <small>Across active plans</small>
        </div>
        <div>
          <small>Applications accepted</small>
          <strong className="tp-big text-[#fcfdfd]">
            {r.applicationsAccepted[0]} of {r.applicationsAccepted[1]}
          </strong>
          <small>Decided community applications</small>
        </div>
      </section>

      <div className="tp-two">
        <Panel title="Seats on each trip">
          {r.cohortFill.length === 0 ? (
            <p className="tp-soft">No active departures yet.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {r.cohortFill.map((c) => (
                <div key={c.id} className="flex flex-col gap-1">
                  <div className="tp-row justify-between">
                    <strong>{c.title}</strong>
                    <span className="tp-soft">
                      {c.fullyPaid + c.paying} / {c.capacity}
                    </span>
                  </div>
                  <div className="tp-stack">
                    <span style={{ width: `${(c.fullyPaid / Math.max(1, c.capacity)) * 100}%`, background: '#0b3c49' }} />
                    <span style={{ width: `${(c.paying / Math.max(1, c.capacity)) * 100}%`, background: '#e27d26' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Money paid in by month">
          {r.monthlyInflow.length === 0 ? (
            <p className="tp-soft">No payment history yet.</p>
          ) : (
            <div className="flex items-end gap-4 pt-4" style={{ height: 220 }}>
              {r.monthlyInflow.map((m) => {
                const pct = Math.max(8, Math.round((Number(m.amountMinor) / maxMonth) * 100));
                return (
                  <div key={m.month} className="flex flex-1 flex-col items-center gap-2">
                    <span className="text-[12px] font-medium text-[#355963]">
                      {formatMoney({ amountMinor: m.amountMinor, currency: r.currency })}
                    </span>
                    <div className="w-full rounded-t-xl bg-[#0b3c49]" style={{ height: `${pct}%`, minHeight: 16 }} />
                    <span className="text-[12px] text-[#355963]">{m.month}</span>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="How people pay">
        <Facts rows={r.planBreakdown.map((p) => [p.label, `${p.seats} seats`])} />
      </Panel>
    </div>
  );
}
