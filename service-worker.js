const scope = new URL(self.registration.scope);
const cachePrefix = `sbuild-offline:${scope.pathname}:`;
const cacheName = `${cachePrefix}1`;
const offlineUrl = new URL('offline.html', scope).href;
const appPages = new Set(['', 'index.html', 'app.html', 'director.html', 'premium-dashboard.html', 'portfolio.html']
  .map(page => new URL(page, scope).pathname));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.add(new Request(offlineUrl, { cache: 'reload' }))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      url.origin !== scope.origin || !appPages.has(url.pathname)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(offlineUrl) || Response.error();
  }));
});
