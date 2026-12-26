'use client';

import type { ActiveSessionView } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { TwoStep } from '@/components/traveller/two-step';
import { errorText, Loading, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { forgetTrip } from '@/lib/offline';
import { formatDateTime } from '@/lib/format';
import { meQueryKey, useMe } from '@/lib/session';

/** "Chrome on Android", or a plain fallback. Order matters: Edge and Chrome also say Safari. */
function deviceName(ua: string | null): string {
  if (!ua) return 'Another device';
  const find = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1];
  const browser = find([[/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  const system = find([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]);
  return [browser ?? 'A browser', system].filter(Boolean).join(' on ');
}

export default function SecurityPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const sessions = useQuery({ queryKey: ['me', 'sessions'], queryFn: () => api<ActiveSessionView[]>('/me/sessions') });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [busy, setBusy] = useState(false);

  const signOutOf = async (path: string, done: string) => {
    setBusy(true);
    setMessage(undefined);
    try {
      await api<void>(path, { method: 'POST' });
      setMessage({ tone: 'success', text: done });
      void queryClient.invalidateQueries({ queryKey: ['me', 'sessions'] });
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'We couldn’t sign that out. Try again.') });
    } finally {
      setBusy(false);
    }
  };
  const signOut = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
      await forgetTrip();
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      router.replace('/');
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'We couldn’t sign you out. Try again.') });
    }
  };

  const devices = sessions.data ?? [];
  return (
    <div className="tp-two">
      <TwoStep />
      <div>
      <Panel title="How you sign in">
        <ul className="tp-list">
          <li className="tp-item"><div><strong className="font-semibold">A code by email, or Google</strong><br /><span className="tp-soft">{me.data?.email}</span></div></li>
        </ul>
        <p>There’s no password to steal or forget. We’ll never ask you for your code.</p>
      </Panel>
      <Panel title="Where you’re signed in">
        {sessions.isLoading && <Loading />}
        <ul className="tp-list">
          {devices.map((s) => (
            <li key={s.familyId} className="tp-item">
              <div><strong className="font-semibold">{deviceName(s.userAgent)}</strong><br /><span className="tp-soft">Last used {formatDateTime(s.lastActiveAt)}</span></div>
              {s.current ? <Tag tone="good">This device</Tag> : (
                <button type="button" className="tp-link" disabled={busy} aria-label={`Sign out of ${deviceName(s.userAgent)}`} onClick={() => signOutOf(`/me/sessions/${s.familyId}/revoke`, `Signed out of ${deviceName(s.userAgent)}.`)}>Sign out</button>
              )}
            </li>
          ))}
        </ul>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="tp-row">
          {devices.some((s) => !s.current) && <Button loading={busy} className="tp-dark" onClick={() => signOutOf('/me/sessions/revoke-all', 'Signed out of your other devices.')}>Sign out of the others</Button>}
          <button type="button" className="tp-link" onClick={signOut}>Sign out here</button>
        </div>
      </Panel>
      </div>
    </div>
  );
}
