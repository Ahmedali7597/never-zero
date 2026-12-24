// Service worker for Never Zero 2. Bump CACHE to force a fresh shell on every phone.
// The old app's worker is replaced here: skipWaiting + clients.claim take over at once,
// and every other cache (including the old app's) is deleted on activate.
const CACHE = 'nz2-v2';
// Every file in web/js/ must be listed here; test/sw.test.js checks it.
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/api.js', 'js/ui.js', 'js/app.js', 'js/ops.js', 'js/rules.js',
  'js/today.js', 'js/health.js', 'js/settings.js', 'js/logsheet.js', 'js/forms.js',
  'icon-180.png', 'icon-512.png',
];
// ponytail: a fixed 3 s; a slower-than-that network falls back to the saved copy, and the network reply still refreshes it.
const NETWORK_WAIT_MS = 3000;
const NEXT = new URL('next/', self.location.href).pathname;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // Keeps the Framework7 preview's caches (web/next/sw.js uses the nz2-next- prefix).
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith('nz2-next-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first for same-origin GETs. The saved copy is used when offline or when the network is slower than NETWORK_WAIT_MS.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // The preview under next/ has its own worker. Until that worker exists (a first visit), this one must not answer
  // for it, or a slow load falls back to this app's saved page and the preview link shows the old app.
  if (url.pathname.startsWith(NEXT)) return;
  e.respondWith(networkFirst(e.request, url));
});

async function networkFirst(request, url) {
  const cache = await caches.open(CACHE);
  // Still runs after a timeout, so a late reply refreshes the cache.
  const net = fetch(request, { cache: 'no-store' }).then((res) => {
    // Skip the version check URLs so each check does not add a cache entry.
    if (res.ok && !url.searchParams.has('fresh')) cache.put(request, res.clone());
    return res;
  });
  const slow = new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), NETWORK_WAIT_MS));
  try {
    return await Promise.race([net, slow]);
  } catch {
    const saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    if (request.mode === 'navigate') {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    // Nothing saved: wait for the network, however slow, rather than fail.
    return net;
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
