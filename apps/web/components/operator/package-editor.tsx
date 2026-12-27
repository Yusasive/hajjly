'use client';

import type { ChecklistItem, Inclusion, PackageView, RefundRule } from '@hajjly/shared';
import { STANDARD_UMRAH_CHECKLIST } from '@hajjly/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorText, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';

const STANDARD_INCLUSIONS: string[] = [
  'Return flights',
  'Umrah visa',
  'Coach and airport transfers',
  'A guide with the group',
  'Breakfast',
  'Lunch and dinner',
  'Visits to historic sites',
  'Travel insurance',
];

const EXTRA_DOCS: ChecklistItem[] = [
  ...STANDARD_UMRAH_CHECKLIST,
  { type: 'MAHRAM_PAPERS', label: 'Mahram or guardian papers', required: false, kind: 'UPLOAD' },
];

export function OperatorPackageEditor({ initial }: { initial?: PackageView }) {
  const router = useRouter();
  const qc = useQueryClient();
  const locked = !!initial?.locked;

  const [name, setName] = useState(initial?.name ?? '');
  const [priceNaira, setPriceNaira] = useState(initial ? String(Math.round(Number(initial.priceMinor) / 100)) : '3400000');
  const [madinahNights, setMadinahNights] = useState(String(initial?.madinahNights ?? 4));
  const [madinahHotel, setMadinahHotel] = useState(initial?.madinahHotel ?? '');
  const [makkahNights, setMakkahNights] = useState(String(initial?.makkahNights ?? 6));
  const [makkahHotel, setMakkahHotel] = useState(initial?.makkahHotel ?? '');
  const [airline, setAirline] = useState(initial?.airline ?? '');
  const [inclusions, setInclusions] = useState<string[]>(
    initial ? initial.inclusions.map((i) => i.label) : ['Return flights', 'Umrah visa', 'Coach and airport transfers', 'A guide with the group', 'Breakfast', 'Visits to historic sites'],
  );
  const [docs, setDocs] = useState<string[]>(
    initial ? initial.documentChecklist.map((d) => d.type) : STANDARD_UMRAH_CHECKLIST.map((d) => d.type),
  );
  const [pct30to60, setPct30to60] = useState(
    String(initial?.refundSchedule.find((r) => r.daysBeforeDepartureMin === 30)?.percentOfPackage ?? 50),
  );
  const [pctUnder30, setPctUnder30] = useState(
    String(initial?.refundSchedule.find((r) => r.daysBeforeDepartureMin === 0)?.percentOfPackage ?? 0),
  );
  const [termsMarkdown, setTermsMarkdown] = useState(
    initial?.termsMarkdown ??
      'Standard Umrah package terms. Flights, hotels and ground transport are provided by the licensed operator. Refunds follow the schedule shown on this package, less verified non-refundable visa and airline costs.',
  );

  const toggle = (list: string[], setList: (v: string[]) => void, value: string) => {
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const save = useMutation({
    mutationFn: () => {
      const priceMinor = (BigInt(Math.max(1, Math.round(Number(priceNaira.replace(/[^0-9.]/g, '')) || 0))) * 100n).toString();
      const incPayload: Inclusion[] = (inclusions.length ? inclusions : ['Umrah visa']).map((label) => ({ label, detail: '' }));
      const docPayload: ChecklistItem[] = EXTRA_DOCS.filter((d) => docs.includes(d.type));
      const refundSchedule: RefundRule[] = [
        { daysBeforeDepartureMin: 60, percentOfPackage: 100, serviceFeeRefundable: false },
        { daysBeforeDepartureMin: 30, percentOfPackage: Math.min(100, Math.max(0, Number(pct30to60) || 0)), serviceFeeRefundable: false },
        { daysBeforeDepartureMin: 0, percentOfPackage: Math.min(100, Math.max(0, Number(pctUnder30) || 0)), serviceFeeRefundable: false },
      ];
      const payload = {
        name,
        priceMinor,
        madinahNights: Number(madinahNights) || 0,
        madinahHotel: madinahHotel || undefined,
        makkahNights: Number(makkahNights) || 0,
        makkahHotel: makkahHotel || undefined,
        airline: airline || undefined,
        inclusions: incPayload,
        documentChecklist: docPayload.length ? docPayload : STANDARD_UMRAH_CHECKLIST,
        refundSchedule,
        termsMarkdown,
      };
      return initial
        ? api<PackageView>(`/operator/packages/${initial.id}`, { method: 'PATCH', body: payload })
        : api<PackageView>('/operator/packages', { method: 'POST', body: payload });
    },
    onSuccess: (pkg) => {
      toast.success('Package saved.');
      void qc.invalidateQueries({ queryKey: ['operator', 'packages'] });
      if (!initial) router.push(`/operator/packages/${pkg.id}`);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <div className="tp-page">
      <div>
        <Link href="/operator/packages" className="tp-link">
          Back to packages
        </Link>
        <PageHead title={initial ? initial.name : 'New package'}>
          Save it once, then use it for any departure.
        </PageHead>
      </div>

      {locked && (
        <div className="tp-item tp-hot">
          <div>
            <strong>This package is in use on a live departure</strong>
            <p className="tp-soft">You can read every detail here. To change hotels or price for new departures, create a new package or message Hajjly.</p>
          </div>
          <Link href="/operator/packages/new" className="tp-link">
            New package
          </Link>
        </div>
      )}

      <div className="tp-two" style={{ '--l': '1.3fr', '--r': '0.9fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="Price and hotels">
            <div className="flex flex-col gap-2">
              <label htmlFor="pkg-name">Package name</label>
              <input id="pkg-name" disabled={locked} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lagos 12 days" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="pkg-price">Price for one person, in naira</label>
              <input id="pkg-price" disabled={locked} inputMode="numeric" value={priceNaira} onChange={(e) => setPriceNaira(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
              <div className="flex flex-col gap-2">
                <label htmlFor="mad-n">Nights in Madinah</label>
                <input id="mad-n" disabled={locked} type="number" min={0} max={30} value={madinahNights} onChange={(e) => setMadinahNights(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="mad-h">Hotel in Madinah</label>
                <input id="mad-h" disabled={locked} value={madinahHotel} onChange={(e) => setMadinahHotel(e.target.value)} placeholder="Hotel name" />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
              <div className="flex flex-col gap-2">
                <label htmlFor="mak-n">Nights in Makkah</label>
                <input id="mak-n" disabled={locked} type="number" min={0} max={30} value={makkahNights} onChange={(e) => setMakkahNights(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="mak-h">Hotel in Makkah</label>
                <input id="mak-h" disabled={locked} value={makkahHotel} onChange={(e) => setMakkahHotel(e.target.value)} placeholder="Hotel name" />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="airline">Airline</label>
              <input id="airline" disabled={locked} value={airline} onChange={(e) => setAirline(e.target.value)} placeholder="e.g. Saudi Airlines / Ethiopian Airlines" />
            </div>
          </Panel>

          <Panel title="What’s included">
            <div className="tp-ticks">
              {STANDARD_INCLUSIONS.map((label) => (
                <label key={label}>
                  <input type="checkbox" disabled={locked} checked={inclusions.includes(label)} onChange={() => toggle(inclusions, setInclusions, label)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </Panel>

          <Panel title="Papers you need">
            <div className="tp-ticks">
              {EXTRA_DOCS.map((item) => (
                <label key={item.type}>
                  <input type="checkbox" disabled={locked} checked={docs.includes(item.type)} onChange={() => toggle(docs, setDocs, item.type)} />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="If a traveller cancels">
            <div className="tp-item">
              <div>
                <strong>More than 60 days before departure</strong>
                <p className="tp-soft">Only what you’ve already spent (with receipts).</p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="pct-30-60">30 to 60 days: they get back, %</label>
              <input id="pct-30-60" disabled={locked} type="number" min={0} max={100} value={pct30to60} onChange={(e) => setPct30to60(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="pct-under-30">Less than 30 days: they get back, %</label>
              <input id="pct-under-30" disabled={locked} type="number" min={0} max={100} value={pctUnder30} onChange={(e) => setPctUnder30(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="pkg-terms">Package terms</label>
              <textarea id="pkg-terms" disabled={locked} rows={4} value={termsMarkdown} onChange={(e) => setTermsMarkdown(e.target.value)} />
            </div>
          </Panel>

          <Panel title="Save">
            <p className="tp-soft">Changes apply to new departures only. Existing bookings keep the terms they agreed to.</p>
            {!locked && (
              <button type="button" className="tp-b w-full" disabled={name.trim().length < 3 || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? 'Saving…' : 'Save package'}
              </button>
            )}
            <Link href="/operator/departures/new" className="tp-link">
              Use it for a departure
            </Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
