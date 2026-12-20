import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const web = new URL('../web/', import.meta.url);
const nextSrc = readFileSync(new URL('next/sw.js', web), 'utf8');

// Runs a service worker script against fake caches and returns what install precached and what activate deleted.
async function runWorker(src, keys) {
  const listeners = {};
  const added = [];
  const deleted = [];
  const self = {
    location: { origin: 'https://example.test', href: 'https://example.test/never-zero/next/sw.js' },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const caches = {
    open: async () => ({ add: async (u) => { added.push(u); }, put: async () => {}, match: async () => undefined }),
    keys: async () => keys,
    delete: async (k) => { deleted.push(k); return true; },
  };
  vm.runInNewContext(src, { self, caches, URL, Promise, setTimeout, console });
  const waits = [];
  const event = { waitUntil: (p) => { waits.push(p); } };
  listeners.install(event);
  await Promise.all(waits.splice(0));
  listeners.activate(event);
  await Promise.all(waits.splice(0));
  return { added, deleted };
}

// Shared modules a file imports, as paths relative to the importing file's folder.
function importsOf(file) {
  const src = readFileSync(file, 'utf8');
  return [...src.matchAll(/^import[^'"]*from '([^']+)';/gm)].map((m) => m[1]);
}

test('next cache name starts with nz2-next-', () => {
  const m = /const CACHE = '([^']+)'/.exec(nextSrc);
  assert.ok(m, 'CACHE not found');
  assert.ok(m[1].startsWith('nz2-next-'), `cache is ${m[1]}`);
});

test('next activate deletes only other nz2-next- caches', async () => {
  const current = /const CACHE = '([^']+)'/.exec(nextSrc)[1];
  const { deleted } = await runWorker(nextSrc, ['nz2-next-old', current, 'nz2-v2', 'other-cache']);
  assert.deepEqual(deleted, ['nz2-next-old']);
});

test('live and next workers both register push and notificationclick listeners', () => {
  const liveSrc = readFileSync(new URL('sw.js', web), 'utf8');
  for (const src of [liveSrc, nextSrc]) {
    for (const type of ['push', 'notificationclick']) {
      assert.ok(src.includes(`addEventListener('${type}'`), `no ${type} listener`);
    }
  }
});

test('next precache list has every next module, vendor files, the shell and the shared modules they need', async () => {
  const { added } = await runWorker(nextSrc, []);
  const nextJs = readdirSync(new URL('next/js/', web)).filter((f) => f.endsWith('.js'));
  assert.ok(nextJs.length > 0);
  for (const f of nextJs) assert.ok(added.includes(`js/${f}`), `js/${f} is not precached`);
  for (const f of ['vendor/framework7/framework7-bundle.min.js', 'vendor/framework7/framework7-bundle.min.css', 'index.html', 'app.css']) {
    assert.ok(added.includes(f), `${f} is not precached`);
  }

  // Walk the shared web/js modules imported by web/next/js, following their own imports.
  const shared = new Set();
  const queue = [];
  for (const f of nextJs) {
    for (const spec of importsOf(new URL(`next/js/${f}`, web))) {
      if (spec.startsWith('../../js/')) queue.push(spec.slice('../../js/'.length));
    }
  }
  while (queue.length) {
    const name = queue.shift();
    if (shared.has(name)) continue;
    shared.add(name);
    for (const spec of importsOf(new URL(`js/${name}`, web))) {
      if (spec.startsWith('./')) queue.push(spec.slice(2));
    }
  }
  assert.ok(shared.has('api.js') && shared.has('ops.js') && shared.has('rules.js'));
  for (const name of shared) {
    assert.ok(added.includes(`../js/${name}`), `../js/${name} is not precached`);
  }
});
