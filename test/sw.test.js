import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const web = new URL('../web/', import.meta.url);
const sw = readFileSync(new URL('sw.js', web), 'utf8');

// Runs the live worker's activate against fake cache names and returns the names it deletes.
// Runs the activate handler. Returns the cache names it deleted and the open pages it reloaded.
async function activate(keys) {
  const reloaded = [];
  const listeners = {};
  const deleted = [];
  const self = {
    location: { origin: 'https://example.test', href: 'https://example.test/never-zero/sw.js' },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: async () => {}, matchAll: async () => [{ url: 'page', navigate: async (u) => { reloaded.push(u); } }] },
  };
  const caches = {
    keys: async () => keys,
    delete: async (k) => { deleted.push(k); return true; },
  };
  vm.runInNewContext(sw, { self, caches, URL, Promise, setTimeout, console });
  const waits = [];
  listeners.activate({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return { deleted, reloaded };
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

test('every file in SHELL exists', () => {
  const shell = [...shellBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((p) => p !== './');
  for (const p of shell) assert.ok(existsSync(new URL(p, web)), `${p} is in SHELL but not in web/`);
});

test('every import in web/js points at a file and a name that file exports', () => {
  const read = (f) => readFileSync(new URL(`js/${f}`, web), 'utf8');
  for (const f of readdirSync(new URL('js/', web))) {
    for (const [, names, from] of read(f).matchAll(/^import \{([^}]+)\} from '\.\/([^']+)';/gm)) {
      const src = read(from);
      for (const n of names.split(',').map((x) => x.trim().split(' as ')[0]).filter(Boolean)) {
        assert.match(src, new RegExp(`export (async )?(function|const|let) ${n}\\b`), `${f} imports ${n} from ${from}`);
      }
    }
    assert.doesNotMatch(read(f), /from '\.\.\//, `${f} imports from outside web/js`);
  }
});

test('an update deletes every older cache, the preview ones included, and reloads open pages', async () => {
  const current = /const CACHE = '([^']+)'/.exec(sw)[1];
  assert.deepEqual(await activate(['nz2-v2', 'nz2-next-v8', current]), { deleted: ['nz2-v2', 'nz2-next-v8'], reloaded: ['page'] });
  assert.deepEqual(await activate([current]), { deleted: [], reloaded: [] }, 'a first visit must not reload');
});

test('sw.js still handles push and notification taps', () => {
  for (const type of ['push', 'notificationclick']) assert.ok(sw.includes(`addEventListener('${type}'`), `no ${type} listener`);
});

test('worker leaves the old preview address to the network', () => {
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
