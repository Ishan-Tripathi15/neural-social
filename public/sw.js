/* Neural service worker — KILL SWITCH (v20261220e, 2026-12-19).
   WHY: phones (iOS Safari / home-screen PWA) got stuck on a stale build:
   old SW + immutable-cached sw.js served mismatched index/app.js, and the
   controllerchange auto-reload could loop. This worker exists only to
   clean up: on activate it deletes ALL caches, unregisters itself, and
   navigates every open client to a fresh network page exactly once.
   Fetch is network-only passthrough — nothing is cached, ever.
   PWA install still works via manifest.json (no SW required on iOS;
   on Chrome the install prompt may not fire without a SW — acceptable
   trade-off until re-enabled).
   TO RE-ENABLE a real SW later: replace this file with a caching worker
   under a NEW cache version, bump ?v= in index.html, restore the
   registration code in app.js (search "SW KILL SWITCH"), and remove the
   one-time cleanup flag logic. Do NOT re-add controllerchange reload. */
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    } catch (err) { /* caches unavailable: still unregister below */ }
    try { await self.registration.unregister(); } catch (err) {}
    try {
      const clients = await self.clients.matchAll({ type: 'window' });
      await Promise.all(clients.map(c => {
        try { return c.navigate(c.url); } catch (err) { return null; }
      }));
    } catch (err) {}
  })());
});
self.addEventListener('fetch', () => {
  /* Network-only passthrough: do not respondWith, browser goes to network. */
});
