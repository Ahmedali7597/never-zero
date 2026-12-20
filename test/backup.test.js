import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyBackup } from '../worker/src/backup.js';

const DATE = '2026-12-20';

// Tiny fake D1: exportAll reads `SELECT * FROM <table>` through batch, and settings are upserted.
function fakeDb(tables = {}) {
  const settings = new Map();
  const db = {
    settings,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async all() {
          const name = sql.replace('SELECT * FROM ', '');
          return { results: sql.startsWith('SELECT * FROM ') ? (tables[name] ?? []) : [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO settings')) settings.set(args[0], args[1]);
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
    batch: async (stmts) => Promise.all(stmts.map((s) => s.all())),
  };
  return db;
}

// Fake GitHub: records every call and answers with `handler`.
function fakeGitHub(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers, body: init.body });
    return handler(url, init);
  };
  return { calls, fetchImpl };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const setting = (db, key) => JSON.parse(db.settings.get(key) ?? 'null');
const env = (db) => ({ DB: db, GH_BACKUP_TOKEN: 'ghp_test' });
const put = (calls) => calls.find((c) => c.method === 'PUT');

test('a missing token makes no fetch and saves no_token', async () => {
  const db = fakeDb();
  const { calls, fetchImpl } = fakeGitHub(() => json({}));
  const res = await weeklyBackup({ DB: db }, DATE, fetchImpl);
  assert.equal(calls.length, 0);
  assert.equal(setting(db, 'backup_last_error'), 'no_token');
  assert.deepEqual(res, { ok: false, error: 'no_token' });
});

test('a new file is PUT without a sha, and its base64 decodes back to the export', async () => {
  const tables = { activities: [{ id: 'study', name: 'Study', note: 'café' }] };
  const db = fakeDb(tables);
  const { calls, fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({}, 201) : json({}, 404)));
  const res = await weeklyBackup(env(db), DATE, fetchImpl);
  assert.deepEqual(res, { ok: true, error: null });
  const body = JSON.parse(put(calls).body);
  assert.equal(body.sha, undefined);
  assert.equal(body.message, `backup ${DATE}`);
  assert.ok(put(calls).url.endsWith(`/contents/${DATE}.json`));
  const bytes = Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0));
  const exported = JSON.parse(new TextDecoder().decode(bytes));
  assert.deepEqual(exported.tables.activities, tables.activities);
  assert.equal(exported.tables.activities[0].note, 'café');
});

test('an existing file is overwritten with its sha', async () => {
  const db = fakeDb();
  const { calls, fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({}) : json({ sha: 'abc' })));
  await weeklyBackup(env(db), DATE, fetchImpl);
  assert.equal(JSON.parse(put(calls).body).sha, 'abc');
});

test('push subscription keys are left out of the backup', async () => {
  const tables = {
    activities: [{ id: 'study', name: 'Study' }],
    push_subs: [{ endpoint: 'https://push.example.test/x', p256dh: 'SECRETKEY', auth: 'SECRETAUTH' }],
  };
  const db = fakeDb(tables);
  const { calls, fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({}, 201) : json({}, 404)));
  await weeklyBackup(env(db), DATE, fetchImpl);
  const bytes = Uint8Array.from(atob(JSON.parse(put(calls).body).content), (c) => c.charCodeAt(0));
  const exported = JSON.parse(new TextDecoder().decode(bytes));
  assert.equal('push_subs' in exported.tables, false);
  assert.deepEqual(exported.tables.activities, tables.activities);
  assert.ok('settings' in exported.tables);
});

test('a PUT 401 saves github_401 and keeps the last good date', async () => {
  const db = fakeDb();
  db.settings.set('backup_last_ok', JSON.stringify('2026-12-13'));
  const { fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({ message: 'Bad credentials' }, 401) : json({}, 404)));
  const res = await weeklyBackup(env(db), DATE, fetchImpl);
  assert.deepEqual(res, { ok: false, error: 'github_401' });
  assert.equal(setting(db, 'backup_last_error'), 'github_401');
  assert.equal(setting(db, 'backup_last_ok'), '2026-12-13');
});

test('success saves the date and clears the error', async () => {
  const db = fakeDb();
  db.settings.set('backup_last_error', JSON.stringify('github_401'));
  const { fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({}, 201) : json({}, 404)));
  await weeklyBackup(env(db), DATE, fetchImpl);
  assert.equal(setting(db, 'backup_last_ok'), DATE);
  assert.equal(setting(db, 'backup_last_error'), null);
});

test('every GitHub call sends the User-Agent and API version headers', async () => {
  const db = fakeDb();
  const { calls, fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({}, 201) : json({}, 404)));
  await weeklyBackup(env(db), DATE, fetchImpl);
  assert.equal(calls.length, 2);
  for (const c of calls) {
    assert.equal(c.headers['User-Agent'], 'never-zero');
    assert.equal(c.headers['X-GitHub-Api-Version'], '2022-11-28');
    assert.equal(c.headers.Authorization, 'Bearer ghp_test');
  }
});

test('an export bigger than one 32 KB chunk still decodes back exactly', async () => {
  const note = 'x'.repeat(100000) + 'café';
  const tables = { activities: [{ id: 'big', name: 'Big', note }] };
  const db = fakeDb(tables);
  const { calls, fetchImpl } = fakeGitHub((url, init) => (init.method === 'PUT' ? json({}, 201) : json({}, 404)));
  await weeklyBackup(env(db), DATE, fetchImpl);
  const bytes = Uint8Array.from(atob(JSON.parse(put(calls).body).content), (c) => c.charCodeAt(0));
  const exported = JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(exported.tables.activities[0].note, note);
});
