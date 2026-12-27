'use client';

import type { PlatformRulesConfig } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AdminSetupTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function AdminRulesPage() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['staff', 'admin', 'rules'],
    queryFn: () => api<PlatformRulesConfig>('/staff/admin/rules'),
  });

  const [maxInstalments, setMaxInstalments] = useState(10);
  const [customDates, setCustomDates] = useState(true);
  const [firstPaymentHours, setFirstPaymentHours] = useState(72);
  const [appSlaDays, setAppSlaDays] = useState(5);
  const [cancelChoiceDays, setCancelChoiceDays] = useState(7);
  const [feeNaira, setFeeNaira] = useState('200000');
  const [minSeats, setMinSeats] = useState(12);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string>();

  useEffect(() => {
    if (query.data) {
      setMaxInstalments(query.data.maxInstalments);
      setCustomDates(query.data.customDatesAllowed);
      setFirstPaymentHours(query.data.firstPaymentHours);
      setAppSlaDays(query.data.applicationSlaDays);
      setCancelChoiceDays(query.data.cancelChoiceDays);
      setFeeNaira(String(Math.round(Number(query.data.defaultServiceFeeMinor) / 100)));
      setMinSeats(query.data.defaultMinPaidSeats);
    }
  }, [query.data]);

  const save = useMutation({
    mutationFn: () =>
      api<PlatformRulesConfig>('/staff/admin/rules', {
        method: 'PUT',
        body: {
          maxInstalments: Number(maxInstalments),
          customDatesAllowed: customDates,
          firstPaymentHours: Number(firstPaymentHours),
          applicationSlaDays: Number(appSlaDays),
          cancelChoiceDays: Number(cancelChoiceDays),
          defaultServiceFeeMinor: (BigInt(Math.max(0, Math.round(Number(feeNaira.replace(/[^0-9]/g, '')) || 0))) * 100n).toString(),
          defaultMinPaidSeats: Number(minSeats),
        },
      }),
    onSuccess: (updated) => {
      setErr(undefined);
      setSaved(true);
      qc.setQueryData(['staff', 'admin', 'rules'], updated);
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (query.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Rules">
        Platform defaults for new bookings and departures. Existing bookings keep the terms they agreed to.
      </PageHead>

      <AdminSetupTabs />

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="Paying in instalments">
            <div className="flex flex-col gap-2">
              <label htmlFor="r-max">Maximum instalments</label>
              <input id="r-max" type="number" min={1} max={24} value={maxInstalments} onChange={(e) => { setMaxInstalments(Number(e.target.value)); setSaved(false); }} />
            </div>
            <div className="tp-row justify-between">
              <div>
                <strong>Allow custom payment dates</strong>
                <p className="tp-soft">Let travellers choose their own dates up to the batch’s final payment day.</p>
              </div>
              <button type="button" role="switch" aria-checked={customDates} className="tp-switch" onClick={() => { setCustomDates((v) => !v); setSaved(false); }}>
                <span />
              </button>
            </div>
            <div className="tp-item">
              <strong>Interest</strong>
              <span>None, ever.</span>
            </div>
          </Panel>

          <Panel title="Time limits">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <label htmlFor="r-hold">First payment (hours)</label>
                <input id="r-hold" type="number" min={12} max={168} value={firstPaymentHours} onChange={(e) => { setFirstPaymentHours(Number(e.target.value)); setSaved(false); }} />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="r-sla">App / complaint SLA (days)</label>
                <input id="r-sla" type="number" min={1} max={14} value={appSlaDays} onChange={(e) => { setAppSlaDays(Number(e.target.value)); setSaved(false); }} />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="r-cancel">Cancel choice window (days)</label>
                <input id="r-cancel" type="number" min={1} max={30} value={cancelChoiceDays} onChange={(e) => { setCancelChoiceDays(Number(e.target.value)); setSaved(false); }} />
              </div>
            </div>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Fees and minimums">
            <div className="flex flex-col gap-2">
              <label htmlFor="r-fee">Default Hajjly service fee (naira)</label>
              <input id="r-fee" inputMode="numeric" value={feeNaira} onChange={(e) => { setFeeNaira(e.target.value); setSaved(false); }} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="r-min">Default minimum paid seats</label>
              <input id="r-min" type="number" min={1} max={200} value={minSeats} onChange={(e) => { setMinSeats(Number(e.target.value)); setSaved(false); }} />
            </div>
          </Panel>

          <Panel title="Save your changes">
            <p className="tp-soft">Every rule change is logged in the Audit log and applies only to new bookings.</p>
            {err && <p className="tp-error">{err}</p>}
            {saved && <p className="font-medium text-[#0b3c49]">Rules saved.</p>}
            <button type="button" className="tp-b w-full" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : 'Save rules'}
            </button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
