'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { NoticeBell } from './notice-bell';
import { isTravellerPortalRoute } from './traveller-shell';

const PUBLIC_MARKETING_ROUTES = new Set(['/', '/how-it-works', '/why-hajjly', '/faq']);

const MARKETING_LINKS = [
  { href: '/cohorts', label: 'Explore cohorts' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/why-hajjly', label: 'Why Hajjly' },
  { href: '/faq', label: 'FAQ' },
] as const;

export function BrandWordmark({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="hj-brand" aria-label="Hajjly home">
      <span className="hj-brand-mark" aria-hidden="true">
        <span />
      </span>
      <span>
        hajjly<span className="hj-brand-dot">.</span>
      </span>
    </Link>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const isMarketing = PUBLIC_MARKETING_ROUTES.has(pathname);
  const [menuOpen, setMenuOpen] = useState(false);

  if (
    isTravellerPortalRoute(pathname) ||
    pathname === '/auth' ||
    pathname.startsWith('/auth/') ||
    pathname === '/operator' ||
    pathname.startsWith('/operator/') ||
    pathname === '/staff' ||
    pathname.startsWith('/staff/')
  ) {
    return null;
  }

  if (isMarketing) {
    return (
      <header className="sticky top-0 z-50 border-b border-[#e7e9e3] bg-white">
        <div className="mx-auto flex h-[78px] w-[min(1240px,calc(100%-32px))] items-center justify-between gap-4 sm:w-[min(1240px,calc(100%-64px))] lg:w-[min(1240px,calc(100%-104px))]">
          <BrandWordmark href="/" />

          <nav
            id="primary-nav"
            aria-label="Primary"
            className={`${
              menuOpen
                ? 'absolute inset-x-0 top-[78px] flex flex-col border-b border-[#e1e7de] bg-white px-6 py-4 shadow-md'
                : 'hidden'
            } items-stretch gap-1 text-sm text-[#394b43] md:static md:flex md:flex-row md:items-center md:gap-7 md:border-0 md:bg-transparent md:p-0 md:shadow-none`}
          >
            {MARKETING_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={`whitespace-nowrap py-2 transition-colors hover:text-[#9c7c46] md:py-0 ${active ? 'font-bold text-[#18483a]' : ''}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-4 whitespace-nowrap md:ml-0">
            <Link href="/auth" className="text-[15px] font-bold text-[#18483a] transition-colors hover:text-[#9c7c46]">
              Sign in
            </Link>
            <Link
              href="/cohorts"
              className="hidden min-h-[42px] items-center justify-center rounded-lg border border-[#18483a] bg-[#18483a] px-[17px] py-[10px] text-sm font-bold text-white transition hover:-translate-y-px hover:border-[#0d3226] hover:bg-[#0d3226] sm:inline-flex"
            >
              Find your cohort
            </Link>
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-controls="primary-nav"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMenuOpen((o) => !o)}
              className="flex h-[39px] w-[37px] flex-col items-center justify-center gap-[5px] rounded-md border border-[#e1e7de] bg-white p-2 md:hidden"
            >
              <span className="h-[2px] w-[19px] rounded-sm bg-[#18483a]" />
              <span className="h-[2px] w-[19px] rounded-sm bg-[#18483a]" />
              <span className="h-[2px] w-[19px] rounded-sm bg-[#18483a]" />
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="border-b border-ink/10 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
        <BrandWordmark href="/" />
        <nav aria-label="Primary" className="flex items-center gap-5 text-sm font-medium text-ink/70">
          <Link href="/cohorts" className="hover:text-ink">
            Cohorts
          </Link>
          <Link href="/bookings" className="hover:text-ink">
            Bookings
          </Link>
          <Link href="/support" className="hover:text-ink">
            Help
          </Link>
          <Link href="/account" className="hover:text-ink">
            Account
          </Link>
          <NoticeBell />
        </nav>
      </div>
    </header>
  );
}
