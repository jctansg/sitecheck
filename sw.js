/*
 * Service worker — SiteCheck PWA.
 * Same-origin files are network-first with a cache fallback, so the app
 * keeps working offline after the first visit. Cache name: sitecheck-v1.
 */
const CACHE = 'sitecheck-v1';
// Precache every language page plus shared assets so a first visit is enough
// for the app to boot with no network at all.
// Each language lives in its own HTML file; all of them must be offline.
const PAGES = ['index.html','zh.html','hi.html','es.html','fr.html','id.html','pt.html','ru.html','ar.html','ja.html','ko.html','vn.html'];
const ASSETS = ['./', ...PAGES, 'style.css', 'app.js', 'i18n.js', 'manifest.webmanifest', 'icon.svg'];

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
