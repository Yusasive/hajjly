'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { homeFor } from '@/lib/routing';
import { useMe } from '@/lib/session';
import { LogoLink } from './brand/logo';
import { NoticeBell } from './notice-bell';
import { isPublicRoute } from './traveller-shell';

const LINKS = [
  { href: '/cohorts', label: 'Cohorts' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/for-operators', label: 'For operators' },
  { href: '/help', label: 'Support' },
] as const;

/** Header for the public site. The portals and the sign-in page draw their own. */
export function SiteHeader() {
  const pathname = usePathname();
  const me = useMe();

  if (!isPublicRoute(pathname) || pathname === '/auth' || pathname.startsWith('/auth/')) return null;

  const account = me.data ? { href: homeFor(me.data), label: me.data.role === 'TRAVELLER' ? 'My bookings' : 'Dashboard' } : { href: '/auth', label: 'Sign in' };
  const links = LINKS.map((item) => (
    <Link key={item.href} href={item.href} aria-current={pathname === item.href ? 'page' : undefined}>
      {item.label}
    </Link>
  ));

  return (
    <header className="hb hb-header" style={{ overflow: 'visible' }}>
      <div className="hb-in">
        <LogoLink />
        <nav aria-label="Main" className="hb-nav hb-desktop">
          {links}
        </nav>
        <div className="hb-actions">
          {me.data && <NoticeBell />}
          <Link href={account.href} className="hb-signin hb-desktop">
            {account.label}
          </Link>
          <Link href="/cohorts" className="hb-btn hb-desktop">
            Find a cohort
          </Link>
          {/* Keyed by path so the menu closes after navigating. */}
          <details key={pathname} className="hb-menu">
            <summary aria-label="Menu">
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M4 8h16M4 16h16" />
              </svg>
            </summary>
            <nav aria-label="Menu">
              {links}
              <Link href={account.href}>{account.label}</Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
