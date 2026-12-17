import type { MeResponse } from '@hajjly/shared';

/** Only same-site relative paths, so ?next= cannot send people to another site. */
export function safeNext(next: string | null | undefined): string | null {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : null;
}

/** Where each role lands after signing in. Travellers return to `next` (e.g. the cohort they were reserving). */
export function homeFor(user: MeResponse, needsOnboarding = false, next?: string | null): string {
  if (user.role === 'OPERATOR') return '/operator';
  if (user.role === 'AGENT' || user.role === 'ADMIN') return '/staff/overview';
  const target = safeNext(next);
  if (needsOnboarding) return target ? `/onboarding?next=${encodeURIComponent(target)}` : '/onboarding';
  return target ?? '/bookings';
}
