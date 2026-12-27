'use client';

import { DEFAULT_PREFERENCES, type Language, type MeResponse, type Preferences } from '@hajjly/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { api, ApiClientError } from './api';
import { meQueryKey, useMe } from './session';
import { toast } from './toast';

const LOAD = { ha: () => import('./i18n/ha'), yo: () => import('./i18n/yo'), ig: () => import('./i18n/ig') } as const;
export const TEXT_ZOOM = { NORMAL: 1, LARGE: 1.12, LARGEST: 1.25 } as const;

/** How this traveller likes the dashboard to look and read. Kept on their account. */
export const usePrefs = (): Preferences => useMe().data?.preferences ?? DEFAULT_PREFERENCES;

/** Applies a choice at once, then saves it. If it did not save, the old choice comes back. */
export function useSetPrefs() {
  const prefs = usePrefs();
  const queryClient = useQueryClient();
  const latest = useRef(0);
  return async (change: Partial<Preferences>) => {
    const before = queryClient.getQueryData<MeResponse>(meQueryKey);
    if (!before) return;
    const preferences = { ...prefs, ...change };
    const turn = ++latest.current;
    queryClient.setQueryData(meQueryKey, { ...before, preferences });
    try {
      const saved = await api<MeResponse>('/me/preferences', { method: 'PUT', body: preferences });
      if (turn === latest.current) queryClient.setQueryData(meQueryKey, saved);
    } catch (err) {
      if (turn === latest.current) queryClient.setQueryData(meQueryKey, before);
      toast.error(err instanceof ApiClientError ? err.message : 'We couldn’t save that. Try again.');
    }
  };
}

function useWords(language: Language) {
  return useQuery({ queryKey: ['words', language], queryFn: async () => (await LOAD[language as keyof typeof LOAD]()).default, enabled: language !== 'en', staleTime: Infinity, gcTime: Infinity }).data;
}

/** Menu and heading text in the traveller's language, or in English where we have no translation. */
export function T({ children }: { children: string }) {
  const { language } = usePrefs();
  const text = useWords(language)?.[children];
  return text ? <span lang={language}>{text}</span> : <>{children}</>;
}
