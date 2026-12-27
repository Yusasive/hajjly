'use client';

import type { SiteStatusView, UrgentHelpInput, UrgentHelpView } from '@hajjly/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { api, ApiClientError } from './api';

export const statusKey = ['site-status'];
/** Notices from Hajjly, and whether payments are paused. */
export const useSiteStatus = (enabled = true) => useQuery({ queryKey: statusKey, queryFn: () => api<SiteStatusView>('/site-status'), enabled, refetchInterval: 60_000 });

const watchNetwork = (change: () => void) => {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => {
    window.removeEventListener('online', change);
    window.removeEventListener('offline', change);
  };
};
export const useOnline = () => useSyncExternalStore(watchNetwork, () => navigator.onLine, () => true);

// ------------------------------------------------------------------ Urgent help that waits for a connection

/** What they asked for, kept on this phone until Hajjly has it. */
export interface WaitingHelp extends UrgentHelpInput {
  bookingId: string;
  /** Set when Hajjly answered no, so it will not be sent again. */
  refused?: string;
}
const KEY = 'hajjly-urgent';
/** A UUID, also where randomUUID is missing (older phones, or a page without https). */
const newId = () => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
};
const listeners = new Set<() => void>();
let memory: string | null = null; // for browsers that block storage

const read = (): string | null => {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
};
const write = (v: WaitingHelp | null) => {
  memory = v && JSON.stringify(v);
  try {
    if (memory) window.localStorage.setItem(KEY, memory);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* kept in memory while the page is open */
  }
  listeners.forEach((l) => l());
};
/** On sign-out, so the next person on this phone cannot see it or send it. */
export const forgetHelp = () => write(null);

function useWaitingHelp(): WaitingHelp | null {
  const raw = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), read, () => null);
  return raw ? (JSON.parse(raw) as WaitingHelp) : null;
}

/** Sends a request that is still waiting, from whichever page is open, and keeps trying. */
export function useHelpSender(enabled: boolean): void {
  const queryClient = useQueryClient();
  const waiting = useWaitingHelp();
  const id = waiting && !waiting.refused ? waiting.requestId : undefined;
  useEffect(() => {
    if (!enabled || !id) return;
    let busy = false;
    const send = async () => {
      const now = read();
      if (busy || !now || !navigator.onLine) return;
      const { bookingId, refused, ...body } = JSON.parse(now) as WaitingHelp;
      if (refused) return;
      busy = true;
      try {
        const help = await api<UrgentHelpView>(`/bookings/${bookingId}/urgent-help`, { method: 'POST', body });
        queryClient.setQueryData(['booking', bookingId, 'urgent'], { help });
        write(null);
      } catch (err) {
        // The connection, or a busy server: try again. A clear no would only be repeated.
        const final = err instanceof ApiClientError && err.status >= 400 && err.status < 500 && ![401, 403, 408, 429].includes(err.status);
        if (final) write({ bookingId, ...body, refused: err.message });
      } finally {
        busy = false;
      }
    };
    void send();
    const t = setInterval(() => void send(), 15_000);
    window.addEventListener('online', send);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', send);
    };
  }, [enabled, id, queryClient]);
}

/** Their latest request for one trip: still on this phone, or with Hajjly. */
export function useUrgentHelp(bookingId: string) {
  const waiting = useWaitingHelp();
  const known = useQuery({ queryKey: ['booking', bookingId, 'urgent'], queryFn: () => api<{ help: UrgentHelpView | null }>(`/bookings/${bookingId}/urgent-help`), refetchInterval: 15_000 });
  const ask = useCallback((v: Pick<UrgentHelpInput, 'kind' | 'where' | 'wantsWoman'>) => write({ ...v, bookingId, requestId: newId(), askedAt: new Date().toISOString() }), [bookingId]);
  return { waiting: waiting?.bookingId === bookingId ? waiting : null, help: known.data?.help ?? null, ask };
}
