'use client';

import type { NoticeList } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useHelpSender, useOnline, useSiteStatus } from '@/lib/care';
import { forgetTrip } from '@/lib/offline';
import { T, TEXT_ZOOM, usePrefs } from '@/lib/prefs';
import { homeFor } from '@/lib/routing';
import { useMe } from '@/lib/session';
import { pickBooking, useBookings, wasPaid } from '@/lib/traveller';
import { LogoLink } from './brand/logo';
import { PortalTopBar } from './portal-top-bar';
import { Avatar } from './traveller/avatar';
import { Icon, type IconName } from './traveller/ui';

const TRAVELLER_PREFIXES = ['/bookings', '/account', '/notifications', '/support', '/payments', '/documents'];

export function isTravellerPortalRoute(pathname: string): boolean {
  return TRAVELLER_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Everything outside the traveller, operator and staff portals gets the public header. */
export function isPublicRoute(pathname: string): boolean {
  return !isTravellerPortalRoute(pathname) && !/^\/(operator|staff)(\/|$)/.test(pathname);
}

interface NavItem { href: string; label: string; short?: string; icon: IconName; on: boolean }

export function TravellerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const isPortal = isTravellerPortalRoute(pathname);
  const user = me.data;
  const isTraveller = user?.role === 'TRAVELLER';
  // Staff and operators only come here to read their notifications.
  const allowed = !!user && (isTraveller || pathname === '/notifications');

  useEffect(() => {
    if (!isPortal || me.isLoading) return;
    if (user === null) void forgetTrip();
    if (user === null) router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
    else if (user && !allowed) router.replace(homeFor(user));
  }, [isPortal, me.isLoading, user, allowed, pathname, router]);

  const prefs = usePrefs();
  const bookings = useBookings(isPortal && isTraveller);
  const status = useSiteStatus(isPortal && isTraveller).data;
  const online = useOnline();
  useHelpSender(isPortal && isTraveller);
  const notices = useQuery({ queryKey: ['notices'], queryFn: () => api<NoticeList>('/notifications'), enabled: isPortal && !!user, refetchInterval: 30_000, refetchOnWindowFocus: true });

  if (!isPortal) return <>{children}</>;

  // Nothing of the dashboard shows until we know who is signed in.
  if (!user || !allowed) {
    return (
      <div className="hb mx-auto flex min-h-[60vh] items-center justify-center px-5" aria-busy="true">
        {me.isLoading ? 'Checking your session…' : me.isError ? 'We couldn’t reach Hajjly. Check your connection and refresh.' : 'Redirecting…'}
      </div>
    );
  }

  const urlId = pathname.match(/^\/bookings\/([^/]+)/)?.[1];
  // The menu follows their own seat, unless they opened one they look after.
  const booking = bookings.data?.find((b) => b.id === urlId) ?? pickBooking((bookings.data ?? []).filter((b) => !b.movedToId && b.traveller.mine));
  const base = booking && `/bookings/${booking.id}`;
  const home: NavItem = { href: homeFor(user), label: 'Home', icon: 'home', on: pathname === '/bookings' };
  const items: NavItem[] = [home];
  if (booking && (booking.status === 'PAID' || wasPaid(booking))) {
    items.push({ href: `${base}/pay`, label: 'Payments', icon: 'payments', on: pathname.startsWith(`${base}/pay`) || pathname === `${base}/time` });
    if (booking.status === 'PAID') {
      items.push({ href: `${base}/documents`, label: 'Documents', icon: 'documents', on: pathname === `${base}/documents` });
      items.push({ href: base!, label: 'My trip', short: 'Trip', icon: 'trip', on: !!base && pathname.startsWith(base) && !/\/(pay|time|documents)/.test(pathname.slice(base.length)) });
    }
  } else if (isTraveller) {
    // Nothing to pay or send yet: these say what will be here, and when.
    items.push({ href: '/payments', label: 'Payments', icon: 'payments', on: pathname === '/payments' }, { href: '/documents', label: 'Documents', icon: 'documents', on: pathname === '/documents' });
    if (urlId) home.on = true; // before a seat is paid, its page is part of Home
  }
  if (isTraveller) items.push({ href: '/support', label: 'Messages', icon: 'messages', on: pathname.startsWith('/support') });

  const unread = notices.data?.unread ?? 0;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || 'Traveller';

  return (
    <div className="hb tp" style={{ '--tp-zoom': TEXT_ZOOM[prefs.textSize] } as CSSProperties}>
      <aside className="tp-side hb-harbour">
        <LogoLink reversed width={136} />
        <nav aria-label="Dashboard">
          {items.map((n) => (
            <Link key={n.label} href={n.href} className="tp-nav" aria-current={n.on ? 'page' : undefined}>
              <Icon name={n.icon} />
              <T>{n.label}</T>
            </Link>
          ))}
        </nav>
        {isTraveller && (
          <Link href="/account" className="tp-me">
            <Avatar user={user} />
            <span>
              <span className="font-semibold">{name}</span>
              <small><T>Your profile</T></small>
            </span>
          </Link>
        )}
      </aside>

      <div className="tp-col">
        <PortalTopBar
          user={user}
          homeHref={homeFor(user)}
          workspaceLabel="Traveller"
          subtitle="Traveller"
          profileHref={isTraveller ? '/account' : homeFor(user)}
          profileLabel="Your profile"
          notificationsHref="/notifications"
          unread={unread}
        />
        {isTraveller && !online && <p className="tp-notice tp-offline" role="status"><strong>You’re offline.</strong> You can still read your trip, travel pack and Umrah guide if you saved them. Payments and messages need the internet.</p>}
        {[...(status?.pause ? [status.pause] : []), ...(status?.notices ?? [])].map((n) => <p key={n.id} className="tp-notice" role="status"><strong>Notice from Hajjly.</strong> {n.text}</p>)}
        <div className="tp-area">{children}</div>
        <nav className="tp-tabs" aria-label="Dashboard">
          {items.map((n) => (
            <Link key={n.label} href={n.href} aria-current={n.on ? 'page' : undefined}>
              <Icon name={n.icon} size={24} />
              <T>{n.short ?? n.label}</T>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
