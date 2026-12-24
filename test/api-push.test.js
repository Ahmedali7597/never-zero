import { test } from 'node:test';
import assert from 'node:assert/strict';

// The preview under next/ has its own worker. Signing up through it as well would double every reminder.
test('subscribePush uses the main worker even when the preview has its own', async () => {
  const used = [];
  const worker = (name) => ({ active: {}, pushManager: { getSubscription: async () => { used.push(name); return { toJSON: () => ({}) }; } } });
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  const asked = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, serviceWorker: {
    ready: Promise.resolve(worker('preview')),
    getRegistration: async (url) => { asked.push(url); return worker('main'); },
  } } });
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { subscribePush } = await import('../web/js/api.js');
  await subscribePush();
  assert.deepEqual(used, ['main']);
  assert.match(asked[0], /\/web\/$/);
});
