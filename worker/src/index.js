// HTTP entry point: CORS, key check and routes. The scheduled hook sends the reminders that are due this minute.
import { loadState, applyOps, exportAll, pruneSent } from './db.js';
import { torontoNow, withinWindow, addDays } from '../../web/js/rules.js';
import { prayerTimes } from './prayer.js';
import { dueReminders, overBudget } from './cron.js';
import { APP_URL, parseSubscription, sendPush } from './push.js';
import { syncDirtyDeadlines } from './calendar.js';
import { weeklyBackup } from './backup.js';

const ALLOWED_ORIGINS = ['https://ahmedali7597.github.io', 'http://localhost:8080'];

function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
  if (ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// Length is not secret, so it can exit early; the byte compare does not stop early.
function sameKey(given, expected) {
  if (typeof expected !== 'string' || expected === '' || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function bearerKey(request) {
  const m = /^Bearer\s+(.*)$/.exec(request.headers.get('Authorization') || '');
  return m ? m[1].trim() : '';
}

// Reminder keys sent today. Every key ends with the date, so one suffix match finds them.
async function sentKeysToday(db, date) {
  const { results } = await db.prepare('SELECT key FROM sent WHERE key LIKE ?').bind(`%:${date}`).all();
  return new Set(results.map((r) => r.key));
}

async function markSent(db, key) {
  await db.prepare('INSERT INTO sent (key, at_ms) VALUES (?, ?) ON CONFLICT(key) DO NOTHING')
    .bind(key, Date.now()).run();
}

// Sends one reminder and marks it sent only if at least one subscriber accepted it, so a later minute can retry.
// ponytail: the send and the sent insert are not atomic. A crash between them repeats the reminder inside the window; accepted.
async function deliver(env, reminder) {
  const accepted = await sendPush(env, { title: reminder.title, body: reminder.body, url: APP_URL });
  if (accepted > 0) await markSent(env.DB, reminder.key);
}

// Free time over budget, checked after an /ops that put a free entry. Runs under waitUntil.
async function overBudgetPush(env, state) {
  try {
    const now = torontoNow(Date.now());
    const reminder = overBudget(state, now, await sentKeysToday(env.DB, now.date));
    if (reminder) await deliver(env, reminder);
  } catch (err) {
    console.error('over_budget_push_failed', err);
  }
}

// An entry put for the free activity, as the client sent it (raw, before validation).
const isFreeEntryPut = (op) => op?.op === 'put' && op.table === 'entries' && op.row?.activity_id === 'free';

// Loads only what the reminder windows need: settings always, today's entries and course data only near nudge time, deadlines only near due time.
async function runReminders(env, nowMs) {
  const db = env.DB;
  const now = torontoNow(nowMs);
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  for (const r of results) settings[r.key] = r.value === null ? null : JSON.parse(r.value);

  const prayer = { [now.date]: prayerTimes(now.date) };
  const inNudge = withinWindow(now.time, settings.nudge_time);
  const inDue = withinWindow(now.time, settings.due_alert_time);
  const inPrayer = Object.values(prayer[now.date]).some((t) => withinWindow(now.time, t));
  if (!inNudge && !inDue && !inPrayer) return;

  const state = {
    settings, prayer, activities: [], class_times: [], class_skips: [], breaks: [],
    entries: [], ticks: [], deadlines: [],
  };
  const sent = await sentKeysToday(db, now.date);
  if (inNudge) {
    const [activities, classTimes, classSkips, breaks, entries, ticks] = await db.batch([
      db.prepare('SELECT * FROM activities WHERE archived = 0'),
      db.prepare('SELECT * FROM class_times'),
      db.prepare('SELECT * FROM class_skips WHERE date = ?').bind(now.date),
      db.prepare('SELECT * FROM breaks'),
      db.prepare('SELECT * FROM entries WHERE date = ?').bind(now.date),
      db.prepare('SELECT * FROM ticks WHERE date = ?').bind(now.date),
    ]);
    Object.assign(state, {
      activities: activities.results,
      class_times: classTimes.results,
      class_skips: classSkips.results,
      breaks: breaks.results,
      entries: entries.results,
      ticks: ticks.results,
    });
  }
  if (inDue) {
    const tomorrow = addDays(now.date, 1);
    const { results: deadlines } = await db.prepare(
      'SELECT * FROM deadlines WHERE deleted = 0 AND done = 0 AND due_at LIKE ?',
    ).bind(`${tomorrow}T%`).all();
    state.deadlines = deadlines;
  }

  for (const r of dueReminders(state, now, sent)) {
    try {
      await deliver(env, r);
    } catch (err) {
      console.error('reminder_failed', r.key, err);
    }
  }
}

// Sunday 03:00 Toronto, once per date. Marked sent only after a success, so a failure retries in the same window.
async function runBackupIfDue(env, nowMs) {
  const now = torontoNow(nowMs);
  if (now.weekday !== 7 || !withinWindow(now.time, '03:00')) return;
  const key = `backup:${now.date}`;
  if ((await sentKeysToday(env.DB, now.date)).has(key)) return;
  const { ok } = await weeklyBackup(env, now.date);
  if (ok) await markSent(env.DB, key);
}

async function route(request, env, url, cors, ctx) {
  if (request.method === 'GET' && url.pathname === '/state') {
    return json(await loadState(env.DB), 200, cors);
  }
  if (request.method === 'POST' && url.pathname === '/ops') {
    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.ops)) return json({ error: 'bad_body' }, 400, cors);
    try {
      await applyOps(env.DB, body.ops);
      ctx.waitUntil(syncDirtyDeadlines(env, 5));
      const state = await loadState(env.DB);
      if (body.ops.some(isFreeEntryPut)) ctx.waitUntil(overBudgetPush(env, state));
      return json(state, 200, cors);
    } catch (err) {
      console.error('ops_failed', err);
      return json({ error: 'ops_failed' }, 500, cors);
    }
  }
  if (request.method === 'POST' && url.pathname === '/push/subscribe') {
    const sub = parseSubscription(await request.json().catch(() => null));
    if (!sub) return json({ error: 'bad_body' }, 400, cors);
    await env.DB.prepare(
      'INSERT INTO push_subs (endpoint, p256dh, auth) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth',
    ).bind(sub.endpoint, sub.p256dh, sub.auth).run();
    return json({ ok: true }, 200, cors);
  }
  if (request.method === 'GET' && url.pathname === '/backup') {
    const today = torontoNow(Date.now()).date;
    return json(await exportAll(env.DB), 200, {
      ...cors,
      'Content-Disposition': `attachment; filename="never-zero-${today}.json"`,
    });
  }
  if (request.method === 'POST' && url.pathname === '/backup/run') {
    try {
      return json(await weeklyBackup(env, torontoNow(Date.now()).date), 200, cors);
    } catch {
      console.error('backup_failed');
      return json({ ok: false, error: 'backup_failed' }, 500, cors);
    }
  }
  return json({ error: 'not_found' }, 404, cors);
}

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request.headers.get('Origin') || '');
    // Preflight carries no key, so it is answered before the auth check.
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!sameKey(bearerKey(request), env.APP_KEY)) return json({ error: 'bad_key' }, 401, cors);
    return route(request, env, new URL(request.url), cors, ctx);
  },

  async scheduled(_event, env) {
    try {
      await runReminders(env, Date.now());
    } catch (err) {
      console.error('reminders_failed', err);
    }
    try {
      await syncDirtyDeadlines(env, 10);
    } catch (err) {
      console.error('calendar_sync_failed', err);
    }
    try {
      await runBackupIfDue(env, Date.now());
    } catch (err) {
      console.error('backup_failed', err);
    }
    // Cron runs every minute, so the 03:30 window runs this up to 5 times a day; the DELETE is cheap and idempotent.
    try {
      if (withinWindow(torontoNow(Date.now()).time, '03:30')) await pruneSent(env.DB, Date.now());
    } catch (err) {
      console.error('prune_sent_failed', err);
    }
  },
};
