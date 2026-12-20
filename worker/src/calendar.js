// One-way sync of deadlines to Google Calendar. A row stays cal_dirty=1 until its event is written,
// so a failed call is retried on the next run.
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars';
const TZ = 'America/Toronto';

const enc = new TextEncoder();
let cached = null; // { sa, token, until } where until is epoch seconds, 5 minutes before Google's expiry

const b64u = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function pemToDer(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function googleToken(env, fetchImpl = fetch) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.sa === env.GOOGLE_SA && now < cached.until) return cached.token;

  // A parse error can quote part of the key, so it is replaced with a fixed message.
  let sa;
  try {
    sa = JSON.parse(env.GOOGLE_SA);
  } catch {
    throw new Error('google_sa_invalid');
  }
  const header = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = b64u(enc.encode(JSON.stringify({
    iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600,
  })));
  const input = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    'pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(input));
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${input}.${b64u(new Uint8Array(sig))}`,
    }),
  });
  if (!res.ok) throw new Error(`google_token_${res.status}`);
  const body = await res.json();
  cached = { sa: env.GOOGLE_SA, token: body.access_token, until: now + body.expires_in - 300 };
  return body.access_token;
}

// ponytail: wall-clock math ignores DST; a deadline on a DST-change night may be off by an hour.
// Returns 'YYYY-MM-DDTHH:MM:00' for the minute `min` minutes after the wall-clock minute `wall`.
function shift(wall, min) {
  const d = new Date(`${wall}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + min);
  return `${d.toISOString().slice(0, 16)}:00`;
}

// Pure: the Calendar event body for one deadline row (code is joined from activities, may be null).
export function eventFor(d) {
  const exam = d.kind === 'exam';
  const wall = d.due_at.slice(0, 16);
  const start = exam ? `${wall}:00` : shift(wall, -30);
  const end = exam ? shift(wall, 120) : `${wall}:00`;
  const label = [d.code, d.title].filter(Boolean).join(' ');
  const summary = `${d.done ? 'Done: ' : ''}${exam ? 'Exam: ' : ''}${label}`;
  return {
    summary,
    start: { dateTime: start, timeZone: TZ },
    end: { dateTime: end, timeZone: TZ },
  };
}

function calendarCall(env, token, method, eventId, body, fetchImpl) {
  const cal = encodeURIComponent(env.GOOGLE_CALENDAR_ID);
  const id = eventId ? `/${encodeURIComponent(eventId)}` : '';
  return fetchImpl(`${EVENTS_URL}/${cal}/events${id}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Stores the event id only if the row still holds `expectedId` (the one we read), so a second run cannot
// overwrite it. cal_dirty clears only if the row still matches what we synced; an edit made mid-sync keeps it dirty.
// Returns the rows changed: 0 means the write lost the race.
async function storeEvent(db, d, eventId, expectedId) {
  const res = await db.prepare(
    `UPDATE deadlines SET cal_event_id = ?, cal_dirty = CASE WHEN title IS ? AND due_at IS ? AND kind IS ? AND done IS ? AND deleted = 0 THEN 0 ELSE 1 END
     WHERE id = ? AND cal_event_id IS ?`,
  ).bind(eventId, d.title, d.due_at, d.kind, d.done, d.id, expectedId).run();
  return res.meta.changes;
}

// Throws on any failure so the row stays dirty for the next run.
async function syncRow(env, db, token, d, fetchImpl) {
  if (d.deleted) {
    if (d.cal_event_id) {
      const res = await calendarCall(env, token, 'DELETE', d.cal_event_id, null, fetchImpl);
      if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`calendar_${res.status}`);
    }
    await db.prepare('DELETE FROM deadlines WHERE id = ?').bind(d.id).run();
    return;
  }
  if (d.cal_event_id) {
    const res = await calendarCall(env, token, 'PATCH', d.cal_event_id, eventFor(d), fetchImpl);
    if (res.ok) {
      await storeEvent(db, d, d.cal_event_id, d.cal_event_id);
      return;
    }
    // 404 or 410: the event was deleted in Google by hand, so insert it again below.
    if (res.status !== 404 && res.status !== 410) throw new Error(`calendar_${res.status}`);
  }
  const res = await calendarCall(env, token, 'POST', null, eventFor(d), fetchImpl);
  if (!res.ok) throw new Error(`calendar_${res.status}`);
  const { id } = await res.json();
  if ((await storeEvent(db, d, id, d.cal_event_id)) === 0) {
    // Another run stored its event first. Remove ours so there is no duplicate.
    // ponytail: a failed orphan delete leaves one duplicate event in Google; it is logged, not retried.
    try {
      const del = await calendarCall(env, token, 'DELETE', id, null, fetchImpl);
      if (!del.ok && del.status !== 404 && del.status !== 410) console.error('calendar_orphan_delete_failed', del.status);
    } catch (err) {
      console.error('calendar_orphan_delete_failed', err.message);
    }
  }
}

// Syncs up to `limit` dirty deadlines. Never throws: a calendar failure is logged and the rows retry next run.
export async function syncDirtyDeadlines(env, limit, fetchImpl = fetch) {
  if (!env.GOOGLE_SA || !env.GOOGLE_CALENDAR_ID) return;
  try {
    const { results } = await env.DB.prepare(
      'SELECT d.*, a.code AS code FROM deadlines d LEFT JOIN activities a ON a.id = d.activity_id WHERE d.cal_dirty = 1 AND (d.deleted = 1 OR d.due_at IS NOT NULL) LIMIT ?',
    ).bind(limit).all();
    if (!results.length) return;
    const token = await googleToken(env, fetchImpl);
    for (const d of results) {
      try {
        await syncRow(env, env.DB, token, d, fetchImpl);
      } catch (err) {
        console.error('calendar_sync_failed', d.id, err.message);
      }
    }
  } catch (err) {
    console.error('calendar_sync_failed', err.message);
  }
}
