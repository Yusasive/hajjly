'use client';

import type { NotificationPrefs, OptionalChannel } from '@hajjly/shared';
import { Card, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';

const CHANNEL_LABELS: Record<OptionalChannel, string> = { EMAIL: 'Email', SMS: 'SMS', WHATSAPP: 'WhatsApp' };

/** PRD 9: channel preferences. Essential notices (payments, seat release, cancellations) are always sent. */
export function NotificationSettings() {
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: ['notification-prefs'], queryFn: () => api<NotificationPrefs>('/notifications/preferences') });
  const [error, setError] = useState<string>();
  if (!prefs.data) return null;
  const toggle = async (c: OptionalChannel, on: boolean) => {
    setError(undefined);
    const channels = on ? [...prefs.data.channels, c] : prefs.data.channels.filter((x) => x !== c);
    try {
      queryClient.setQueryData(['notification-prefs'], await api<NotificationPrefs>('/notifications/preferences', { method: 'PATCH', body: { channels } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-sans text-lg font-semibold">How we contact you</h2>
      <p className="text-sm text-ink/70">Payment, seat and cancellation notices always reach you on every channel you have. These settings cover everything else.</p>
      {(Object.keys(CHANNEL_LABELS) as OptionalChannel[]).map((c) => {
        const available = prefs.data.available.includes(c);
        return (
          <label key={c} className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5" disabled={!available} checked={available && prefs.data.channels.includes(c)} onChange={(e) => void toggle(c, e.target.checked)} />
            <span>{CHANNEL_LABELS[c]}{!available && <span className="text-sm text-ink/50"> (add {c === 'EMAIL' ? 'an email address' : 'a phone number'} to use this)</span>}</span>
          </label>
        );
      })}
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
