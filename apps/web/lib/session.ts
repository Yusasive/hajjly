'use client';

import type { MeResponse } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { api, ApiClientError } from './api';

export const meQueryKey = ['me'] as const;

/** The signed-in user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return await api<MeResponse>('/me');
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 60_000,
  });
}
