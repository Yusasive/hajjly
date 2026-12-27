'use client';

import type { BookingView, SiteStatusView } from '@hajjly/shared';
import { Button } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { statusKey } from '@/lib/care';
import { dayAndTime, longDate, naira } from '@/lib/format';
import { messageLink, nextPayment } from '@/lib/traveller';
import { toast } from '@/lib/toast';
import { errorText, Facts, Panel } from './ui';

/** Stands in for the pay button while payments are paused. */
export function Paused({ booking: b, pause }: { booking: BookingView; pause: NonNullable<SiteStatusView['pause']> }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const next = nextPayment(b);
  const held = b.status === 'HELD';
  const due = held ? b.holdExpiresAt : (next?.dueDate ?? null);
  const soon = !!due && Date.parse(due) < Date.now() + 3 * 86_400_000;
  const tellMe = async () => {
    setBusy(true);
    try {
      queryClient.setQueryData(statusKey, await api<SiteStatusView>('/site-status/tell-me', { method: 'POST', body: {} }));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
      <Panel title="You can’t pay right now">
        <p>Nobody can lose a seat while payments are paused.</p>
        {due && (
          <Facts
            rows={[
              ...(next && !held ? [['Amount', naira(next.amount)] as [string, string]] : []),
              [held ? 'We’re holding your seat until' : soon ? 'It was due' : 'Due', held ? dayAndTime(due) : longDate(due)],
              ...(soon ? [['Now', 'At least 2 days after payments start again'] as [string, string]] : []),
            ]}
          />
        )}
        <p><strong className="font-semibold">Your seat is safe.</strong> If your date falls in the pause, or just after it, it moves by as long as the pause lasts, and you’ll have at least 2 days.</p>
        <div aria-live="polite">{pause.willTellMe ? <p className="font-semibold">We’ll email you as soon as you can pay.</p> : <Button loading={busy} onClick={tellMe}>Email me when I can pay</Button>}</div>
      </Panel>
      <div>
        <Panel title="Did you just pay?">
          <p>Check Payments in an hour. If it isn’t there and the money left your account, message us and don’t pay again.</p>
          <Link href={messageLink('paid', b.id)} className="tp-link">Message us</Link>
        </Panel>
        <Panel title="Watch out for fakes"><p>We’ll never send you another account number because payments are paused.</p></Panel>
      </div>
    </div>
  );
}
