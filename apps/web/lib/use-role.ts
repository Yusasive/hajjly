'use client';

import { useMe } from './session';

/** True for admins. Agents get read-only consoles (TRD 9.2). */
export function useIsAdmin(): boolean {
  return useMe().data?.role === 'ADMIN';
}
