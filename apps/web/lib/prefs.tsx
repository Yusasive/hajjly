'use client';

import { DEFAULT_PREFERENCES, type Language, type Preferences } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { useMe } from './session';

const LOAD = { ha: () => import('./i18n/ha'), yo: () => import('./i18n/yo'), ig: () => import('./i18n/ig') } as const;
export const TEXT_ZOOM = { NORMAL: 1, LARGE: 1.12, LARGEST: 1.25 } as const;

/** How this traveller likes the dashboard to look and read. Kept on their account. */
export const usePrefs = (): Preferences => useMe().data?.preferences ?? DEFAULT_PREFERENCES;

function useWords(language: Language) {
  return useQuery({ queryKey: ['words', language], queryFn: async () => (await LOAD[language as keyof typeof LOAD]()).default, enabled: language !== 'en', staleTime: Infinity, gcTime: Infinity }).data;
}

/** Menu and heading text in the traveller's language, or in English where we have no translation. */
export function T({ children }: { children: string }) {
  const { language } = usePrefs();
  const text = useWords(language)?.[children];
  return text ? <span lang={language}>{text}</span> : <>{children}</>;
}
