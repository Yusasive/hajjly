'use client';

import type { BookingView } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { formatDate, money } from '@/lib/format';
import { useMe } from '@/lib/session';

export default function BookingsPage() {
  const router = useRouter();
  const me = useMe();
  const bookings = useQuery({ queryKey: ['bookings'], queryFn: () => api<BookingView[]>('/bookings'), enabled: me.data?.role === 'TRAVELLER' });

  useEffect(() => {
    if (me.data === null) router.replace('/auth?next=/bookings');
  }, [me.data, router]);

  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-3xl font-semibold">My bookings</h1>
      {bookings.data?.length === 0 && (
        <p className="mt-6 rounded-2xl bg-white p-6 text-ink/70 ring-1 ring-ink/10">
          No bookings yet. <Link href="/cohorts" className="font-medium text-pine underline">Find a cohort</Link>
        </p>
      )}
      <ul className="mt-6 flex flex-col gap-4">
        {bookings.data?.map((b) => (
          <li key={b.id}>
            <Link href={`/bookings/${b.id}`} className="flex flex-col gap-2 rounded-2xl bg-white p-5 ring-1 ring-ink/10 hover:ring-pine/40">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">{b.cohort.title}</span>
                <StatusBadge status={b.status === 'PENDING_APPROVAL' ? (b.application?.status === 'WAITLISTED' ? 'WAITLISTED' : 'PENDING') : b.status} />
              </div>
              <span className="text-sm text-ink/60">{b.reference} · departs {formatDate(b.cohort.departureDate)} · {money(b.price.total)}</span>
              <span className="text-sm text-ink/80">{b.nextAction}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
