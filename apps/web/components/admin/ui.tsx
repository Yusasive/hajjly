'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const AD_ICONS = {
  home: 'M4 21V11c0-3 4-5.5 8-8 4 2.5 8 5 8 8v10h-6v-6h-4v6z',
  decisions: 'm5 12 5 5L20 7',
  trips: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  money: 'M3 6h18v12H3zM3 10h18M7 15h3',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  cases: 'M12 3 2 20h20L12 3zM12 9v5M12 17h.01',
  calendar: 'M4 6h16v14H4zM8 3v4M16 3v4M4 11h16',
  setup: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
  audit: 'M6 4h12v16H6zM9 9h6M9 13h6M9 17h4',
} as const;
export type AdIconName = keyof typeof AD_ICONS;

export function AdIcon({ name, size = 21 }: { name: AdIconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={AD_ICONS[name]} />
    </svg>
  );
}

export function AdminDecisionsTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Decisions" className="tp-pills">
      <Link href="/staff/decisions" aria-current={pathname === '/staff/decisions' ? 'page' : undefined}>
        Requests
      </Link>
      <Link href="/staff/approvals" aria-current={pathname === '/staff/approvals' ? 'page' : undefined}>
        Approvals
      </Link>
    </nav>
  );
}

export function AdminTripsTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/staff/cohorts', label: 'All trips', on: pathname === '/staff/cohorts' },
    { href: '/staff/batches', label: 'Batches', on: pathname === '/staff/batches' },
    { href: '/staff/proposals', label: 'To check', on: pathname === '/staff/proposals' },
    { href: '/staff/waiting-lists', label: 'Waiting lists', on: pathname === '/staff/waiting-lists' },
    { href: '/staff/cohort-types', label: 'Cohorts', on: pathname === '/staff/cohort-types' },
  ];
  return (
    <nav aria-label="Trips" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function AdminMoneyTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/staff/payments', label: 'Payments', on: pathname === '/staff/payments' },
    { href: '/staff/refunds', label: 'Refunds', on: pathname === '/staff/refunds' },
    { href: '/staff/payouts', label: 'Payouts', on: pathname === '/staff/payouts' },
    { href: '/staff/reconciliation', label: 'Daily check', on: pathname === '/staff/reconciliation' },
    { href: '/staff/risk', label: 'At risk', on: pathname === '/staff/risk' },
    { href: '/staff/disputes', label: 'Disputes', on: pathname === '/staff/disputes' },
    { href: '/staff/reports', label: 'Reports', on: pathname === '/staff/reports' },
  ];
  return (
    <nav aria-label="Money" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function AdminPeopleTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/staff/travellers', label: 'Travellers', on: pathname === '/staff/travellers' || pathname === '/staff/queue' },
    { href: '/staff/operators', label: 'Operators', on: pathname.startsWith('/staff/operators') },
    { href: '/staff/team', label: 'Staff', on: pathname === '/staff/team' },
    { href: '/staff/privacy', label: 'Privacy', on: pathname === '/staff/privacy' },
  ];
  return (
    <nav aria-label="People" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function AdminSetupTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/staff/rules', label: 'Rules', on: pathname === '/staff/rules' },
    { href: '/staff/templates', label: 'Emails', on: pathname === '/staff/templates' },
    { href: '/staff/mail', label: 'Didn’t arrive', on: pathname === '/staff/mail' },
    { href: '/staff/answers', label: 'Answers', on: pathname === '/staff/answers' },
    { href: '/staff/terms', label: 'Terms', on: pathname === '/staff/terms' },
    { href: '/staff/content', label: 'Website and guide', on: pathname === '/staff/content' },
    { href: '/staff/feedback', label: 'Reviews', on: pathname === '/staff/feedback' },
    { href: '/staff/notices', label: 'Notices and pauses', on: pathname === '/staff/notices' },
  ];
  return (
    <nav aria-label="Set-up" className="tp-pills">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.on ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
