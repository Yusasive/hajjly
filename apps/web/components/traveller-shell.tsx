'use client';

import type { BookingView, NoticeList } from '@hajjly/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { meQueryKey, useMe } from '@/lib/session';
import { NoticeBell } from './notice-bell';
import { BrandWordmark } from './site-header';

const TRAVELLER_PREFIXES = ['/bookings', '/account', '/notifications', '/support'];

export function isTravellerPortalRoute(pathname: string): boolean {
  return TRAVELLER_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function pageTitleFor(pathname: string): string {
  if (pathname === '/bookings') return 'Traveller dashboard';
  if (pathname.endsWith('/documents')) return 'Documents';
  if (pathname.endsWith('/pay')) return 'Payments';
  if (pathname.startsWith('/bookings/')) return 'My journey';
  if (pathname.startsWith('/support')) return 'Support';
  if (pathname.startsWith('/account')) return 'Profile';
  if (pathname.startsWith('/notifications')) return 'Notifications';
  return 'Traveller dashboard';
}

function NavIcon({ kind }: { kind: 'home' | 'route' | 'file' | 'receipt' | 'search' | 'headphones' | 'person' | 'bell' | 'door' | 'menu' }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {kind === 'home' && (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </>
      )}
      {kind === 'route' && (
        <>
          <circle cx="6" cy="19" r="2.5" />
          <circle cx="18" cy="5" r="2.5" />
          <path d="M8.5 19H14a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h5.5" />
        </>
      )}
      {kind === 'file' && (
        <>
          <path d="M6 3h8l4 4v14H6Z" />
          <path d="M14 3v5h5M9 13h6m-6 4h6" />
        </>
      )}
      {kind === 'receipt' && (
        <>
          <path d="M5 3h14v18l-3-2-4 2-4-2-3 2Z" />
          <path d="M9 8h6m-6 4h6m-6 4h3" />
        </>
      )}
      {kind === 'search' && (
        <>
          <circle cx="10.8" cy="10.8" r="6.8" />
          <path d="m16 16 4.5 4.5" />
        </>
      )}
      {kind === 'headphones' && (
        <>
          <path d="M3 14v-2a9 9 0 0 1 18 0v2m0 3v1a4 4 0 0 1-4 4h-3" />
          <rect x="3" y="12" width="4" height="7" rx="2" />
          <rect x="17" y="12" width="4" height="7" rx="2" />
        </>
      )}
      {kind === 'person' && (
        <>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2" />
        </>
      )}
      {kind === 'bell' && (
        <>
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </>
      )}
      {kind === 'door' && (
        <>
          <path d="M5 21V4h12v17m-6-9h.01M3 21h18" />
          <path d="M17 4l3 2v15" />
        </>
      )}
      {kind === 'menu' && <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  );
}

export function TravellerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const [menuOpen, setMenuOpen] = useState(false);

  const isPortal = isTravellerPortalRoute(pathname);
  const isTraveller = me.data?.role === 'TRAVELLER';

  useEffect(() => {
    if (isPortal && !me.isLoading && me.data === null) {
      router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
    }
  }, [isPortal, me.isLoading, me.data, pathname, router]);

  const bookings = useQuery({
    queryKey: ['bookings'],
    queryFn: () => api<BookingView[]>('/bookings'),
    enabled: isPortal && isTraveller,
  });

  const notices = useQuery({
    queryKey: ['notices'],
    queryFn: () => api<NoticeList>('/notifications'),
    enabled: isPortal && !!me.data,
  });

  if (!isPortal) return <>{children}</>;

  // Avoid flashing the portal shell/dashboard before session check or redirect to /auth completes.
  if (me.isLoading || !me.data) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-5 text-sm text-[#5c7267]" aria-busy>
        {me.isLoading ? 'Checking your session…' : 'Redirecting to sign in…'}
      </div>
    );
  }

  const active =
    bookings.data?.find((b) => b.status === 'PAID' || b.status === 'HELD' || b.status === 'PENDING_APPROVAL') ??
    bookings.data?.[0];

  const journeyHref = active ? `/bookings/${active.id}` : '/bookings';
  const docsHref = active ? `/bookings/${active.id}/documents` : '/bookings';
  const payHref = active ? (active.status === 'HELD' ? `/bookings/${active.id}/pay` : `/bookings/${active.id}`) : '/bookings';

  const fullName = [me.data?.firstName, me.data?.lastName].filter(Boolean).join(' ') || me.data?.email || 'Traveller';
  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'TR';

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    queryClient.setQueryData(meQueryKey, null);
    router.replace('/');
  };

  return (
    <div className="tp">
      {menuOpen && <div className="tp-veil" onClick={() => setMenuOpen(false)} aria-hidden="true" />}

      <aside className={`tp-side${menuOpen ? ' tp-open' : ''}`}>
        <div className="tp-side-brand">
          <BrandWordmark href="/" />
        </div>

        <nav aria-label="Traveller" className="flex flex-1 flex-col overflow-y-auto px-3 pb-4">
          <span className="tp-side-label">Discover</span>
          <Link
            href="/bookings"
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink${pathname === '/bookings' ? ' tp-active' : ''}`}
          >
            <NavIcon kind="home" />
            <span>Overview</span>
          </Link>
          <Link
            href="/cohorts"
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink${pathname.startsWith('/cohorts') ? ' tp-active' : ''}`}
          >
            <NavIcon kind="search" />
            <span>Explore cohorts</span>
          </Link>

          <span className="tp-side-label">My pilgrimage</span>
          <Link
            href={journeyHref}
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink justify-between${pathname.startsWith('/bookings/') && !pathname.endsWith('/documents') && !pathname.endsWith('/pay') ? ' tp-active' : ''}`}
          >
            <span className="flex items-center gap-2.5">
              <NavIcon kind="route" />
              <span>My journey</span>
            </span>
            {active && (
              <span className="rounded-full bg-[#eaf6f0] px-2 py-0.5 text-[10px] font-bold text-[#0d6b47]">
                {active.status === 'HELD' ? 'Held' : active.status === 'PAID' ? 'Active' : '1'}
              </span>
            )}
          </Link>
          <Link
            href={docsHref}
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink${pathname.endsWith('/documents') ? ' tp-active' : ''}`}
          >
            <NavIcon kind="file" />
            <span>Documents</span>
          </Link>
          <Link
            href={payHref}
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink${pathname.endsWith('/pay') ? ' tp-active' : ''}`}
          >
            <NavIcon kind="receipt" />
            <span>Payments</span>
          </Link>

          <span className="tp-side-label">Account &amp; help</span>
          <Link
            href="/account"
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink justify-between${pathname.startsWith('/account') ? ' tp-active' : ''}`}
          >
            <span className="flex items-center gap-2.5">
              <NavIcon kind="person" />
              <span>Profile</span>
            </span>
            {!me.data.onboardedAt && (
              <span className="size-2 rounded-full bg-[#c97a00]" title="Profile incomplete" aria-label="Profile incomplete" />
            )}
          </Link>
          <Link
            href="/notifications"
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink justify-between${pathname.startsWith('/notifications') ? ' tp-active' : ''}`}
          >
            <span className="flex items-center gap-2.5">
              <NavIcon kind="bell" />
              <span>Notifications</span>
            </span>
            {!!notices.data?.unread && (
              <span className="rounded-full bg-[#0d6b47] px-2 py-0.5 text-[10px] font-bold text-white">
                {notices.data.unread}
              </span>
            )}
          </Link>
          <Link
            href="/support"
            onClick={() => setMenuOpen(false)}
            className={`tp-navlink${pathname.startsWith('/support') ? ' tp-active' : ''}`}
          >
            <NavIcon kind="headphones" />
            <span>Support</span>
          </Link>
        </nav>

        <div className="tp-side-bottom">
          <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-[#e6ede8] bg-[#f7faf8] px-3 py-2.5">
            <span className="inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0d6b47] text-xs font-bold text-white">
              {me.data.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={me.data.avatarUrl} alt={fullName} className="size-full object-cover" />
              ) : (
                initials
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[#11241c]">{fullName}</p>
              <p className="truncate text-[11px] text-[#52645d]">{me.data.email ?? me.data.phone ?? 'Traveller'}</p>
            </div>
          </div>
          <button type="button" onClick={logout} className="tp-navlink w-full text-left">
            <NavIcon kind="door" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="tp-shell">
        <header className="tp-bar">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
            className="tp-mobile-btn"
          >
            <NavIcon kind="menu" />
          </button>
          <strong className="text-[15px] text-[#153a30]">{pageTitleFor(pathname)}</strong>

          <div className="tp-bar-right">
            <NoticeBell />
            <Link href="/account" className="flex items-center gap-3">
              <span className="tp-avatar overflow-hidden">
                {me.data.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={me.data.avatarUrl} alt={fullName} className="size-full object-cover" />
                ) : (
                  initials
                )}
              </span>
              <span className="tp-wide-only leading-tight">
                <strong className="block text-sm text-[#153a30]">{fullName}</strong>
                <small className="block text-xs text-[#64766f]">Traveller</small>
              </span>
            </Link>
          </div>
        </header>

        <div className="tp-area">{children}</div>
      </div>
    </div>
  );
}
