// Web push: store subscriptions and send a payload to every one of them.
import { buildPushPayload } from '@block65/webcrypto-web-push';

export const APP_URL = 'https://ahmedali7597.github.io/never-zero/';
// A reminder is for the next hour; a phone that was off longer should not get it late.
const TTL_SECONDS = 3600;

// Returns { endpoint, p256dh, auth } for a PushSubscription.toJSON() body, or null when it is not usable.
export function parseSubscription(body) {
  const endpoint = body?.endpoint;
  const p256dh = body?.keys?.p256dh;
  const auth = body?.keys?.auth;
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (!p256dh || !auth) return null;
  try {
    if (new URL(endpoint).protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return { endpoint, p256dh, auth };
}

// Sends to every stored subscription and returns how many push services accepted it (2xx).
// A 404 or 410 means the subscription is gone, so it is deleted. Any other failure is logged and skipped,
// so the rest still get the message.
export async function sendPush(env, payload, fetchImpl = fetch) {
  const vapid = { subject: APP_URL, publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE };
  const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs').all();
  const data = JSON.stringify(payload);
  let accepted = 0;
  for (const row of results) {
    try {
      const sub = { endpoint: row.endpoint, expirationTime: null, keys: { p256dh: row.p256dh, auth: row.auth } };
      const request = await buildPushPayload({ data, options: { ttl: TTL_SECONDS } }, sub, vapid);
      const res = await fetchImpl(row.endpoint, request);
      if (res.status >= 200 && res.status < 300) {
        accepted++;
      } else if (res.status === 404 || res.status === 410) {
        await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(row.endpoint).run();
      } else {
        console.error('push_rejected', res.status);
      }
    } catch (err) {
      console.error('push_failed', err);
    }
  }
  return accepted;
}
