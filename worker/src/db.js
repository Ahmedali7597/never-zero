// Database access: load state, apply validated ops in one batch, export everything.
import { TABLES, validateOp } from '../../web/js/ops.js';
import { torontoNow, addDays } from '../../web/js/rules.js';
import { prayerTimes } from './prayer.js';

// ponytail: 90-day window keeps D1 reads low; the backup has every row.
const WINDOW_DAYS = 90;
const BACKUP_KEYS = ['backup_last_ok', 'backup_last_error'];
// TABLES covers the op-driven tables; the rest are written only by the server or by ticks and skips.
const ALL_TABLES = [...Object.keys(TABLES), 'class_skips', 'ticks', 'settings', 'push_subs', 'sent'];

const parseJson = (v) => (v === null || v === undefined ? null : JSON.parse(v));

export async function loadState(db, now = torontoNow(Date.now())) {
  const since = addDays(now.date, -WINDOW_DAYS);
  const [
    activities, classTimes, classSkips, deadlines, breaks, entries, ticks,
    weighins, meals, shopItems, cookSections, settingRows,
  ] = await db.batch([
    db.prepare('SELECT * FROM activities ORDER BY sort, id'),
    db.prepare('SELECT * FROM class_times'),
    db.prepare('SELECT * FROM class_skips WHERE date >= ?').bind(since),
    db.prepare('SELECT * FROM deadlines WHERE deleted = 0 ORDER BY due_at'),
    db.prepare('SELECT * FROM breaks ORDER BY start_date'),
    db.prepare('SELECT * FROM entries WHERE date >= ? ORDER BY date, at_ms').bind(since),
    db.prepare('SELECT * FROM ticks WHERE date >= ?').bind(since),
    db.prepare('SELECT * FROM weighins ORDER BY date'),
    db.prepare('SELECT * FROM meals ORDER BY sort, id'),
    db.prepare('SELECT * FROM shop_items ORDER BY sort, id'),
    db.prepare('SELECT * FROM cook_sections ORDER BY sort, id'),
    db.prepare('SELECT key, value FROM settings'),
  ]);

  const settings = {};
  const backup = {};
  for (const { key, value } of settingRows.results) {
    if (BACKUP_KEYS.includes(key)) backup[key] = parseJson(value);
    else settings[key] = parseJson(value);
  }

  const tomorrow = addDays(now.date, 1);
  return {
    activities: activities.results,
    class_times: classTimes.results,
    class_skips: classSkips.results,
    deadlines: deadlines.results,
    breaks: breaks.results,
    entries: entries.results,
    ticks: ticks.results,
    weighins: weighins.results,
    meals: meals.results,
    shop_items: shopItems.results,
    cook_sections: cookSections.results,
    settings,
    prayer: { [now.date]: prayerTimes(now.date), [tomorrow]: prayerTimes(tomorrow) },
    backup: { last_ok: backup.backup_last_ok ?? null, last_error: backup.backup_last_error ?? null },
  };
}

// ops are raw from the client. Invalid ones are dropped; the rest run as one D1 batch.
export async function applyOps(db, ops) {
  const statements = ops
    .map(validateOp)
    .filter(Boolean)
    .map((op) => toStatement(db, op));
  if (statements.length) await db.batch(statements);
}

function toStatement(db, op) {
  switch (op.op) {
    case 'put':
      return putStatement(db, op.table, op.row);
    case 'del':
      return delStatement(db, op.table, op.id);
    case 'tick':
      return op.on
        ? db.prepare('INSERT INTO ticks (key, date) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(op.key, op.date)
        : db.prepare('DELETE FROM ticks WHERE key = ? AND date = ?').bind(op.key, op.date);
    case 'skip':
      return op.on
        ? db.prepare('INSERT INTO class_skips (class_time_id, date) VALUES (?, ?) ON CONFLICT DO NOTHING')
          .bind(op.class_time_id, op.date)
        : db.prepare('DELETE FROM class_skips WHERE class_time_id = ? AND date = ?').bind(op.class_time_id, op.date);
    case 'setting':
      return db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).bind(op.key, JSON.stringify(op.value));
  }
}

// Column names come from the validated row, which only has whitelisted keys.
// A put means the deadline exists, so it also undoes a soft delete (the Undo toast).
function putStatement(db, table, row) {
  const pk = TABLES[table].pk;
  const data = table === 'deadlines' ? { ...row, cal_dirty: 1, deleted: 0 } : row;
  const cols = Object.keys(data);
  let sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  const set = cols.filter((c) => c !== pk).map((c) => `${c} = excluded.${c}`);
  if (table === 'entries' || set.length === 0) sql += ` ON CONFLICT(${pk}) DO NOTHING`;
  else sql += ` ON CONFLICT(${pk}) DO UPDATE SET ${set.join(', ')}`;
  return db.prepare(sql).bind(...cols.map((c) => data[c]));
}

function delStatement(db, table, id) {
  // Activities are archived so their history stays. Deadlines are soft-deleted
  // so the cron can remove the calendar event.
  if (table === 'activities') return db.prepare('UPDATE activities SET archived = 1 WHERE id = ?').bind(id);
  if (table === 'deadlines') {
    return db.prepare('UPDATE deadlines SET deleted = 1, cal_dirty = 1 WHERE id = ?').bind(id);
  }
  return db.prepare(`DELETE FROM ${table} WHERE ${TABLES[table].pk} = ?`).bind(id);
}

// Reminder keys only matter for the day they were sent, so 30 days of them is plenty.
export function pruneSent(db, nowMs) {
  return db.prepare('DELETE FROM sent WHERE at_ms < ?').bind(nowMs - 30 * 864e5).run();
}

export async function exportAll(db) {
  const results = await db.batch(ALL_TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`)));
  const tables = {};
  ALL_TABLES.forEach((t, i) => {
    tables[t] = results[i].results;
  });
  return { exported_at: new Date().toISOString(), tables };
}
