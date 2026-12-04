import type { MeResponse } from '@hajjly/shared';

/** Where each role lands after signing in. */
export function homeFor(user: MeResponse, needsOnboarding = false): string {
  if (user.role === 'OPERATOR') return '/operator';
  if (user.role === 'AGENT' || user.role === 'ADMIN') return '/staff/cohorts';
  return needsOnboarding ? '/onboarding' : '/account';
}
