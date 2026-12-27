'use client';

import type { BatchView, PackageView } from '@hajjly/shared';
import { COMMUNITY_TAGS, formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { errorText, Facts, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

const COHORT_OPTIONS: { value: (typeof COMMUNITY_TAGS)[number]; label: string }[] = [
  { value: 'TECH', label: 'Tech' },
  { value: 'DOCTORS', label: 'Doctors' },
  { value: 'STUDENTS', label: 'Students' },
  { value: 'OPEN', label: 'Open' },
];

export default function ProposeDeparturePage() {
  const router = useRouter();
  const qc = useQueryClient();

  const batchesQuery = useQuery({ queryKey: ['batches'], queryFn: () => api<BatchView[]>('/batches') });
  const packagesQuery = useQuery({ queryKey: ['operator', 'packages'], queryFn: () => api<PackageView[]>('/operator/packages') });

  const [batchId, setBatchId] = useState<string>('');
  const [communityTag, setCommunityTag] = useState<(typeof COMMUNITY_TAGS)[number]>('OPEN');
  const [departureDate, setDepartureDate] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [originCity, setOriginCity] = useState('Lagos');
  const [capacity, setCapacity] = useState(20);
  const [minimumSize, setMinimumSize] = useState(12);
  const [packageId, setPackageId] = useState<string>('');

  const batches = batchesQuery.data ?? [];
  const packages = packagesQuery.data ?? [];

  const selectedBatch = useMemo(() => batches.find((b) => b.id === batchId) ?? batches[0], [batches, batchId]);
  const selectedPkg = useMemo(() => packages.find((p) => p.id === packageId) ?? packages[0], [packages, packageId]);

  const title = useMemo(() => {
    const cLabel = COHORT_OPTIONS.find((c) => c.value === communityTag)?.label ?? 'Open';
    const bLabel = selectedBatch ? selectedBatch.name : 'Departure';
    return `${cLabel}, ${bLabel}`;
  }, [communityTag, selectedBatch]);

  const submit = useMutation({
    mutationFn: () =>
      api('/operator/cohort-proposals', {
        method: 'POST',
        body: {
          title,
          packageId: selectedPkg?.id,
          batchId: selectedBatch?.id,
          communityTag,
          access: communityTag === 'OPEN' ? 'OPEN' : 'APPLICATION',
          originCity,
          departureDate,
          returnDate,
          capacity: Number(capacity),
          minimumSize: Number(minimumSize),
          holdHours: 48,
          paymentDeadline: selectedBatch ? undefined : new Date(`${departureDate}T00:00:00Z`).toISOString(),
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operator'] });
      router.push('/operator/departures');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (batchesQuery.isLoading || packagesQuery.isLoading) return <Loading />;

  const pkgMinor = BigInt(selectedPkg?.priceMinor ?? '0');
  const feeMinor = BigInt(selectedPkg?.serviceFeeMinor ?? '20000000');
  const totalMinor = pkgMinor + feeMinor;
  const maxRevenueMinor = pkgMinor * BigInt(Math.max(0, Number(capacity) || 0));

  return (
    <div className="tp-page">
      <PageHead title="Propose a departure">
        Tell us about the trip. Hajjly checks it, then opens it to travellers.
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.3fr', '--r': '0.9fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="When and who">
            {batches.length > 0 && (
              <div className="flex flex-col gap-2">
                <label>Batch</label>
                <div className="tp-batches">
                  {batches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={(selectedBatch?.id ?? '') === b.id}
                      onClick={() => setBatchId(b.id)}
                    >
                      <strong>{b.name}</strong>
                      <span>{b.month}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <label>Cohort</label>
              <div className="tp-pills">
                {COHORT_OPTIONS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={communityTag === c.value}
                    onClick={() => setCommunityTag(c.value)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label htmlFor="dep-date">Leaves</label>
                <input id="dep-date" type="date" value={departureDate} onChange={(e) => setDepartureDate(e.target.value)} required />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="ret-date">Returns</label>
                <input id="ret-date" type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} required />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="origin-city">From</label>
              <select id="origin-city" value={originCity} onChange={(e) => setOriginCity(e.target.value)}>
                <option value="Lagos">Lagos</option>
                <option value="Abuja">Abuja</option>
                <option value="Kano">Kano</option>
              </select>
            </div>
          </Panel>

          <Panel title="Seats and package">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label htmlFor="cap">How many seats?</label>
                <input id="cap" type="number" min={1} max={500} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="min-size">Fewest you’d run it with</label>
                <input id="min-size" type="number" min={1} max={500} value={minimumSize} onChange={(e) => setMinimumSize(Number(e.target.value))} />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="tp-row justify-between">
                <label>Package</label>
                <Link href="/operator/packages" className="tp-link">
                  Edit packages
                </Link>
              </div>
              {packages.length === 0 ? (
                <p className="tp-soft">
                  You need a package first.{' '}
                  <Link href="/operator/packages/new" className="tp-link">
                    Create one
                  </Link>
                </p>
              ) : (
                <div className="tp-options">
                  {packages.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={(selectedPkg?.id ?? '') === p.id}
                      onClick={() => setPackageId(p.id)}
                    >
                      <strong>{p.name}</strong>
                      <span>{formatMoney({ amountMinor: p.priceMinor, currency: p.currency })}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Panel>
        </div>

        <Panel title="How it looks to travellers">
          <div>
            <strong className="font-serif text-[24px] font-normal">{title}</strong>
            <p className="tp-soft">
              {departureDate && returnDate
                ? `${formatDate(departureDate)} to ${formatDate(returnDate)}, from ${originCity}`
                : `Pick departure and return dates, from ${originCity}`}
            </p>
          </div>

          <Facts
            rows={[
              ['Your package', formatMoney({ amountMinor: pkgMinor.toString(), currency: 'NGN' })],
              ['Hajjly service fee', formatMoney({ amountMinor: feeMinor.toString(), currency: 'NGN' })],
              ['They pay', formatMoney({ amountMinor: totalMinor.toString(), currency: 'NGN' })],
              ['Final payment by', selectedBatch ? formatDate(selectedBatch.finalPaymentDate) : 'Set on review'],
            ]}
            total={['You’d receive, if it fills', formatMoney({ amountMinor: maxRevenueMinor.toString(), currency: 'NGN' })]}
          />


          <button
            type="button"
            className="tp-b w-full"
            disabled={!selectedPkg || !departureDate || !returnDate || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? 'Sending…' : 'Send to Hajjly'}
          </button>
        </Panel>
      </div>
    </div>
  );
}
