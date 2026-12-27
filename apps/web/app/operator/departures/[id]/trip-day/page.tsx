'use client';

import type { CheckpointKind, OperatorTripDayView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DepartureTabs } from '@/components/operator/ui';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { useOnline } from '@/lib/care';
import { toast } from '@/lib/toast';

const CHECKPOINTS: { key: CheckpointKind; label: string }[] = [
  { key: 'AIRPORT', label: 'Lagos airport' },
  { key: 'COACH', label: 'Coach' },
  { key: 'HOTEL', label: 'Hotel' },
];

export default function OperatorTripDayPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const [checkpoint, setCheckpoint] = useState<CheckpointKind>('AIRPORT');
  const [localChecked, setLocalChecked] = useState<Record<string, boolean>>({});

  const query = useQuery({
    queryKey: ['operator', 'trip-day', id],
    queryFn: () => api<OperatorTripDayView>(`/operator/cohorts/${id}/trip-day`),
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`hajjly-tripday-${id}`);
      if (raw) setLocalChecked(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      // ignore storage errors
    }
  }, [id]);

  const toggleMutation = useMutation({
    mutationFn: ({ checkpoint: cp, bookingId, present }: { checkpoint: CheckpointKind; bookingId: string; present: boolean }) =>
      api<OperatorTripDayView>(`/operator/cohorts/${id}/checkpoints`, {
        method: 'POST',
        body: { checkpoint: cp, bookingId, present },
      }),
    onSuccess: (updated, vars) => {
      qc.setQueryData(['operator', 'trip-day', id], updated);
      const key = `${vars.checkpoint}:${vars.bookingId}`;
      setLocalChecked((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        try {
          if (Object.keys(next).length === 0) localStorage.removeItem(`hajjly-tripday-${id}`);
          else localStorage.setItem(`hajjly-tripday-${id}`, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    },
    onError: (e) => {
      toast.error(errorText(e));
    },
  });

  // Flush any queued offline check-ins once connectivity returns.
  useEffect(() => {
    if (!online) return;
    const entries = Object.entries(localChecked);
    if (entries.length === 0) return;
    for (const [key, present] of entries) {
      const [cp, bookingId] = key.split(':') as [CheckpointKind, string];
      if (cp && bookingId) {
        toggleMutation.mutate({ checkpoint: cp, bookingId, present });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  if (query.isLoading) return <Loading />;
  if (!query.data) return <p className="tp-soft">Could not load trip-day roster.</p>;

  const data = query.data;

  const isPresent = (bookingId: string, serverCheckpoints: CheckpointKind[]) => {
    const key = `${checkpoint}:${bookingId}`;
    if (key in localChecked) return localChecked[key]!;
    return serverCheckpoints.includes(checkpoint);
  };

  const handleToggle = (bookingId: string, current: boolean) => {
    const next = !current;
    const key = `${checkpoint}:${bookingId}`;
    const updatedLocal = { ...localChecked, [key]: next };
    setLocalChecked(updatedLocal);
    try {
      localStorage.setItem(`hajjly-tripday-${id}`, JSON.stringify(updatedLocal));
    } catch {
      // ignore
    }
    if (online) {
      toggleMutation.mutate({ checkpoint, bookingId, present: next });
    }
  };

  const presentCount = data.travellers.filter((t) => isPresent(t.bookingId, t.checkpoints)).length;
  const waitingNames = data.travellers
    .filter((t) => !isPresent(t.bookingId, t.checkpoints))
    .slice(0, 4)
    .map((t) => t.name.split(' ')[0])
    .join(', ');

  return (
    <div className="tp-page">
      <PageHead title={data.cohortTitle}>
        On the day, for the guide — tap each traveller as they check in.
      </PageHead>

      <DepartureTabs cohortId={id} />

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="Headcount">
          <div className="tp-pills" role="group" aria-label="Checkpoint">
            {CHECKPOINTS.map((c) => (
              <button key={c.key} type="button" aria-pressed={checkpoint === c.key} onClick={() => setCheckpoint(c.key)}>
                {c.label}
              </button>
            ))}
          </div>

          <div className="tp-item">
            <div>
              <strong className="text-[24px]">
                {presentCount} of {data.travellers.length}
              </strong>
              <p className="tp-soft">
                {presentCount === data.travellers.length
                  ? 'Everyone is accounted for at this checkpoint.'
                  : `Waiting for ${waitingNames}${data.travellers.length - presentCount > 4 ? ' and others' : ''}`}
              </p>
            </div>
          </div>

          <div className="tp-check-grid">
            {data.travellers.map((t) => {
              const on = isPresent(t.bookingId, t.checkpoints);
              return (
                <button
                  key={t.bookingId}
                  type="button"
                  className="tp-check-btn"
                  aria-pressed={on}
                  onClick={() => handleToggle(t.bookingId, on)}
                >
                  <strong>
                    {on ? '✓ ' : ''}
                    {t.name}
                  </strong>
                  {t.supportTag && <span className="tp-soft text-[14px]">{t.supportTag}</span>}
                </button>
              );
            })}
          </div>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Someone’s missing?">
            <ol className="tp-dots">
              <li>Call their phone and their room-mate first.</li>
              <li>Check the meeting point and ask the hotel desk.</li>
              <li>If still not found after 15 minutes, alert Hajjly immediately.</li>
            </ol>
            <div className="tp-row">
              {data.emergencyNumbers[0] && (
                <a href={`tel:${data.emergencyNumbers[0].phone}`} className="tp-b tp-dark">
                  Call Hajjly
                </a>
              )}
              <Link href="/operator/urgent" className="tp-b">
                Open an urgent case
              </Link>
            </div>
          </Panel>

          <Panel title="Today’s plan">
            <div>
              {data.schedule.map((s) => (
                <div key={`${s.time}-${s.label}`} className="tp-hour">
                  <span>{s.time}</span>
                  <div>
                    <strong>{s.label}</strong>
                    {s.detail && <p className="tp-soft">{s.detail}</p>}
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Emergency numbers">
            <div className="tp-list">
              {data.emergencyNumbers.map((n) => (
                <div key={n.label} className="tp-item">
                  <strong>{n.label}</strong>
                  <a href={`tel:${n.phone}`} className="tp-link">
                    {n.phone}
                  </a>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
