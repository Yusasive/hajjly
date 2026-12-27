'use client';

import type { NoticeList, OperatorHomeView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { OpIcon, type OpIconName } from '@/components/operator/ui';
import { PortalTopBar } from '@/components/portal-top-bar';
import { Avatar } from '@/components/traveller/avatar';
import { api } from '@/lib/api';
import { useOnline, useSiteStatus } from '@/lib/care';
import { T, TEXT_ZOOM, usePrefs } from '@/lib/prefs';
import { useMe } from '@/lib/session';

interface NavItem {
  href: string;
  label: string;
  short?: string;
  icon: OpIconName;
  on: boolean;
}

export default function OperatorLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const prefs = usePrefs();
  const online = useOnline();
  const isOperator = me.data?.role === 'OPERATOR';

  const homeQuery = useQuery({
    queryKey: ['operator', 'home'],
    queryFn: () => api<OperatorHomeView>('/operator/home'),
    enabled: isOperator,
  });

  const noticesQuery = useQuery({
    queryKey: ['notices'],
    queryFn: () => api<NoticeList>('/notifications'),
    enabled: isOperator,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const status = useSiteStatus(isOperator).data;

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
  }, [me.data, pathname, router]);

  if (me.isLoading || !me.data) {
    return (
      <div className="hb mx-auto flex min-h-[60vh] items-center justify-center px-5" aria-busy="true">
        Loading operator workspace…
      </div>
    );
  }

  if (!isOperator) {
    return (
      <div className="mx-auto max-w-xl px-5 py-12">
        <Notice tone="error">This workspace is restricted to licensed Hajjly operator accounts.</Notice>
      </div>
    );
  }

  const isOnboardingPage = pathname === '/operator/welcome';
  const fullName = [me.data.firstName, me.data.lastName].filter(Boolean).join(' ') || me.data.email || 'Operator';
  const businessName = homeQuery.data?.operator.name ?? 'Operator account';
  const unread = noticesQuery.data?.unread ?? 0;

  const fullNav: NavItem[] = [
    { href: '/operator/overview', label: 'Home', icon: 'home', on: pathname === '/operator' || pathname === '/operator/overview' || pathname === '/operator/welcome' },
    { href: '/operator/departures', label: 'Departures', icon: 'departures', on: pathname.startsWith('/operator/departures') || pathname.startsWith('/operator/packages') || pathname.startsWith('/operator/cohorts') },
    { href: '/operator/travellers', label: 'Travellers', icon: 'travellers', on: pathname === '/operator/travellers' || pathname.startsWith('/operator/bookings') },
    { href: '/operator/payouts', label: 'Payouts', icon: 'payouts', on: pathname.startsWith('/operator/payouts') },
    { href: '/operator/business', label: 'Business', icon: 'business', on: pathname.startsWith('/operator/business') },
    { href: '/operator/messages', label: 'Messages', icon: 'messages', on: pathname.startsWith('/operator/messages') },
  ];

  const navItems: NavItem[] = isOnboardingPage
    ? [
        { href: '/operator/welcome', label: 'Home', icon: 'home', on: true },
        { href: '/operator/business', label: 'Business', icon: 'business', on: false },
        { href: '/operator/messages', label: 'Messages', icon: 'messages', on: false },
      ]
    : fullNav;

  const mobileTabs = navItems.slice(0, 4);

  return (
    <div className="hb tp" style={{ '--tp-zoom': TEXT_ZOOM[prefs.textSize] } as CSSProperties}>
      <aside className="tp-side hb-harbour">
        <LogoLink reversed width={136} href="/operator/overview" />
        <nav aria-label="Main">
          {navItems.map((n) => (
            <Link key={n.href} href={n.href} className="tp-nav" aria-current={n.on ? 'page' : undefined}>
              <OpIcon name={n.icon} />
              <T>{n.label}</T>
            </Link>
          ))}
        </nav>

        <Link href="/operator/business" className="tp-me">
          <Avatar user={me.data} />
          <span>
            <span className="font-semibold">{fullName}</span>
            <small>{businessName}</small>
          </span>
        </Link>
      </aside>

      <div className="tp-col">
        <PortalTopBar
          user={me.data}
          homeHref="/operator/overview"
          workspaceLabel={businessName}
          subtitle="Operator"
          profileHref="/operator/business"
          profileLabel="Business & profile"
          notificationsHref="/operator/notifications"
          unread={unread}
          extraActions={
            <Link href="/operator/messages" className="tp-bell md:hidden" aria-label="Messages">
              <OpIcon name="messages" size={22} />
            </Link>
          }
        />

        {!online && (
          <p className="tp-notice tp-offline" role="status">
            <strong>No internet right now.</strong> Keep going — trip-day headcounts and urgent requests are saved on this device and sent when you’re back online.
          </p>
        )}
        {[...(status?.pause ? [status.pause] : []), ...(status?.notices ?? [])].map((n) => (
          <p key={n.id} className="tp-notice" role="status">
            <strong>Notice from Hajjly.</strong> {n.text}
          </p>
        ))}

        <div className="tp-area">{children}</div>

        <nav className="tp-tabs" aria-label="Main">
          {mobileTabs.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.on ? 'page' : undefined}>
              <OpIcon name={n.icon} size={22} />
              <T>{n.short ?? n.label}</T>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
