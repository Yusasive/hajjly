'use client';

import type { NotificationPrefs, OptionalChannel } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { errorText, Panel } from './traveller/ui';

const CHANNEL_LABELS: Record<OptionalChannel, string> = { EMAIL: 'Email', SMS: 'SMS', WHATSAPP: 'WhatsApp' };

/** PRD 9: channel preferences. Essential notices (payments, seat release, cancellations) are always sent. */
export function NotificationSettings() {
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: ['notification-prefs'], queryFn: () => api<NotificationPrefs>('/notifications/preferences') });
  const [error, setError] = useState<string>();
  const data = prefs.data;
  if (!data?.channels) return null;
  const toggle = async (c: OptionalChannel, on: boolean) => {
    setError(undefined);
    const channels = on ? [...data.channels, c] : data.channels.filter((x) => x !== c);
    try {
      queryClient.setQueryData(['notification-prefs'], await api<NotificationPrefs>('/notifications/preferences', { method: 'PATCH', body: { channels } }));
    } catch (err) {
      setError(errorText(err, 'We couldn’t save that. Try again.'));
    }
  };
  return (
    <Panel title="How we contact you">
      <div>
        <h3>Always sent</h3>
        <p>Sign-in codes, payments, and anything that changes your seat.</p>
      </div>
      <div>
        <h3>Everything else</h3>
        <ul>
          {(Object.keys(CHANNEL_LABELS) as OptionalChannel[]).map((c) => {
            const available = data.available.includes(c);
            const on = available && data.channels.includes(c);
            return (
              <li key={c} className="flex min-h-14 items-center justify-between gap-4">
                <span>{CHANNEL_LABELS[c]}{!available && <span className="tp-soft"> (needs {c === 'EMAIL' ? 'an email address' : 'a phone number'})</span>}</span>
                <button type="button" role="switch" aria-checked={on} aria-label={CHANNEL_LABELS[c]} disabled={!available} className="tp-switch" onClick={() => void toggle(c, !on)}><span /></button>
              </li>
            );
          })}
        </ul>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </Panel>
  );
}
