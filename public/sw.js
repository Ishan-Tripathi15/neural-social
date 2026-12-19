/* Neural service worker — strong base, rich visuals, fast updates.
   - Versioned assets (?v=...): cache-first (immutable per version).
   - Navigations: network-first w/ navigation preload, cached fallback.
   - Other static: stale-while-revalidate.
   - skipWaiting + clients.claim: new deploy takes over immediately.
   - NEVER cache API/auth: cross-origin + /auth + /rest go to network. */
const CACHE = 'neural-v20261220d';
const CORE = ['/', '/index.html', '/styles.css?v=20261220d', '/app.js?v=20261220d',
  '/lib.js?v=20261220d', '/config.js?v=20261220d', '/manifest.json',
  '/icon.svg', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/og.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/auth') || url.pathname.startsWith('/rest')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const preload = await e.preloadResponse;
        if (preload) return preload;
        return await fetch(e.request);
      } catch { return caches.match('/index.html'); }
    })());
    return;
  }
  const versioned = url.searchParams.has('v');
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: false });
    if (versioned && hit) return hit;
    const network = fetch(e.request).then(res => {
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => hit);
    return hit || network;
  }));
});
