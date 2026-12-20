// Service worker for Never Zero 2. Bump CACHE to force a fresh shell on every phone.
// The old app's worker is replaced here: skipWaiting + clients.claim take over at once,
// and every other cache (including the old app's) is deleted on activate.
const CACHE = 'nz2-v1';
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/api.js', 'js/ui.js', 'js/app.js', 'js/ops.js', 'js/rules.js',
  'js/today.js', 'js/health.js', 'js/settings.js', 'icon-180.png', 'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first for same-origin GETs; the saved copy is used only when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(networkFirst(e.request, url));
});

async function networkFirst(request, url) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request, { cache: 'no-store' });
    // Skip the version check URLs so each check does not add a cache entry.
    if (res.ok && !url.searchParams.has('fresh')) cache.put(request, res.clone());
    return res;
  } catch {
    const saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    if (request.mode === 'navigate') return cache.match('index.html');
    return Response.error();
  }
}

self.addEventListener('push', (e) => {
  let payload = {};
  try { payload = e.data ? e.data.json() : {}; } catch { /* not JSON: show the default title */ }
  e.waitUntil(self.registration.showNotification(payload.title || 'Never Zero', {
    body: payload.body || '',
    data: { url: payload.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.location.href).href;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = open.find((c) => c.url === url);
    if (same) return same.focus();
    if (open[0]) return open[0].focus();
    return self.clients.openWindow(url);
  })());
});
