// Service worker for the Framework7 preview (scope /never-zero/next/). Its caches are named nz2-next-*
// so the live app's worker (web/sw.js) and this one never delete each other's caches.
const CACHE = 'nz2-next-v5';
// Paths are relative to this file. Shared modules are listed here so the preview opens offline.
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'vendor/framework7/framework7-bundle.min.js', 'vendor/framework7/framework7-bundle.min.css',
  'js/app.js', 'js/kit.js', 'js/today.js', 'js/health.js', 'js/logsheet.js', 'js/rings.js', 'js/format.js',
  'js/settings.js', 'js/settings-activities.js', 'js/settings-more.js', 'js/settings-health.js', 'js/fields.js',
  '../js/api.js', '../js/forms.js', '../js/health.js', '../js/logsheet.js', '../js/ops.js', '../js/rules.js', '../js/ui.js',
  '../icon-180.png', '../icon-512.png',
];
// ponytail: a fixed 3 s; a slower-than-that network falls back to the saved copy, and the network reply still refreshes it.
const NETWORK_WAIT_MS = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('nz2-next-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first for same-origin GETs, same as web/sw.js.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(networkFirst(e.request, url));
});

async function networkFirst(request, url) {
  const cache = await caches.open(CACHE);
  // Still runs after a timeout, so a late reply refreshes the cache.
  const net = fetch(request, { cache: 'no-store' }).then((res) => {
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
