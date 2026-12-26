/*
 * Travel pack without internet. Registered only when a traveller taps "Save to my phone", and removed
 * when they sign out. Always asks the network first, and answers from the saved copy when that fails.
 * Only addresses that were saved are kept up to date; nothing else is ever stored.
 */
const CACHE = 'hajjly-trip';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const api = url.pathname.startsWith('/api/v1/');
  const ours = url.origin === self.location.origin;
  if (!api && !ours) return;
  // Next.js page data: let it fail offline, so the browser asks for the saved page instead.
  if (url.searchParams.has('_rsc')) return;
  e.respondWith(answer(e, url));
});

async function answer(e, url) {
  const { request } = e;
  const key = request.mode === 'navigate' ? url.pathname : url.href;
  const saved = async () => ((await caches.has(CACHE)) ? (await caches.open(CACHE)).match(key, { ignoreVary: true }) : undefined);
  try {
    const res = await fetch(request);
    if (res.ok && res.type !== 'opaque' && !res.redirected && (await saved())) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy)));
    }
    return res;
  } catch (err) {
    const hit = await saved();
    if (hit) return hit;
    if (request.mode === 'navigate') {
      return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No internet</title><body style="font:18px/1.5 system-ui;margin:0;padding:32px 20px;background:#e6edee;color:#0b3c49"><h1>No internet</h1><p>This page isn’t saved on your phone. Your trip is.</p><p><a style="color:inherit;font-weight:600" href="/bookings">Open my trip</a></p>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    throw err;
  }
}
