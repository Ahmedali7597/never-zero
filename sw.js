// Everything but icons loads fresh from the network when online (skipping the browser's 10-minute cache),
// and from the saved copy when offline. Saving to the Google Sheet never goes through here.
const CACHE = 'never-zero-v3';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'index.html', 'icon-180.png'])));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = () => c.match(e.request, { ignoreSearch: true });
    if (/\.png$/.test(url.pathname)) return (await hit()) || fetch(e.request);
    try {
      const r = await fetch(e.request, { cache: 'no-store' });
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch { return (await hit()) || (await c.match('index.html')); }
  }));
});
