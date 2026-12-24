// Service worker for Never Zero 2. Bump CACHE to force a fresh shell on every phone.
// The old app's worker is replaced here: skipWaiting + clients.claim take over at once,
// and every other cache (including the old app's) is deleted on activate.
const CACHE = 'nz2-v3';
// Every file in web/js/ must be listed here; test/sw.test.js checks it.
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'vendor/framework7/framework7-bundle.min.js', 'vendor/framework7/framework7-bundle.min.css',
  'js/api.js', 'js/ops.js', 'js/rules.js', 'js/app.js', 'js/kit.js', 'js/format.js', 'js/rings.js', 'js/fields.js',
  'js/today.js', 'js/logsheet.js', 'js/health.js',
  'js/settings.js', 'js/settings-activities.js', 'js/settings-more.js', 'js/settings-health.js',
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
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    if (!old.length) return;
    // An update: a page opened on a slow connection may hold a mix of old and new files, so reload it.
    // Not awaited: the reload waits for this worker to finish activating.
    const open = await self.clients.matchAll({ type: 'window' });
    open.forEach((c) => c.navigate(c.url).catch(() => {}));
  })());
});

// Network first for same-origin GETs. The saved copy is used when offline or when the network is slower than NETWORK_WAIT_MS.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // next/ only holds a redirect now (the redesign's old preview address). Answering it with this app's saved page would break it.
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
