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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink/60">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-ink/10 bg-sand-50 text-xs uppercase tracking-wider text-ink/60">
          <tr>{head.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-ink/10">{children}</tbody>
      </table>
      {empty && <p className="p-6 text-center text-ink/60">Nothing here yet.</p>}
    </div>
  );
}

export const linkButton = 'inline-flex min-h-11 items-center rounded-xl bg-pine px-4 text-sm font-medium text-sand-50 hover:bg-pine-700';
