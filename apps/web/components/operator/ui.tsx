'use client';

import type { Stage } from '@hajjly/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Tag } from '@/components/traveller/ui';

const OP_ICONS = {
  home: 'M4 21V11c0-3 4-5.5 8-8 4 2.5 8 5 8 8v10h-6v-6h-4v6z',
  departures: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  travellers: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  payouts: 'M3 6h18v12H3zM3 10h18M7 15h3',
  business: 'M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M9 21v-4h6v4M8 8h2M14 8h2M8 12h2M14 12h2',
  messages: 'M4 5h16v11H9l-5 4z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
} as const;
export type OpIconName = keyof typeof OP_ICONS;

export function OpIcon({ name, size = 22 }: { name: OpIconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={OP_ICONS[name]} />
    </svg>
  );
}

export function DepartureTabs({ cohortId }: { cohortId: string }) {
  const pathname = usePathname();
  const base = `/operator/departures/${cohortId}`;
  const tabs = [
    { href: base, label: 'Overview', on: pathname === base },
    { href: `${base}/readiness`, label: 'Readiness', on: pathname === `${base}/readiness` },
    { href: `${base}/rooms`, label: 'Rooms', on: pathname === `${base}/rooms` },
    { href: `${base}/support`, label: 'Support', on: pathname === `${base}/support` },
    { href: `${base}/trip-day`, label: 'Trip day', on: pathname === `${base}/trip-day` },
  ];
  return (
    <nav aria-label="This trip" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function BusinessTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/operator/business', label: 'Details', on: pathname === '/operator/business' },
    { href: '/operator/business/team', label: 'Team', on: pathname === '/operator/business/team' },
    { href: '/operator/business/security', label: 'Security', on: pathname === '/operator/business/security' },
    { href: '/operator/business/activity', label: 'Activity', on: pathname === '/operator/business/activity' },
    { href: '/operator/business/display', label: 'Display', on: pathname === '/operator/business/display' },
  ];
  return (
    <nav aria-label="Business sections" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function DepartureStatusChip({ status }: { status: string }) {
  if (status === 'OPEN') return <Tag tone="good">Taking bookings</Tag>;
  if (status === 'FULL') return <Tag>Full</Tag>;
  if (status === 'CONFIRMED') return <Tag tone="good">Confirmed</Tag>;
  if (status === 'DEPARTED') return <Tag tone="good">Travelling</Tag>;
  if (status === 'COMPLETED') return <Tag tone="good">Completed</Tag>;
  if (status === 'CANCELLED') return <Tag tone="warn">Cancelled</Tag>;
  return <Tag>Hajjly is checking it</Tag>;
}

export function TravellerStageChip({ status, stage, decision }: { status: string; stage: Stage | null; decision: string | null }) {
  if (status === 'CANCELLED') return <Tag>Cancelled</Tag>;
  if (status === 'PENDING_APPROVAL') return <Tag>Hajjly is checking</Tag>;
  if (status === 'HELD') return <Tag>Waiting to pay</Tag>;
  if (stage === 'SENT_TO_OPERATOR') return <Tag tone="warn">Ready for visa</Tag>;
  if (stage === 'VISA_PROCESSING') return <Tag>Visa processing</Tag>;
  if (stage === 'VISA_APPROVED' || stage === 'READY_TO_TRAVEL') return <Tag tone="good">Visa approved</Tag>;
  if (stage === 'VISA_REFUSED') return <Tag tone="warn">Visa refused</Tag>;
  if (stage === 'UNDER_REVIEW' || stage === 'SUBMITTED') return <Tag>Hajjly is checking</Tag>;
  return <Tag>Sending papers</Tag>;
}
