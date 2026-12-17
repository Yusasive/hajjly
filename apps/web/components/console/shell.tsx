'use client';

import type { MeResponse } from '@hajjly/shared';
import { cn } from '@hajjly/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { homeFor } from '@/lib/routing';
import { useMe } from '@/lib/session';

type Role = MeResponse['role'];

/** Redirects anyone without one of these roles. Pages under it can assume `me` is set. */
export function ConsoleShell({ roles, title, nav, children }: { roles: Role[]; title: string; nav: { href: string; label: string; roles?: Role[] }[]; children: (me: MeResponse) => ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (me.data === null) router.replace('/auth');
    else if (me.data && !roles.includes(me.data.role)) router.replace(homeFor(me.data));
  }, [me.data, roles, router]);

  if (!me.data || !roles.includes(me.data.role)) return <div className="mx-auto max-w-6xl px-5 py-12" aria-busy>Loading…</div>;

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-5 py-8 md:grid-cols-[200px_1fr]">
      <nav aria-label={title} className="flex flex-row gap-1 overflow-x-auto md:flex-col">
        <p className="mb-2 hidden text-xs font-semibold uppercase tracking-widest text-ink/50 md:block">{title}</p>
        {nav
          .filter((n) => !n.roles || n.roles.includes(me.data!.role))
          .map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn('whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium', pathname.startsWith(n.href) ? 'bg-pine text-sand-50' : 'text-ink/70 hover:bg-sand-100')}
            >
              {n.label}
            </Link>
          ))}
      </nav>
      <section className="min-w-0">{children(me.data)}</section>
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="font-sans text-2xl font-bold tracking-tight text-[#153a30] sm:text-[30px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-[#60736f]">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-[15px] border border-[#dfe8e4] bg-white shadow-[0_2px_6px_rgba(17,62,46,0.03)]">
      <table className="w-full text-left text-[13px]">
        <thead className="border-b border-[#ecf0ed] bg-[#f5f8f7] text-xs font-semibold text-[#536962]">
          <tr>{head.map((h) => <th key={h} className="px-4 py-3.5 font-semibold whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[#ecf0ed]">{children}</tbody>
      </table>
      {empty && <p className="p-6 text-center text-sm text-[#60736f]">Nothing here yet.</p>}
    </div>
  );
}

export const linkButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#07644e] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#034b3a]';
