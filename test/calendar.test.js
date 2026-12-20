import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventFor, syncDirtyDeadlines } from '../worker/src/calendar.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CAL_ID = 'cal@example.test';

// Throwaway RSA key, generated per run. No real key is used.
async function makeServiceAccount() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString('base64')}\n-----END PRIVATE KEY-----\n`;
  return JSON.stringify({ client_email: 'sa@example.test', private_key: pem, token_uri: TOKEN_URL });
}
const GOOGLE_SA = await makeServiceAccount();

// Tiny fake D1: serves dirty rows and applies the statements calendar.js runs.
// all() returns copies, like a real read. `onWrite` runs before each write, so a test can edit or claim a row mid-sync.
// Rows carry their activity code directly, since the fake ignores the JOIN.
function fakeDb(rows, onWrite = () => {}) {
  return {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async all() {
          if (!sql.includes('d.due_at IS NOT NULL')) throw new Error('dirty filter missing from SELECT');
          const dirty = (r) => r.cal_dirty === 1 && (r.deleted === 1 || r.due_at != null);
          return { results: [...rows.values()].filter(dirty).map((r) => ({ ...r })) };
        },
        async run() {
          if (sql.startsWith('UPDATE deadlines SET cal_event_id')) {
            const [eventId, title, dueAt, kind, done, id, expected] = args;
            onWrite(rows);
            const r = rows.get(id);
            if (!r || (r.cal_event_id ?? null) !== (expected ?? null)) return { meta: { changes: 0 } };
            const same = r.title === title && r.due_at === dueAt && r.kind === kind && r.done === done && r.deleted === 0;
            r.cal_event_id = eventId;
            r.cal_dirty = same ? 0 : 1;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM deadlines')) rows.delete(args[0]);
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

// Fake Google: the token call always succeeds; calendar calls go to `handler`.
function fakeGoogle(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body, headers: init.headers });
    if (url === TOKEN_URL) {
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
    }
    return handler(url, init);
  };
  return { calls, fetchImpl };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const env = (db) => ({ GOOGLE_SA, GOOGLE_CALENDAR_ID: CAL_ID, DB: db });
const calendarCalls = (calls) => calls.filter((c) => c.url !== TOKEN_URL);

test('assignment ends at due_at and starts 30 minutes before, across midnight', () => {
  const ev = eventFor({ kind: 'assignment', title: 'Essay', code: 'CS101', due_at: '2026-12-22T00:10', done: 0 });
  assert.equal(ev.summary, 'CS101 Essay');
  assert.deepEqual(ev.start, { dateTime: '2026-12-21T23:40:00', timeZone: 'America/Toronto' });
  assert.deepEqual(ev.end, { dateTime: '2026-12-22T00:10:00', timeZone: 'America/Toronto' });
});

test('exam runs 2 hours from due_at with the Exam prefix', () => {
  const ev = eventFor({ kind: 'exam', title: 'Midterm', code: 'MATH1', due_at: '2026-12-20T09:00', done: 0 });
  assert.equal(ev.summary, 'Exam: MATH1 Midterm');
  assert.equal(ev.start.dateTime, '2026-12-20T09:00:00');
  assert.equal(ev.end.dateTime, '2026-12-20T11:00:00');
});

test('done adds the Done prefix and a missing code leaves no leading space', () => {
  const ev = eventFor({ kind: 'assignment', title: 'Quiz', code: null, due_at: '2026-12-22T10:00', done: 1 });
  assert.equal(ev.summary, 'Done: Quiz');
});

test('insert stores the returned event id and clears cal_dirty', async () => {
  const rows = new Map([['d1', { id: 'd1', title: 'Essay', code: 'CS101', kind: 'assignment', due_at: '2026-12-22T23:59', done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }]]);
  const { calls, fetchImpl } = fakeGoogle(() => json({ id: 'evt1' }));
  await syncDirtyDeadlines(env(fakeDb(rows)), 5, fetchImpl);
  const [post] = calendarCalls(calls);
  assert.equal(post.method, 'POST');
  assert.ok(post.url.includes(`/calendars/${encodeURIComponent(CAL_ID)}/events`));
  assert.equal(JSON.parse(post.body).summary, 'CS101 Essay');
  assert.equal(rows.get('d1').cal_event_id, 'evt1');
  assert.equal(rows.get('d1').cal_dirty, 0);
});

test('a dirty row with an event is patched, and a 404 inserts it again', async () => {
  const rows = new Map([
    ['d1', { id: 'd1', title: 'Essay', code: 'CS101', kind: 'assignment', due_at: '2026-12-22T23:59', done: 1, deleted: 0, cal_event_id: 'old', cal_dirty: 1 }],
  ]);
  const { calls, fetchImpl } = fakeGoogle((url, init) => {
    if (init.method === 'PATCH') return json({ error: 'gone' }, 404);
    return json({ id: 'evt2' });
  });
  await syncDirtyDeadlines(env(fakeDb(rows)), 5, fetchImpl);
  const [patch, post] = calendarCalls(calls);
  assert.equal(patch.method, 'PATCH');
  assert.ok(patch.url.endsWith('/events/old'));
  assert.equal(post.method, 'POST');
  assert.equal(JSON.parse(post.body).summary, 'Done: CS101 Essay');
  assert.equal(rows.get('d1').cal_event_id, 'evt2');
  assert.equal(rows.get('d1').cal_dirty, 0);
});

test('a deleted row calls DELETE on its event, then removes the row', async () => {
  const rows = new Map([['d1', { id: 'd1', deleted: 1, cal_event_id: 'evt1', cal_dirty: 1 }]]);
  const { calls, fetchImpl } = fakeGoogle(() => new Response(null, { status: 204 }));
  await syncDirtyDeadlines(env(fakeDb(rows)), 5, fetchImpl);
  const [del] = calendarCalls(calls);
  assert.equal(del.method, 'DELETE');
  assert.ok(del.url.endsWith('/events/evt1'));
  assert.equal(rows.has('d1'), false);
});

test('a 404 on delete counts as done and the row is removed', async () => {
  const rows = new Map([['d1', { id: 'd1', deleted: 1, cal_event_id: 'evt1', cal_dirty: 1 }]]);
  const { fetchImpl } = fakeGoogle(() => new Response(null, { status: 404 }));
  await syncDirtyDeadlines(env(fakeDb(rows)), 5, fetchImpl);
  assert.equal(rows.has('d1'), false);
});

test('a 500 leaves cal_dirty=1 for the next run', async () => {
  const rows = new Map([['d1', { id: 'd1', title: 'Essay', kind: 'assignment', due_at: '2026-12-22T23:59', done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }]]);
  const { fetchImpl } = fakeGoogle(() => json({ error: 'boom' }, 500));
  await syncDirtyDeadlines(env(fakeDb(rows)), 5, fetchImpl);
  assert.equal(rows.get('d1').cal_dirty, 1);
  assert.equal(rows.get('d1').cal_event_id, null);
});

test('a row edited between the read and the write stays dirty, with the new event id stored', async () => {
  const rows = new Map([['d1', { id: 'd1', title: 'Essay', code: 'CS101', kind: 'assignment', due_at: '2026-12-22T23:59', done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }]]);
  const { fetchImpl } = fakeGoogle(() => json({ id: 'evt1' }));
  // The edit lands after the POST, just before the write that would clear cal_dirty.
  const onWrite = (store) => { store.get('d1').title = 'Essay v2'; };
  await syncDirtyDeadlines(env(fakeDb(rows, onWrite)), 5, fetchImpl);
  assert.equal(rows.get('d1').cal_event_id, 'evt1');
  assert.equal(rows.get('d1').cal_dirty, 1);
});

test('an insert that loses the race deletes the event it just created', async () => {
  const rows = new Map([['d1', { id: 'd1', title: 'Essay', code: 'CS101', kind: 'assignment', due_at: '2026-12-22T23:59', done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }]]);
  const { calls, fetchImpl } = fakeGoogle((url, init) => (init.method === 'POST' ? json({ id: 'evt-new' }) : new Response(null, { status: 204 })));
  // Another run stores its event id while our POST is in flight.
  const onWrite = (store) => { store.get('d1').cal_event_id = 'other'; };
  await syncDirtyDeadlines(env(fakeDb(rows, onWrite)), 5, fetchImpl);
  const del = calendarCalls(calls).find((c) => c.method === 'DELETE');
  assert.ok(del, 'expected a DELETE for the orphaned event');
  assert.ok(del.url.endsWith('/events/evt-new'));
  assert.equal(rows.get('d1').cal_event_id, 'other');
});

test('a dateless row is skipped and a dated row in the same run still syncs', async () => {
  const rows = new Map([
    ['dateless', { id: 'dateless', title: 'Someday', code: 'CS101', kind: 'assignment', due_at: null, done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }],
    ['dated', { id: 'dated', title: 'Essay', code: 'CS101', kind: 'assignment', due_at: '2026-12-22T23:59', done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }],
  ]);
  const { calls, fetchImpl } = fakeGoogle(() => json({ id: 'evt1' }));
  await syncDirtyDeadlines(env(fakeDb(rows)), 5, fetchImpl);
  const posts = calendarCalls(calls);
  assert.equal(posts.length, 1);
  assert.equal(JSON.parse(posts[0].body).summary, 'CS101 Essay');
  assert.equal(rows.get('dateless').cal_dirty, 1);
  assert.equal(rows.get('dated').cal_dirty, 0);
});

test('a malformed GOOGLE_SA is logged without any part of the secret', async () => {
  const rows = new Map([['d1', { id: 'd1', title: 'Essay', kind: 'assignment', due_at: '2026-12-22T23:59', done: 0, deleted: 0, cal_event_id: null, cal_dirty: 1 }]]);
  const { calls, fetchImpl } = fakeGoogle(() => json({ id: 'x' }));
  const realError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    await syncDirtyDeadlines({ GOOGLE_SA: '{"private_key":"SECRETPART', GOOGLE_CALENDAR_ID: CAL_ID, DB: fakeDb(rows) }, 5, fetchImpl);
  } finally {
    console.error = realError;
  }
  assert.ok(logged.length > 0, 'expected the failure to be logged');
  assert.equal(JSON.stringify(logged).includes('SECRETPART'), false);
  assert.equal(calls.length, 0);
  assert.equal(rows.get('d1').cal_dirty, 1);
});

test('missing secrets means no fetch at all', async () => {
  const rows = new Map([['d1', { id: 'd1', cal_dirty: 1, deleted: 0 }]]);
  const { calls, fetchImpl } = fakeGoogle(() => json({ id: 'x' }));
  await syncDirtyDeadlines({ DB: fakeDb(rows) }, 5, fetchImpl);
  assert.equal(calls.length, 0);
  assert.equal(rows.get('d1').cal_dirty, 1);
});
