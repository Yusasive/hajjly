'use client';

import { useSyncExternalStore } from 'react';

export interface Toast {
  id: number;
  tone: 'success' | 'error';
  text: string;
}

let current: Toast | null = null;
let lastId = 0;
const listeners = new Set<() => void>();
const set = (next: Toast | null) => {
  current = next;
  listeners.forEach((l) => l());
};
const show = (tone: Toast['tone'], text?: string) => {
  if (text) set({ id: ++lastId, tone, text });
};

/**
 * The answer to something a person just did. One shows at a time, so a new answer replaces the
 * old one. Messages about one field, or a page that did not load, belong on the page instead.
 */
export const toast = {
  success: (text: string) => show('success', text),
  /** Does nothing without a message, e.g. when the errors are already on the fields. */
  error: (text?: string) => show('error', text),
  dismiss: (id?: number) => {
    if (current && (id === undefined || id === current.id)) set(null);
  },
  dismissError: () => {
    if (current?.tone === 'error') set(null);
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useToast = () => useSyncExternalStore(subscribe, () => current, () => null);
