/*
 * Service worker — SiteCheck PWA.
 * Same-origin files are network-first with a cache fallback, so the app
 * keeps working offline after the first visit. Cache name: sitecheck-v2.
 */
const CACHE = 'sitecheck-v2';
// Precache every language page plus shared assets so a first visit is enough
// for the app to boot with no network at all.
// Each language lives in its own HTML file; all of them must be offline.
const PAGES = ['zh/','hi/','es/','fr/','id/','pt/','ru/','ar/','ja/','ko/','vi/'];
const ASSETS = ['./', ...PAGES, 'manifest.webmanifest', 'icon.svg', 'og-image.png'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  event.respondWith(
    fetch(request).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return res;
    }).catch(() => caches.match(request).then(hit => {
      if (hit) return hit;
      if (request.mode === 'navigate') return caches.match('./index.html');
      return Response.error();
    }))
  );
});
