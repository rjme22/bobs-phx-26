const CACHE = 'bobs-phx-shell-v1';
const BASE = new URL('./', self.location).pathname;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(`${BASE}precache.json`, {cache: 'no-store'});
    if (!response.ok) throw new Error('App precache manifest unavailable');
    const assets = await response.json();
    const cache = await caches.open(CACHE);
    await cache.addAll([BASE, `${BASE}icon.svg`, `${BASE}manifest.webmanifest`, ...assets.map(asset => BASE + asset)]);
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('bobs-phx-shell-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  // Firebase requests are deliberately left to Firestore's own offline cache.
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    if (event.request.mode === 'navigate') {
      const shell = await caches.match(BASE);
      if (shell) return shell;
    }
    return new Response('Offline: open this page once while online.', {status: 503});
  }));
});
