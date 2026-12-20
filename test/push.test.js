import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendPush } from '../worker/src/push.js';

const { subtle } = globalThis.crypto;
const b64u = (buf) => Buffer.from(buf).toString('base64url');

// Real VAPID and client keys, so the library builds a genuine encrypted request; only the network call is stubbed.
async function keys() {
  const vapid = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const client = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return {
    VAPID_PUBLIC: b64u(new Uint8Array(await subtle.exportKey('raw', vapid.publicKey))),
    VAPID_PRIVATE: (await subtle.exportKey('jwk', vapid.privateKey)).d,
    p256dh: b64u(new Uint8Array(await subtle.exportKey('raw', client.publicKey))),
    auth: b64u(crypto.getRandomValues(new Uint8Array(16))),
  };
}

test('sendPush counts 2xx, deletes a 410 subscriber and survives a 500', async () => {
  const k = await keys();
  const rows = ['https://push.test/ok', 'https://push.test/gone', 'https://push.test/broken'].map((endpoint) => ({
    endpoint, p256dh: k.p256dh, auth: k.auth,
  }));
  const deleted = [];
  const env = {
    VAPID_PUBLIC: k.VAPID_PUBLIC,
    VAPID_PRIVATE: k.VAPID_PRIVATE,
    DB: {
      prepare: (sql) => {
        const stmt = {
          endpoint: null,
          bind(endpoint) { stmt.endpoint = endpoint; return stmt; },
          all: async () => ({ results: rows }),
          run: async () => { if (sql.startsWith('DELETE')) deleted.push(stmt.endpoint); return {}; },
        };
        return stmt;
      },
    },
  };
  const status = { 'https://push.test/ok': 201, 'https://push.test/gone': 410, 'https://push.test/broken': 500 };
  const stub = async (url) => new Response(null, { status: status[url] });

  const accepted = await sendPush(env, { title: 't', body: 'b', url: 'https://example.test/' }, stub);
  assert.equal(accepted, 1);
  assert.deepEqual(deleted, ['https://push.test/gone']);
});
