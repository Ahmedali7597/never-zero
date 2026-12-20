// Weekly export of all data to the private backup repo, one JSON file per date.
import { exportAll } from './db.js';

const API = 'https://api.github.com/repos/Ahmedali7597/never-zero-backup/contents';
const enc = new TextEncoder();

function base64(bytes) {
  // 32 KB chunks: one char per byte is slow, and one apply() over the whole array can overflow the stack.
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'never-zero',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function saveSetting(db, key, value) {
  await db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).bind(key, JSON.stringify(value)).run();
}

// Returns an error code, or null on success. The file's sha is needed to overwrite it.
async function putBackup(env, date, fetchImpl) {
  const url = `${API}/${date}.json`;
  const headers = githubHeaders(env.GH_BACKUP_TOKEN);
  const current = await fetchImpl(url, { headers });
  let sha;
  if (current.status === 200) sha = (await current.json()).sha;
  else if (current.status !== 404) return `github_${current.status}`;

  // push_subs holds each subscription's keys, which would let anyone push to the phone, so it stays out of the backup.
  // ponytail: the whole export is built in memory. Fine for one person's data; the Contents API caps a file near 100 MB, so split by table if it grows.
  const { exported_at, tables: { push_subs, ...tables } } = await exportAll(env.DB);
  const body = {
    message: `backup ${date}`,
    content: base64(enc.encode(JSON.stringify({ exported_at, tables }))),
  };
  if (sha) body.sha = sha;
  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.ok ? null : `github_${res.status}`;
}

// Saves the outcome to settings for the Settings screen. Never logs or stores the token or a response body.
export async function weeklyBackup(env, date, fetchImpl = fetch) {
  let error = null;
  if (!env.GH_BACKUP_TOKEN) {
    error = 'no_token';
  } else {
    try {
      error = await putBackup(env, date, fetchImpl);
    } catch {
      error = 'backup_failed';
    }
  }
  if (error) {
    await saveSetting(env.DB, 'backup_last_error', error);
    return { ok: false, error };
  }
  await saveSetting(env.DB, 'backup_last_ok', date);
  await saveSetting(env.DB, 'backup_last_error', null);
  return { ok: true, error: null };
}
