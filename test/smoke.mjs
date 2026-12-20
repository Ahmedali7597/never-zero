// Smoke test against a running worker. Start it with `npx wrangler dev` in worker/, then run `node test/smoke.mjs`.
const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const KEY = process.env.KEY ?? 'dev-key';
const APP = 'https://ahmedali7597.github.io';

const run = Date.now().toString(36);
const today = new Date().toISOString().slice(0, 10);

function check(cond, msg) {
  if (!cond) {
    console.error(`smoke FAIL: ${msg}`);
    process.exit(1);
  }
}

const authed = (origin = APP) => ({
  Authorization: `Bearer ${KEY}`,
  'Content-Type': 'application/json',
  Origin: origin,
});

async function postOps(ops) {
  const res = await fetch(`${BASE}/ops`, {
    method: 'POST',
    headers: authed(),
    body: JSON.stringify({ ops }),
  });
  check(res.status === 200, `POST /ops gave ${res.status}`);
  return res.json();
}

// 1. No key gives 401
let res = await fetch(`${BASE}/state`);
check(res.status === 401, `no key: expected 401, got ${res.status}`);

// 2. Right key gives state
res = await fetch(`${BASE}/state`, { headers: authed() });
check(res.status === 200, `with key: expected 200, got ${res.status}`);
let state = await res.json();
check(state.settings.base_min === 120, `base_min should be 120, got ${state.settings.base_min}`);

// 3. The same entry put twice gives one entry
const entry = { op: 'put', table: 'entries', row: { id: `smoke-${run}`, date: today, activity_id: 'free', minutes: 30 } };
await postOps([entry]);
state = await postOps([entry]);
const count = state.entries.filter((e) => e.id === `smoke-${run}`).length;
check(count === 1, `repeated entry put: expected 1 row, got ${count}`);
// Remove it again, so running this against the live Worker doesn't use up real free time.
state = await postOps([{ op: 'del', table: 'entries', id: `smoke-${run}` }]);
check(!state.entries.some((e) => e.id === `smoke-${run}`), 'smoke entry should be gone after del');

// 4. A del on a deadline removes it from state
const dl = `smoke-dl-${run}`;
state = await postOps([{ op: 'put', table: 'deadlines', row: { id: dl, title: 'smoke', due_at: `${today}T19:00` } }]);
check(state.deadlines.some((d) => d.id === dl), 'deadline should appear after put');
state = await postOps([{ op: 'del', table: 'deadlines', id: dl }]);
check(!state.deadlines.some((d) => d.id === dl), 'deadline should disappear after del');

// 5. Unknown origin gets no Access-Control-Allow-Origin
res = await fetch(`${BASE}/state`, { headers: authed('https://evil.example') });
check(res.headers.get('access-control-allow-origin') === null, 'evil origin must get no ACAO header');

// 6. Allowed origin gets its own ACAO header
res = await fetch(`${BASE}/state`, { headers: authed(APP) });
check(res.headers.get('access-control-allow-origin') === APP, 'app origin should get ACAO header');

console.log('smoke ok');
