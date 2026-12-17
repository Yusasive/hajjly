'use client';

import { Button, Card } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AccountSecurity } from '@/components/account-security';
import { NotificationSettings } from '@/components/notification-settings';
import { api } from '@/lib/api';
import { homeFor } from '@/lib/routing';
import { meQueryKey, useMe } from '@/lib/session';

/** Signed-in traveller's account: profile, sign out and notification settings. */
export default function AccountPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();

  useEffect(() => {
    if (me.data === null) router.replace('/auth');
    else if (me.data && me.data.role !== 'TRAVELLER') router.replace(homeFor(me.data));
    else if (me.data && !me.data.onboardedAt) router.replace('/onboarding');
  }, [me.data, router]);

  if (!me.data) return <div className="mx-auto max-w-xl px-5 py-12" aria-busy>Loading…</div>;

  const signOut = async () => {
    await api('/auth/logout', { method: 'POST' });
    queryClient.setQueryData(meQueryKey, null);
    router.replace('/');
  };

  return (
    <div className="mx-auto max-w-xl px-5 py-12">
      <Card className="flex flex-col gap-6">
        <div>
          <p className="text-sm text-ink/60">Assalamu alaikum,</p>
          <h1 className="text-3xl font-semibold">{me.data.firstName}</h1>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink/60">Phone</dt>
          <dd>{me.data.phone ?? '—'}</dd>
          <dt className="text-ink/60">Email</dt>
          <dd>{me.data.email ?? '—'}</dd>
          <dt className="text-ink/60">City</dt>
          <dd>{me.data.city ?? '—'}</dd>
        </dl>
        <div className="grid gap-3 sm:grid-cols-2">
          <a href="/bookings" className="rounded-xl bg-sand-100 p-4 text-sm font-medium text-pine hover:bg-sand-200">My bookings →</a>
          <a href="/cohorts" className="rounded-xl bg-sand-100 p-4 text-sm font-medium text-pine hover:bg-sand-200">Browse cohorts →</a>
        </div>
        <Button variant="secondary" onClick={signOut}>
          Sign out
        </Button>
      </Card>
      <div className="mt-6">
        <NotificationSettings />
      </div>
      <AccountSecurity />
    </div>
  );
}

