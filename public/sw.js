/* Neural service worker — SAFE PWA (v20261221f).
   Lessons from the 19 Dec stale-cache incident are baked in:
   - Navigations are NETWORK-FIRST: a new deploy is seen immediately;
     cache is only an offline fallback, never the source of truth.
   - Only versioned assets (?v=) are cache-first, and the cache name
     carries the same version, so old builds are deleted on activate.
   - API/auth traffic (Supabase, any cross-origin, /rest/, /auth/) is
     NEVER cached. Only GET, same-origin static files are handled.
   - No controllerchange reload, no forced navigation, ever. Updates
     apply on next natural navigation. */
const VERSION='20261221f';
const CACHE='neural-shell-'+VERSION;
const SHELL=['/','/index.html','/offline.html','/manifest.json',
  '/styles.css?v='+VERSION,'/boot.js?v='+VERSION,'/config.js?v='+VERSION,
  '/lib.js?v='+VERSION,'/app.js?v='+VERSION,
  '/icon-192.png','/icon-512.png','/favicon.svg'];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()).catch(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith('neural-')&&k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('message',e=>{
  if(e.data&&e.data.type==='SKIP_WAITING')self.skipWaiting();
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  let url;try{url=new URL(req.url)}catch(err){return}
  if(url.origin!==self.location.origin)return; /* Supabase/auth/analytics: network only */
  if(url.pathname.startsWith('/rest/')||url.pathname.startsWith('/auth/'))return;
  if(req.mode==='navigate'){
    e.respondWith((async()=>{
      try{
        const fresh=await fetch(req);
        if(fresh.ok&&(url.pathname==='/'||url.pathname==='/index.html')){const cache=await caches.open(CACHE);cache.put('/index.html',fresh.clone()).catch(()=>{})}
        return fresh;
      }catch(err){
        const cache=await caches.open(CACHE);
        return (await cache.match('/index.html'))||(await cache.match('/offline.html'))||Response.error();
      }
    })());
    return;
  }
  const versioned=url.searchParams.has('v');
  const staticAsset=/\.(?:css|js|png|svg|json|txt|xml|html)$/.test(url.pathname);
  if(!staticAsset)return;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const hit=await cache.match(req,{ignoreSearch:!versioned});
    if(hit&&versioned)return hit;
    try{
      const fresh=await fetch(req);
      if(fresh.ok)cache.put(req,fresh.clone()).catch(()=>{});
      return fresh;
    }catch(err){
      if(hit)return hit;
      throw err;
    }
  })());
});
