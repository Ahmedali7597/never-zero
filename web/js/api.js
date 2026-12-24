// Local-first state: the last server state plus an outbox of ops the server has not confirmed.
// The UI always reads the server state with the outbox replayed on top.
import { applyOp, newId, validateOp } from './ops.js';

export const API_URL = localStorage.getItem('nz2_api') || 'https://never-zero.nz-ahmed.workers.dev';
// Public half of the VAPID pair. The private half is a Worker secret.
export const VAPID_PUBLIC = 'BN2015WesqWPWxb3fE2moH5rVbb57FZWheAbWV8eDfrXm_pR4bURNfNQbv8m0g4df-pTNQDdPk_1p9vfqFyLHTo';

const STORE = 'nz2';
const RETRY_MS = 20000;
const listeners = new Set();
let data = load();
let net = 'ok'; // 'ok' | 'offline' (no reply) | 'error' (server said no) | 'badkey' (401), from the last request
let inflight = null;

// Items saved before qids were added are bare ops. They are wrapped here, and
// anything that no longer validates is dropped.
function migrate(item) {
  if (item && item.qid && item.op && typeof item.op === 'object') return item;
  const op = validateOp(item);
  return op ? { qid: newId(), op } : null;
}

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE));
    if (d && typeof d === 'object') {
      const outbox = (Array.isArray(d.outbox) ? d.outbox : []).map(migrate).filter(Boolean);
      return { key: d.key || '', state: d.state || null, outbox };
    }
  } catch { /* corrupt or missing: start empty */ }
  return { key: '', state: null, outbox: [] };
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(data)); } catch { /* storage full: keep in memory */ }
}

function notify() {
  for (const fn of listeners) fn();
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getKey() {
  return data.key;
}

// Trims the key and strips a pasted '#k=' link fragment.
export function setKey(key) {
  let k = String(key ?? '').trim();
  const i = k.indexOf('#k=');
  if (i !== -1) k = k.slice(i + 3).trim();
  data.key = k;
  net = 'ok';
  save();
  notify();
  return sync();
}

// 'nokey' | 'saving' | 'ok' | 'offline' | 'error' | 'badkey'
export function syncStatus() {
  if (!data.key) return 'nokey';
  if (inflight) return 'saving';
  return net;
}

// Server state with the outbox replayed. null until the first successful sync.
export function getState() {
  if (!data.state) return null;
  const s = structuredClone(data.state);
  for (const item of data.outbox) if (item?.op) applyOp(s, item.op);
  return s;
}

// Validates, stores and sends one op. A put must carry the FULL row: validateOp
// drops a put that is missing a NOT NULL column. Each outbox item has its own qid,
// so a confirmed item is removed by id even if another tab changed the outbox.
export function queue(op) {
  const clean = validateOp(op);
  if (!clean) return false;
  data.outbox.push({ qid: newId(), op: clean });
  save();
  notify();
  sync();
  return true;
}

function call(path, body) {
  return fetch(API_URL + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${data.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
}

// Sends the outbox to POST /ops (which returns the new state), or GET /state when there is nothing to send.
// Re-sending a batch is safe: the server treats repeated puts and tick-ons as no-ops.
export function sync() {
  if (!data.key) return Promise.resolve();
  if (inflight) return inflight;
  const batch = data.outbox.slice();
  const sent = new Set(batch.map((item) => item.qid));
  const send = batch.length > 0;
  inflight = call(send ? '/ops' : '/state', send ? { ops: batch.map((item) => item.op) } : null)
    .then(async (res) => {
      if (res.status === 401) { net = 'badkey'; return; }
      if (!res.ok) { net = 'error'; return; }
      data.state = await res.json();
      data.outbox = data.outbox.filter((item) => !sent.has(item.qid));
      net = 'ok';
    })
    .catch(() => { net = 'offline'; })
    .finally(() => {
      inflight = null;
      save();
      notify();
      if (net === 'ok' && data.outbox.length) sync();
    });
  return inflight;
}

function keyBytes(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// Reuses this phone's push subscription (or creates one) and saves it on the Worker. Throws on failure.
// Notification permission must already be granted.
export async function subscribePush() {
  // Always the site's main worker, so the app and the preview under next/ share one subscription. Two would double every reminder.
  const main = await navigator.serviceWorker.getRegistration(new URL('../', import.meta.url).href);
  const reg = main?.active ? main : await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  }
  const res = await call('/push/subscribe', sub.toJSON());
  if (!res.ok) throw new Error('subscribe_failed');
}

// Browser events that drive sync and pick up changes made in another tab.
export function startSync() {
  addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  addEventListener('storage', (e) => {
    if (e.key === STORE) { data = load(); notify(); }
  });
  // ponytail: fixed 20 s retry while offline or erroring, no backoff.
  setInterval(() => { if (net === 'offline' || net === 'error') sync(); }, RETRY_MS);
  sync();
}
