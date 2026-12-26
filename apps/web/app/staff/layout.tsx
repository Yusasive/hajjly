'use client';

import { Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { api } from '@/lib/api';
import { meQueryKey, useMe } from '@/lib/session';

type StaffIconKind =
  | 'home'
  | 'file'
  | 'shield'
  | 'headphones'
  | 'users'
  | 'package'
  | 'receipt'
  | 'check'
  | 'settings'
  | 'search'
  | 'door'
  | 'menu';

function StaffIcon({ kind }: { kind: StaffIconKind }) {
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
      {kind === 'file' && (
        <>
          <path d="M6 3h8l4 4v14H6Z" />
          <path d="M14 3v5h5M9 13h6m-6 4h6" />
        </>
      )}
      {kind === 'shield' && (
        <>
          <path d="m12 22-1.3-.8C6.5 18.6 4 15.3 4 11V5l8-3 8 3v6c0 4.3-2.5 7.6-6.7 10.2Z" />
          <path d="m9 12 2 2 4-4" />
        </>
      )}
      {kind === 'headphones' && (
        <>
          <path d="M3 14v-2a9 9 0 0 1 18 0v2m0 3v1a4 4 0 0 1-4 4h-3" />
          <rect x="3" y="12" width="4" height="7" rx="2" />
          <rect x="17" y="12" width="4" height="7" rx="2" />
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
      {kind === 'receipt' && (
        <>
          <path d="M5 3h14v18l-3-2-4 2-4-2-3 2Z" />
          <path d="M9 8h6m-6 4h6m-6 4h3" />
        </>
      )}
      {kind === 'check' && <path d="m5 12 4 4L19 6" />}
      {kind === 'settings' && (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </>
      )}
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

export default function StaffLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const [menuOpen, setMenuOpen] = useState(false);

  const isStaff = me.data?.role === 'AGENT' || me.data?.role === 'ADMIN';
  const isAdmin = me.data?.role === 'ADMIN';

  useEffect(() => {
    if (me.data === null) router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
  }, [me.data, pathname, router]);

  if (me.isLoading || !me.data) {
    return (
      <div className="op flex items-center justify-center p-12">
        <p className="op-mut" aria-busy>
          Loading staff workspace…
        </p>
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
  const initials =
    fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'ST';

  const navLink = (href: string, label: string, icon: StaffIconKind) => {
    const active = pathname === href || (href !== '/staff/overview' && pathname.startsWith(`${href}/`));
    return (
      <Link key={href} href={href} onClick={() => setMenuOpen(false)} className={`op-navlink${active ? ' op-on' : ''}`}>
        <StaffIcon kind={icon} />
        {label}
      </Link>
    );
  };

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

        <nav aria-label={isAdmin ? 'Super Admin' : 'Staff'}>
          {isAdmin ? (
            <>
              <span className="op-side-label">Platform</span>
              {navLink('/staff/overview', 'Overview', 'home')}
              {navLink('/staff/batches', 'Batches', 'receipt')}
              {navLink('/staff/cohorts', 'Cohorts', 'users')}
              {navLink('/staff/applications', 'Applications', 'file')}
              {navLink('/staff/queue', 'Document queue', 'shield')}

              <span className="op-side-label">Partners &amp; team</span>
              {navLink('/staff/operators', 'Operators', 'users')}
              {navLink('/staff/packages', 'Packages', 'package')}
              {navLink('/staff/team', 'Agents & team', 'users')}

              <span className="op-side-label">Finance</span>
              {navLink('/staff/refunds', 'Refunds', 'receipt')}
              {navLink('/staff/time-requests', 'More time', 'receipt')}
              {navLink('/staff/reconciliation', 'Reconciliation', 'check')}

              <span className="op-side-label">Operations</span>
              {navLink('/staff/support', 'Support inbox', 'headphones')}
              {navLink('/staff/feedback', 'Trip feedback', 'file')}
              {navLink('/staff/templates', 'Templates', 'settings')}
            </>
          ) : (
            <>
              <span className="op-side-label">Case management</span>
              {navLink('/staff/overview', 'Overview', 'home')}
              {navLink('/staff/applications', 'Applications', 'file')}
              {navLink('/staff/queue', 'Document queue', 'shield')}
              {navLink('/staff/time-requests', 'More time', 'receipt')}
              {navLink('/staff/support', 'Support inbox', 'headphones')}
              {navLink('/staff/feedback', 'Trip feedback', 'file')}

              <span className="op-side-label">Coordination</span>
              {navLink('/staff/batches', 'Batches', 'receipt')}
              {navLink('/staff/cohorts', 'Cohorts', 'users')}
              {navLink('/staff/operators', 'Operators', 'users')}
              {navLink('/staff/packages', 'Packages', 'package')}
              {navLink('/staff/refunds', 'Refunds', 'receipt')}
              {navLink('/staff/reconciliation', 'Reconciliation', 'check')}
            </>
          )}
        </nav>

        <div className="op-side-bottom">
          <Link href="/cohorts" onClick={() => setMenuOpen(false)} className="op-navlink">
            <StaffIcon kind="search" />
            Public cohorts
          </Link>
          <button type="button" onClick={logout} className="op-navlink">
            <StaffIcon kind="door" />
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
              <StaffIcon kind="menu" />
            </button>
            <strong className="text-[15px] text-[#153a30]">{isAdmin ? 'Super Admin' : 'Agent workspace'}</strong>
          </div>

          <div className="op-line">
            {isAdmin && (
              <Link href="/" className="op-bare op-hide">
                Landing page
              </Link>
            )}
            <span className={`op-badge ${isAdmin ? '' : 'op-badge-gold'}`}>{isAdmin ? 'Super Admin' : 'Agent'}</span>
            <span className="op-hide text-sm font-medium text-[#18352f]">{fullName}</span>
            <span className="op-circle op-person">{initials}</span>
          </div>
        </header>

        <div className="op-work">{children}</div>
      </div>
    </div>
  );
}
