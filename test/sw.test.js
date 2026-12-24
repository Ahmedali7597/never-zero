import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const web = new URL('../web/', import.meta.url);
const sw = readFileSync(new URL('sw.js', web), 'utf8');

// Runs the live worker's activate against fake cache names and returns the names it deletes.
async function activatedDeletes(keys) {
  const listeners = {};
  const deleted = [];
  const self = {
    location: { origin: 'https://example.test', href: 'https://example.test/never-zero/sw.js' },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const caches = {
    keys: async () => keys,
    delete: async (k) => { deleted.push(k); return true; },
  };
  vm.runInNewContext(sw, { self, caches, URL, Promise, setTimeout, console });
  const waits = [];
  listeners.activate({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return deleted;
}

// The SHELL array literal, as the list of quoted paths in it.
const shellBlock = /const SHELL = \[([\s\S]*?)\];/.exec(sw);

test('sw.js has a SHELL list', () => {
  assert.ok(shellBlock, 'SHELL not found');
});

test('every file in web/js is in SHELL, so the app opens offline', () => {
  const shell = [...shellBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const modules = readdirSync(new URL('js/', web)).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`);
  assert.ok(modules.length > 0);
  for (const m of modules) assert.ok(shell.includes(m), `${m} is missing from SHELL in web/sw.js`);
});

test('live sw.js activate keeps the preview caches (nz2-next-*)', async () => {
  const deleted = await activatedDeletes(['nz2-v1', 'nz2-next-v1', 'nz2-next-v0', 'nz2-v2']);
  assert.deepEqual(deleted, ['nz2-v1']);
});

test('live worker leaves the preview under next/ to the network', () => {
  const listeners = {};
  const self = {
    location: { origin: 'https://example.test', href: 'https://example.test/never-zero/sw.js' },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(sw, { self, caches: { open: async () => ({ match: async () => null, put: async () => {} }) }, URL, Promise, setTimeout, fetch: () => new Promise(() => {}), console });
  const answered = (path) => {
    let hit = false;
    listeners.fetch({ request: { method: 'GET', url: `https://example.test${path}`, mode: 'navigate' }, respondWith: () => { hit = true; } });
    return hit;
  };
  assert.equal(answered('/never-zero/next/'), false);
  assert.equal(answered('/never-zero/next/js/app.js'), false);
  assert.equal(answered('/never-zero/'), true);
  assert.equal(answered('/never-zero/js/app.js'), true);
});
