// Settings pages: term, free time, reminders, backup and this device. Fields autosave on change (saveSetting).
// Breaks are swipe rows with an add form. Same ops, messages, confirms and toasts as web/js/settings.js.
import { API_URL, getKey, queue, setKey, subscribePush, syncStatus } from '../../js/api.js';
import { newId } from '../../js/ops.js';
import { addDays, torontoNow } from '../../js/rules.js';
import { esc, f7, toast } from './kit.js';
import { dateField, fieldList, numberField, setError, textField, timeField } from './fields.js';
import { clamp, hint, swipeRow, titled } from './settings-activities.js';

const MAX_MIN = 720;
const SYNC = { saving: 'Saving', ok: 'Synced', offline: 'Offline', error: "Can't save right now", badkey: 'Key not accepted' };
const now = () => torontoNow(Number(localStorage.nz2_now) || Date.now());
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

const actList = (rows) => `<div class="list list-strong inset list-dividers"><ul>${rows}</ul></div>`;
const actItem = (act, title, cls = '') => `<li class="item-content" data-act="${act}"><div class="item-inner"><div class="item-title${cls ? ` ${cls}` : ''}">${esc(title)}</div></div></li>`;
const footer = (text) => `<div class="block-footer">${esc(text)}</div>`;

// ---- pages ----

export function termBody(state) {
  const s = state.settings;
  const breaks = [...state.breaks]
    .sort((x, y) => x.start_date.localeCompare(y.start_date))
    .map((b) => swipeRow('breaks', b.id, `<div class="item-content swipeout-content"><div class="item-inner"><div class="item-title">${esc(b.label || 'Break')}</div>`
      + `<div class="item-subtitle">${esc(`${b.start_date} – ${b.end_date}`)}</div></div></div>`)).join('')
    || hint('No breaks.');
  const add = fieldList(textField('label', 'Label') + dateField('start', 'Starts') + dateField('end', 'Ends'), ' data-add="break"')
    + '<div class="nz-btnrow"><button class="button button-fill" type="button" data-act="add-break">Add break</button></div>';
  return fieldList(dateField('term_start', 'Starts', s.term_start || '') + dateField('term_end', 'Ends', s.term_end || ''), ' data-save="setting"')
    + titled('Breaks', breaks) + add;
}

export function freeBody(state) {
  const s = state.settings;
  return fieldList(numberField('base_min', 'Base minutes a day', s.base_min, 0, MAX_MIN)
    + numberField('workout_min', 'Workout minutes', s.workout_min, 0, MAX_MIN), ' data-save="setting"')
    + footer('Study and projects earn 1×, class time 0.5×, a workout earns its minutes, and habits earn nothing.');
}

export function remindersBody(state) {
  const s = state.settings;
  return actList(actItem('notify', 'Turn on notifications', 'nz-add'))
    + fieldList(timeField('nudge_time', 'Nudge time', s.nudge_time || '') + timeField('due_alert_time', 'Deadline alert', s.due_alert_time || ''), ' data-save="setting"');
}

export function backupBody(state) {
  const b = state.backup || {};
  // Weekly runs on Sundays, so a last good backup more than 8 days back means the job has stopped.
  const overdue = b.last_ok && b.last_ok < addDays(now().date, -8);
  const note = overdue ? `Weekly backup is overdue. Last one: ${show(b.last_ok)}.`
    : b.last_error ? `Last weekly backup failed: ${show(b.last_error)}`
      : b.last_ok ? `Last weekly backup: ${show(b.last_ok)}` : 'No weekly backup yet.';
  return actList(actItem('backup', 'Download backup', 'nz-add')) + footer(note);
}

export function deviceBody() {
  const version = document.querySelector('meta[name="version"]')?.content || '';
  const info = (title, after) => `<li class="item-content"><div class="item-inner"><div class="item-title">${esc(title)}</div><div class="item-after">${esc(after)}</div></div></li>`;
  return actList(info('Sync', SYNC[syncStatus()] || '') + info('Version', version) + actItem('key', 'Change key'));
}

// ---- writes ----

// Autosaves one setting. Term dates must not end before they start; a blank value is refused.
export function saveSetting(el) {
  const box = el.closest('[data-save]');
  const key = el.dataset.f;
  setError(box, key, '');
  const raw = el.value.trim();
  if (!raw) { setError(box, key, 'Enter a value'); return; }
  const value = el.type === 'number' ? clamp(raw, 0) : raw;
  if (key === 'term_start' || key === 'term_end') {
    const start = key === 'term_start' ? value : box.querySelector('[data-f="term_start"]').value;
    const end = key === 'term_end' ? value : box.querySelector('[data-f="term_end"]').value;
    if (start && end && end < start) { setError(box, 'term_end', 'Ends is before the start'); return; }
  }
  if (!queue({ op: 'setting', key, value })) setError(box, key, 'Enter a valid value');
}

// Reads the add form's values (passed in by settings.js) and queues a break. Shows the message under a field when it is wrong.
function addBreak(pageEl, v) {
  const box = pageEl.querySelector('[data-add="break"]');
  setError(box, 'start', v.start ? '' : 'Pick a start date');
  setError(box, 'end', !v.end ? 'Pick an end date' : v.start && v.end < v.start ? 'End is before the start' : '');
  if (!v.start || !v.end || v.end < v.start) return;
  queue({ op: 'put', table: 'breaks', row: { id: newId(), start_date: v.start, end_date: v.end, label: v.label.trim() || null } });
}

// Downloads the full backup as a .json file. The key goes in a header only.
async function downloadBackup() {
  try {
    const res = await fetch(`${API_URL}/backup`, { headers: { Authorization: `Bearer ${getKey()}` }, cache: 'no-store' });
    if (!res.ok) { toast("Couldn't download the backup. Try again."); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `never-zero-backup-${now().date}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    toast("Couldn't download the backup. Check the connection.");
  }
}

// Runs from the tap: requestPermission must be the first async call, inside the user gesture.
async function turnOnNotifications() {
  if (!('PushManager' in window) || !('Notification' in window)) {
    toast('Add the app to your Home Screen first');
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    toast('Notifications are blocked. Allow them in iPhone Settings.');
    return;
  }
  if (permission !== 'granted') {
    toast('Notifications are not on yet.');
    return;
  }
  try {
    await subscribePush();
    toast('Notifications are on');
  } catch {
    toast("Couldn't turn on notifications. Check the connection.");
  }
}

function changeKey() {
  f7.dialog.confirm('Remove the key from this device? You will need to paste it again.', 'Change key', () => setKey(''));
}

export const MORE_ACTIONS = {
  'add-break': (el, state, pageEl, form) => addBreak(pageEl, form),
  notify: () => turnOnNotifications(),
  backup: () => downloadBackup(),
  key: () => changeKey(),
};
