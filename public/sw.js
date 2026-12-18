/* Neural service worker — offline shell + fast repeat loads.
   Strategy:
   - Navigations: network-first, fall back to cached index (offline).
   - Static assets (html/css/js/icons/manifest): stale-while-revalidate,
     so a new deploy appears on the next visit, never stuck stale.
   - NEVER cache API/auth: cross-origin requests (Supabase) and any
     /auth or /rest path go straight to network. */
const CACHE = 'neural-v20261219i';
const CORE = ['/', '/index.html', '/styles.css?v=20261219i', '/app.js?v=20261219i',
  '/lib.js?v=20261219i', '/config.js?v=20261219i', '/manifest.json',
  '/icon.svg', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/og.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;            // Supabase/API/fonts: network only
  if (url.pathname.startsWith('/auth') || url.pathname.startsWith('/rest')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/index.html')));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: false });
    const network = fetch(e.request).then(res => {
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => hit);
    return hit || network;                                      // stale-while-revalidate
  }));
});
