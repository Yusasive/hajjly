'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const AG_ICONS = {
  home: 'M4 21V11c0-3 4-5.5 8-8 4 2.5 8 5 8 8v10h-6v-6h-4v6z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  apps: 'M6 3h12v18l-6-4-6 4V3zM9 8h6M9 12h6',
  papers: 'M6 3h8l4 4v14H6zM14 3v4h4M9 14l2 2 4-4',
  travellers: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  messages: 'M4 5h16v11H9l-5 4z',
  calendar: 'M4 6h16v14H4zM8 3v4M16 3v4M4 11h16',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
} as const;
export type AgIconName = keyof typeof AG_ICONS;

export function AgIcon({ name, size = 22 }: { name: AgIconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={AG_ICONS[name]} />
    </svg>
  );
}

export function AgentTravellersTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/staff/travellers', label: 'Everyone', on: pathname === '/staff/travellers' || pathname === '/staff/queue' },
    { href: '/staff/visas', label: 'Visas', on: pathname === '/staff/visas' },
    { href: '/staff/complaints', label: 'Complaints', on: pathname === '/staff/complaints' },
    { href: '/staff/sent', label: 'Sent to an admin', on: pathname === '/staff/sent' },
  ];
  return (
    <nav aria-label="Travellers" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function AgentProfileTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/staff/profile', label: 'Details', on: pathname === '/staff/profile' },
    { href: '/staff/profile/security', label: 'Security', on: pathname === '/staff/profile/security' },
    { href: '/staff/profile/activity', label: 'Activity', on: pathname === '/staff/profile/activity' },
    { href: '/staff/profile/display', label: 'Display', on: pathname === '/staff/profile/display' },
  ];
  return (
    <nav aria-label="Profile sections" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
