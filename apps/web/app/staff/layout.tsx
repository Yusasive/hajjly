'use client';

import type { NoticeList } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { AdIcon, type AdIconName } from '@/components/admin/ui';
import { AgIcon, type AgIconName } from '@/components/agent/ui';
import { LogoLink } from '@/components/brand/logo';
import { PortalTopBar } from '@/components/portal-top-bar';
import { Avatar } from '@/components/traveller/avatar';
import { api } from '@/lib/api';
import { useOnline, useSiteStatus } from '@/lib/care';
import { TEXT_ZOOM, usePrefs } from '@/lib/prefs';
import { useMe } from '@/lib/session';

export default function StaffLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const prefs = usePrefs();
  const online = useOnline();

  const isStaff = me.data?.role === 'AGENT' || me.data?.role === 'ADMIN';
  const isAgent = me.data?.role === 'AGENT';

  const noticesQuery = useQuery({
    queryKey: ['notices'],
    queryFn: () => api<NoticeList>('/notifications'),
    enabled: isStaff,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const status = useSiteStatus(isStaff).data;

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
  }, [me.data, pathname, router]);

  if (me.isLoading || !me.data) {
    return (
      <div className="hb mx-auto flex min-h-[60vh] items-center justify-center px-5" aria-busy="true">
        Loading staff workspace…
      </div>
    );
  }

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-xl px-5 py-12">
        <Notice tone="error">This workspace is restricted to Hajjly staff accounts.</Notice>
      </div>
    );
  }

  const fullName = [me.data.firstName, me.data.lastName].filter(Boolean).join(' ') || me.data.email || 'Staff';
  const unread = noticesQuery.data?.unread ?? 0;

  if (isAgent) {
    const agentNav: { href: string; label: string; short?: string; icon: AgIconName; on: boolean }[] = [
      { href: '/staff/overview', label: 'Home', icon: 'home', on: pathname === '/staff' || pathname === '/staff/overview' || pathname === '/staff/tasks' || pathname === '/staff/welcome' },
      { href: '/staff/applications', label: 'Applications', short: 'Applicants', icon: 'apps', on: pathname.startsWith('/staff/applications') || pathname === '/staff/apply' },
      { href: '/staff/papers', label: 'Papers', icon: 'papers', on: pathname.startsWith('/staff/papers') },
      { href: '/staff/travellers', label: 'Travellers', icon: 'travellers', on: pathname.startsWith('/staff/travellers') || pathname.startsWith('/staff/queue') || pathname.startsWith('/staff/bookings') || pathname.startsWith('/staff/visas') || pathname.startsWith('/staff/complaints') || pathname.startsWith('/staff/sent') || pathname.startsWith('/staff/cases') || pathname.startsWith('/staff/time-requests') },
      { href: '/staff/support', label: 'Messages', icon: 'messages', on: pathname.startsWith('/staff/support') || pathname.startsWith('/staff/answers') },
      { href: '/staff/calendar', label: 'Calendar', icon: 'calendar', on: pathname.startsWith('/staff/calendar') },
    ];

    const mobileTabs = [agentNav[0]!, agentNav[1]!, agentNav[2]!, agentNav[3]!, agentNav[4]!];

    return (
      <div className="hb tp" style={{ '--tp-zoom': TEXT_ZOOM[prefs.textSize] } as CSSProperties}>
        <aside className="tp-side hb-harbour">
          <LogoLink reversed width={136} href="/staff/overview" />
          <nav aria-label="Main">
            {agentNav.map((n) => (
              <Link key={n.href} href={n.href} className="tp-nav" aria-current={n.on ? 'page' : undefined}>
                <AgIcon name={n.icon} />
                {n.label}
              </Link>
            ))}
          </nav>

          <Link href="/staff/profile" className="tp-me">
            <Avatar user={me.data} />
            <span>
              <span className="font-medium">{fullName}</span>
              <small>Hajjly agent</small>
            </span>
          </Link>
        </aside>

        <div className="tp-col">
          <PortalTopBar
            user={me.data}
            homeHref="/staff/overview"
            workspaceLabel="Agent workspace"
            subtitle="Hajjly agent"
            profileHref="/staff/profile"
            profileLabel="Your profile"
            notificationsHref="/staff/notifications"
            unread={unread}
            extraActions={
              <Link
                href="/staff/search"
                className="tp-bell"
                aria-label="Search"
                aria-current={pathname.startsWith('/staff/search') ? 'page' : undefined}
              >
                <AgIcon name="search" size={20} />
              </Link>
            }
          />

          {!online && (
            <p className="tp-notice tp-offline" role="status">
              <strong>No internet right now.</strong> Reconnect to sync changes with Hajjly.
            </p>
          )}
          {[...(status?.pause ? [status.pause] : []), ...(status?.notices ?? [])].map((n) => (
            <p key={n.id} className="tp-notice" role="status">
              <strong>Notice from Hajjly.</strong> {n.text}
            </p>
          ))}

          <main className="tp-area">{children}</main>

          <nav className="tp-tabs" aria-label="Main">
            {mobileTabs.map((n) => (
              <Link key={n.href} href={n.href} aria-current={n.on ? 'page' : undefined}>
                <AgIcon name={n.icon} size={20} />
                {n.short ?? n.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    );
  }

  // Super Admin Dashboard — unified .hb.tp shell (all 46 artboards)
  const adminNav: { href: string; label: string; icon: AdIconName; on: boolean }[] = [
    { href: '/staff/overview', label: 'Home', icon: 'home', on: pathname === '/staff' || pathname === '/staff/overview' || pathname === '/staff/role-views' },
    { href: '/staff/decisions', label: 'Decisions', icon: 'decisions', on: pathname.startsWith('/staff/decisions') || pathname.startsWith('/staff/approvals') || pathname.startsWith('/staff/time-requests') },
    { href: '/staff/cohorts', label: 'Trips', icon: 'trips', on: pathname.startsWith('/staff/cohorts') || pathname.startsWith('/staff/batches') || pathname.startsWith('/staff/proposals') || pathname.startsWith('/staff/waiting-lists') || pathname.startsWith('/staff/cohort-types') || pathname.startsWith('/staff/packages') },
    { href: '/staff/payments', label: 'Money', icon: 'money', on: pathname.startsWith('/staff/payments') || pathname.startsWith('/staff/refunds') || pathname.startsWith('/staff/payouts') || pathname.startsWith('/staff/reconciliation') || pathname.startsWith('/staff/risk') || pathname.startsWith('/staff/disputes') || pathname.startsWith('/staff/reports') },
    { href: '/staff/travellers', label: 'People', icon: 'people', on: pathname.startsWith('/staff/travellers') || pathname.startsWith('/staff/queue') || pathname.startsWith('/staff/bookings') || pathname.startsWith('/staff/operators') || pathname.startsWith('/staff/team') || pathname.startsWith('/staff/privacy') || pathname.startsWith('/staff/applications') },
    { href: '/staff/cases', label: 'Cases', icon: 'cases', on: pathname.startsWith('/staff/cases') || pathname.startsWith('/staff/complaints') || pathname.startsWith('/staff/urgent') || pathname.startsWith('/staff/support') },
    { href: '/staff/calendar', label: 'Calendar', icon: 'calendar', on: pathname.startsWith('/staff/calendar') },
    { href: '/staff/rules', label: 'Set-up', icon: 'setup', on: pathname.startsWith('/staff/rules') || pathname.startsWith('/staff/templates') || pathname.startsWith('/staff/mail') || pathname.startsWith('/staff/answers') || pathname.startsWith('/staff/terms') || pathname.startsWith('/staff/content') || pathname.startsWith('/staff/feedback') || pathname.startsWith('/staff/notices') },
    { href: '/staff/audit', label: 'Audit log', icon: 'audit', on: pathname.startsWith('/staff/audit') },
  ];

  const adminMobileTabs = [adminNav[0]!, adminNav[1]!, adminNav[2]!, adminNav[3]!, adminNav[4]!];

  return (
    <div className="hb tp" style={{ '--tp-zoom': TEXT_ZOOM[prefs.textSize] } as CSSProperties}>
      <aside className="tp-side hb-harbour">
        <LogoLink reversed width={136} href="/staff/overview" />
        <nav aria-label="Main">
          {adminNav.map((n) => (
            <Link key={n.href} href={n.href} className="tp-nav" aria-current={n.on ? 'page' : undefined}>
              <AdIcon name={n.icon} />
              {n.label}
            </Link>
          ))}
        </nav>

        <Link href="/staff/profile" className="tp-me">
          <Avatar user={me.data} />
          <span>
            <span className="font-medium">{fullName}</span>
            <small>Super admin</small>
          </span>
        </Link>
      </aside>

      <div className="tp-col">
        <PortalTopBar
          user={me.data}
          homeHref="/staff/overview"
          workspaceLabel="Super Admin"
          subtitle="Super admin"
          profileHref="/staff/profile"
          profileLabel="Your profile"
          notificationsHref="/staff/notifications"
          unread={unread}
          extraActions={
            <Link
              href="/staff/search"
              className="tp-bell"
              aria-label="Search"
              aria-current={pathname.startsWith('/staff/search') ? 'page' : undefined}
            >
              <AgIcon name="search" size={20} />
            </Link>
          }
        />

        {!online && (
          <p className="tp-notice tp-offline" role="status">
            <strong>No internet right now.</strong> Reconnect to sync admin changes.
          </p>
        )}
        {[...(status?.pause ? [status.pause] : []), ...(status?.notices ?? [])].map((n) => (
          <p key={n.id} className="tp-notice" role="status">
            <strong>Notice from Hajjly.</strong> {n.text}
          </p>
        ))}

        <main className="tp-area">{children}</main>

        <nav className="tp-tabs" aria-label="Main">
          {adminMobileTabs.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.on ? 'page' : undefined}>
              <AdIcon name={n.icon} size={20} />
              {n.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
