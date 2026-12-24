// Retires the redesign preview's worker on phones that opened it: deletes its caches, unregisters, and sends open pages to the app.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('nz2-next-')) await caches.delete(k);
    const open = await self.clients.matchAll({ type: 'window' });
    await self.registration.unregister();
    await Promise.all(open.map((c) => c.navigate('../').catch(() => {})));
  })());
});
