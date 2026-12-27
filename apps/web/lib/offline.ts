'use client';

import { useCallback, useEffect, useState } from 'react';
import { forgetHelp } from './care';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
const CACHE = 'hajjly-trip';
const KEY = 'hajjly-saved-trip';

export const canSave = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'caches' in window;

/** The scripts, styles and fonts a page needs, read from its HTML. */
function assetsIn(html: string): string[] {
  const found = html.match(/(?:\/_next\/)?static\/(?:chunks|css|media)\/[^"'\\\s)<>]+\.(?:js|css|woff2)/g) ?? [];
  return found.map((p) => (p.startsWith('/_next/') ? p : `/_next/${p}`));
}

/** Keeps the pages someone needs on the trip on this phone. See public/sw.js for how they are served. */
async function saveTrip(bookingId: string): Promise<void> {
  await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const cache = await caches.open(CACHE);
  const pages = ['/bookings', `/bookings/${bookingId}/pack`, `/bookings/${bookingId}/guide`, `/bookings/${bookingId}/help`];
  const data = ['/me', '/bookings', `/bookings/${bookingId}`, `/bookings/${bookingId}/trip`].map((p) => `${API_URL}${p}`);
  const assets = new Set(performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.startsWith(`${location.origin}/_next/static/`)));
  const get = async (url: string) => {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return res;
  };
  for (const url of pages) {
    const res = await get(url);
    for (const a of assetsIn(await res.clone().text())) assets.add(new URL(a, location.origin).href);
    await cache.put(url, res);
  }
  await Promise.all(data.map(async (url) => cache.put(url, await get(url))));
  // One missing font must not lose the rest.
  await Promise.all([...assets].map((url) => get(url).then((res) => cache.put(url, res)).catch(() => undefined)));
  localStorage.setItem(KEY, bookingId);
}

/** Takes the saved trip off this phone. Called when they sign out, so the next person cannot open it. */
export async function forgetTrip(): Promise<void> {
  forgetHelp();
  try {
    localStorage.removeItem(KEY);
    if (!canSave()) return;
    await caches.delete(CACHE);
    for (const r of await navigator.serviceWorker.getRegistrations()) if (r.active?.scriptURL.endsWith('/sw.js')) await r.unregister();
  } catch {
    /* storage blocked: nothing was saved */
  }
}

export type SaveState = 'unsupported' | 'unsaved' | 'saving' | 'saved' | 'failed';
export function useSavedTrip(bookingId: string): [SaveState, () => void, () => void] {
  const [state, setState] = useState<SaveState>('unsaved');
  useEffect(() => {
    if (!canSave()) return setState('unsupported');
    void caches.has(CACHE).then((has) => setState(has && localStorage.getItem(KEY) === bookingId ? 'saved' : 'unsaved')).catch(() => setState('unsupported'));
  }, [bookingId]);
  const save = useCallback(() => {
    setState('saving');
    saveTrip(bookingId).then(() => setState('saved')).catch(() => forgetTrip().then(() => setState('failed')));
  }, [bookingId]);
  const remove = useCallback(() => void forgetTrip().then(() => setState('unsaved')), []);
  return [state, save, remove];
}
