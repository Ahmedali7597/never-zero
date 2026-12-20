import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const web = new URL('../web/', import.meta.url);
const sw = readFileSync(new URL('sw.js', web), 'utf8');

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
