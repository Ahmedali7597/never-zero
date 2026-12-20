// HTTP entry point: CORS, key check and routes. The cron hook is a no-op until its task.
import { loadState, applyOps, exportAll } from './db.js';
import { torontoNow } from '../../web/js/rules.js';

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

async function route(request, env, url, cors) {
  if (request.method === 'GET' && url.pathname === '/state') {
    return json(await loadState(env.DB), 200, cors);
  }
  if (request.method === 'POST' && url.pathname === '/ops') {
    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.ops)) return json({ error: 'bad_body' }, 400, cors);
    try {
      await applyOps(env.DB, body.ops);
      return json(await loadState(env.DB), 200, cors);
    } catch (err) {
      console.error('ops_failed', err);
      return json({ error: 'ops_failed' }, 500, cors);
    }
  }
  if (request.method === 'GET' && url.pathname === '/backup') {
    const today = torontoNow(Date.now()).date;
    return json(await exportAll(env.DB), 200, {
      ...cors,
      'Content-Disposition': `attachment; filename="never-zero-${today}.json"`,
    });
  }
  return json({ error: 'not_found' }, 404, cors);
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request.headers.get('Origin') || '');
    // Preflight carries no key, so it is answered before the auth check.
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!sameKey(bearerKey(request), env.APP_KEY)) return json({ error: 'bad_key' }, 401, cors);
    return route(request, env, new URL(request.url), cors);
  },

  async scheduled() {},
};
