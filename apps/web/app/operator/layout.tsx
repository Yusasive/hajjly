'use client';

import type { CohortAdminView } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { api } from '@/lib/api';
import { meQueryKey, useMe } from '@/lib/session';

function OpIcon({ kind }: { kind: 'home' | 'users' | 'package' | 'plus' | 'search' | 'door' | 'menu' }) {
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
      {kind === 'users' && (
        <>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87" />
          <circle cx="9" cy="7" r="4" />
          <path d="M16 3.2a4 4 0 0 1 0 7.6" />
        </>
      )}
      {kind === 'package' && (
        <>
          <path d="M12 2 3 7v10l9 5 9-5V7l-9-5Z" />
          <path d="m3 7 9 5 9-5M12 22V12" />
        </>
      )}
      {kind === 'plus' && <path d="M12 5v14M5 12h14" />}
      {kind === 'search' && (
        <>
          <circle cx="10.8" cy="10.8" r="6.8" />
          <path d="m16 16 4.5 4.5" />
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

export default function OperatorLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const [menuOpen, setMenuOpen] = useState(false);

  const isOperator = me.data?.role === 'OPERATOR';

  const cohorts = useQuery({
    queryKey: ['operator', 'cohorts'],
    queryFn: () => api<CohortAdminView[]>('/operator/cohorts'),
    enabled: isOperator,
  });

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
  }, [me.data, pathname, router]);

  if (me.isLoading || !me.data) {
    return (
      <div className="op flex items-center justify-center p-12">
        <p className="op-mut" aria-busy>
          Loading operator workspace…
        </p>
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

  const fullName = [me.data.firstName, me.data.lastName].filter(Boolean).join(' ') || me.data.email || 'Operator';
  const initials =
    fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'OP';

  const firstCohort = cohorts.data?.[0];

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    queryClient.setQueryData(meQueryKey, null);
    router.replace('/');
  };

  return (
    <div className="op">
      <div className={`op-shade${menuOpen ? ' op-open' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden="true" />

      <aside className={`op-side${menuOpen ? ' op-open' : ''}`}>
        <div className="op-side-brand">
          <LogoLink width={128} />
        </div>

        <nav aria-label="Operator">
          <span className="op-side-label">Operations</span>
          <Link
            href="/operator/overview"
            onClick={() => setMenuOpen(false)}
            className={`op-navlink${pathname === '/operator' || pathname === '/operator/overview' ? ' op-on' : ''}`}
          >
            <OpIcon kind="home" />
            Overview
          </Link>
          {firstCohort && (
            <Link
              href={`/operator/cohorts/${firstCohort.id}`}
              onClick={() => setMenuOpen(false)}
              className={`op-navlink${pathname.startsWith('/operator/cohorts/') && pathname !== '/operator/cohorts/new' ? ' op-on' : ''}`}
            >
              <OpIcon kind="users" />
              Manifest &amp; travellers
            </Link>
          )}
          <Link
            href="/operator/cohorts/new"
            onClick={() => setMenuOpen(false)}
            className={`op-navlink${pathname === '/operator/cohorts/new' ? ' op-on' : ''}`}
          >
            <OpIcon kind="plus" />
            Propose departure
          </Link>

          <span className="op-side-label">Management</span>
          <Link
            href="/operator/packages"
            onClick={() => setMenuOpen(false)}
            className={`op-navlink${pathname.startsWith('/operator/packages') ? ' op-on' : ''}`}
          >
            <OpIcon kind="package" />
            Packages
          </Link>
        </nav>

        <div className="op-side-bottom">
          <Link href="/cohorts" onClick={() => setMenuOpen(false)} className="op-navlink">
            <OpIcon kind="search" />
            Public cohorts
          </Link>
          <button type="button" onClick={logout} className="op-navlink">
            <OpIcon kind="door" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="op-base">
        <header className="op-top">
          <div className="op-line">
            <button
              type="button"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              className="op-menu-btn"
            >
              <OpIcon kind="menu" />
            </button>
            <strong className="text-[15px] text-[#153a30]">Operator workspace</strong>
          </div>

          <div className="op-line">
            <span className="op-badge op-badge-gold">Licensed operator</span>
            <span className="op-hide text-sm font-medium text-[#18352f]">{fullName}</span>
            <span className="op-circle op-person">{initials}</span>
          </div>
        </header>

        <div className="op-work">{children}</div>
      </div>
    </div>
  );
}
