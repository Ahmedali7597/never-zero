import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { applyOps, pruneSent } from '../worker/src/db.js';

// Real SQLite behind a small D1-shaped adapter: prepare().bind() returns a statement, batch() runs them in order.
function sqliteDb() {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_dots_weekly_timer.sql']) {
    sqlite.exec(readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), 'utf8'));
  }
  const db = {
    sqlite,
    prepare(sql) {
      const stmt = {
        args: [],
        bind(...a) { stmt.args = a; return stmt; },
        run() { return sqlite.prepare(sql).run(...stmt.args); },
      };
      return stmt;
    },
    batch: async (stmts) => stmts.map((s) => s.run()),
  };
  return db;
}

const deadline = { id: 'd1', title: 'Essay', due_at: '2027-01-11T19:00' };

test('a put after a soft delete restores the deadline: deleted = 0, cal_dirty = 1', async () => {
  const db = sqliteDb();
  await applyOps(db, [{ op: 'put', table: 'deadlines', row: deadline }]);
  await applyOps(db, [{ op: 'del', table: 'deadlines', id: 'd1' }]);
  await applyOps(db, [{ op: 'put', table: 'deadlines', row: deadline }]);
  const row = db.sqlite.prepare("SELECT deleted, cal_dirty FROM deadlines WHERE id = 'd1'").get();
  assert.equal(row.deleted, 0);
  assert.equal(row.cal_dirty, 1);
});

test('pruneSent drops reminder keys older than 30 days and keeps newer ones', async () => {
  const db = sqliteDb();
  const now = Date.parse('2027-01-20T12:00:00Z');
  const day = 864e5;
  const insert = db.sqlite.prepare('INSERT INTO sent (key, at_ms) VALUES (?, ?)');
  insert.run('old:2026-12-01', now - 31 * day);
  insert.run('edge:2026-12-21', now - 30 * day + 1000);
  insert.run('new:2027-01-19', now - 1 * day);
  await pruneSent(db, now);
  const keys = db.sqlite.prepare('SELECT key FROM sent ORDER BY key').all().map((r) => r.key);
  assert.deepEqual(keys, ['edge:2026-12-21', 'new:2027-01-19']);
});
