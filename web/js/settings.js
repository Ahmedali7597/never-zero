// Settings tab: a root list of rows, each pushing a page. The current page is a module variable, not the URL.
// Pages with a field autosave on change. Add and deadline forms use a sheet with a Save button.
import { API_URL, getKey, getState, queue, setKey, subscribePush, syncStatus } from './api.js';
import { newId, validateOp } from './ops.js';
import { closeSheet, esc, openSheet, swipeToDelete, toast } from './ui.js';
import { safeColor } from './logsheet.js';
import { parseKg } from './health.js';
import { addDays, clock12, torontoNow } from './rules.js';
import {
  colourField, dateField, numberField, pickColour, readFields, selectField, setError, textField, timeField, weekdayField, WEEKDAYS,
} from './forms.js';

const MAX_MIN = 720;
const FREQ = [['daily', 'Daily'], ...Array.from({ length: 7 }, (_, i) => [String(i + 1), `${i + 1} ${i === 0 ? 'time' : 'times'} a week`])];
const KIND = { assignment: 'Assignment', exam: 'Exam' };
const LABEL = { course: 'Course', project: 'Project', habit: 'Habit' };
const LIST_PAGE = { course: 'courses', project: 'projects', habit: 'habits' };
const LIST_TITLE = { courses: 'Courses', projects: 'Projects', habits: 'Habits' };
const SYNC = { saving: 'Saving', ok: 'Synced', offline: 'Offline', error: "Can't save right now", badkey: 'Key not accepted' };

let page = 'root'; // 'root' | 'courses' | 'course:<id>' | 'projects' | 'habits' | 'term' | 'free' | 'reminders' | 'health' | 'backup' | 'device'
let mount = null; // the view element, set by bindSettings

const pageId = () => page.split(':')[1] || '';
const live = (state, type) => state.activities.filter((a) => a.type === type && !a.archived).sort((x, y) => x.sort - y.sort);
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

// ---- markup helpers ----

const back = (to, label) => `<div class="subhead"><button class="back" type="button" data-go="${to}">‹ ${esc(label)}</button></div>`;
const group = (rows) => `<section class="sec"><div class="group">${rows}</div></section>`;
const section = (title, rows, foot = '') => `<section class="sec">${title ? `<h2>${esc(title)}</h2>` : ''}<div class="group">${rows}</div>${foot ? `<p class="foot">${esc(foot)}</p>` : ''}</section>`;
const navRow = (to, name, meta = '') => `<button class="row" type="button" data-go="${to}"><span class="name">${esc(name)}</span>${meta ? `<span class="meta">${esc(meta)}</span>` : ''}<span class="chev" aria-hidden="true">›</span></button>`;
const actRow = (act, name, extra = '') => `<button class="row${extra}" type="button" data-act="${act}"><span class="name">${esc(name)}</span></button>`;
const dot = (a) => {
  const c = safeColor(a.color);
  return `<span class="cdot"${c ? ` style="--c:${c}"` : ''}></span>`;
};

// ---- pages ----

function rootPage(state) {
  const count = (t) => live(state, t).length;
  // A plain link, so the preview opens without typing its address. It goes away at the switch-over.
  const preview = '<a class="row" href="next/" style="color:inherit;text-decoration:none"><span class="name">Try the new design</span><span class="chev" aria-hidden="true">›</span></a>';
  return group(preview) + group(navRow('courses', 'Courses', String(count('course'))) + navRow('projects', 'Projects', String(count('project'))) + navRow('habits', 'Habits', String(count('habit'))))
    + group(navRow('term', 'Term') + navRow('free', 'Free time'))
    + group(navRow('reminders', 'Reminders') + navRow('health', 'Health plan'))
    + group(navRow('backup', 'Backup') + navRow('device', 'This device'));
}

function listPage(state, type) {
  const rows = live(state, type).map((a, i, list) => {
    const meta = type === 'habit'
      ? [a.tick_only ? 'Tick' : 'Timed', a.per_week ? `${a.per_week} a week` : 'Daily'].join(' · ')
      : (a.code || '');
    const id = esc(a.id);
    const move = type === 'course' ? '' : `<span class="mvs"><button class="mv" type="button" data-act="up" data-type="${type}" data-id="${id}" aria-label="Move up"${i === 0 ? ' disabled' : ''}>▲</button><button class="mv" type="button" data-act="down" data-type="${type}" data-id="${id}" aria-label="Move down"${i === list.length - 1 ? ' disabled' : ''}>▼</button></span>`;
    return `<div class="row"><button class="go" type="button" data-go="${type}:${id}">${dot(a)}<span class="name">${esc(a.name)}</span><span class="meta">${esc(meta)}</span><span class="chev" aria-hidden="true">›</span></button>${move}</div>`;
  }).join('');
  const add = `<div class="row addrow"><button class="go" type="button" data-act="add" data-type="${type}"><span class="name">Add ${esc(LABEL[type].toLowerCase())}</span></button></div>`;
  const title = LIST_TITLE[LIST_PAGE[type]];
  return back('root', 'Settings') + section(title, rows + add);
}

// Name, code (courses and projects) or type, minimum and frequency (habits), then colour.
function activityFields(a, type) {
  let html = textField('name', 'Name', a.name, 'Required');
  if (type === 'habit') {
    html += selectField('kind', 'Type', [['tick', 'Tick'], ['timed', 'Timed']], a.tick_only ? 'tick' : 'timed');
    html += numberField('min', 'Minimum minutes', a.min_minutes || 0, 0, MAX_MIN);
    html += selectField('freq', 'Frequency', FREQ, a.per_week ? String(a.per_week) : 'daily');
  } else {
    html += textField('code', 'Code', a.code || '');
  }
  return html + colourField(a.color);
}

function classSection(state, a) {
  const times = state.class_times
    .filter((c) => c.activity_id === a.id)
    .sort((x, y) => x.weekday - y.weekday || x.start.localeCompare(y.start));
  const rows = times.map((c) => `<div class="entry" data-swipe="class_times" data-id="${esc(c.id)}"><div class="ein row"><span class="name">${esc(WEEKDAYS[c.weekday - 1])} ${esc(clock12(c.start))}–${esc(clock12(c.end))}</span></div><button class="edel" type="button">Delete</button></div>`).join('');
  const add = `<section class="sec"><div class="group" data-add="class">${weekdayField('weekday', 'Day', 1)}${timeField('start', 'Starts', '09:00')}${timeField('end', 'Ends', '11:00')}</div><button class="btn wide" type="button" data-act="add-class" data-id="${esc(a.id)}">Add class time</button></section>`;
  return section('Class times', rows || '<p class="empty">No class times yet.</p>') + add;
}

function deadlineSection(state, a) {
  const list = state.deadlines
    .filter((d) => d.activity_id === a.id)
    .sort((x, y) => x.due_at.localeCompare(y.due_at));
  const rows = list.map((d) => `<button class="row" type="button" data-dl="${esc(d.id)}"><span class="rb"><span class="name">${esc(d.title)}</span><span class="meta">${esc(KIND[d.kind] || d.kind)} · ${esc(`${d.due_at.slice(0, 10)} ${clock12(d.due_at.slice(11, 16))}`)}${d.done ? ' · done' : ''}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join('');
  const add = `<button class="row addrow" type="button" data-act="add-dl" data-id="${esc(a.id)}"><span class="name">Add deadline</span></button>`;
  return section('Deadlines', rows + add);
}

function activityPage(state, type, id) {
  const a = state.activities.find((x) => x.id === id && x.type === type);
  if (!a) {
    page = LIST_PAGE[type];
    return listPage(state, type);
  }
  const list = LIST_PAGE[type];
  const fields = `<section class="sec"><div class="group" data-save="activity" data-id="${esc(a.id)}">${activityFields(a, type)}</div></section>`;
  const archive = group(`<button class="row danger" type="button" data-act="archive" data-id="${esc(a.id)}"><span class="name">Archive</span></button>`);
  const extra = type === 'course' ? classSection(state, a) + deadlineSection(state, a) : '';
  return back(list, LIST_TITLE[list]) + fields + extra + archive;
}

function termPage(state) {
  const s = state.settings;
  const breaks = [...state.breaks]
    .sort((x, y) => x.start_date.localeCompare(y.start_date))
    .map((b) => `<div class="entry" data-swipe="breaks" data-id="${esc(b.id)}"><div class="ein row"><span class="name">${esc(b.label || 'Break')}</span><span class="meta">${esc(b.start_date)} – ${esc(b.end_date)}</span></div><button class="edel" type="button">Delete</button></div>`)
    .join('');
  return back('root', 'Settings')
    + group(`<div data-save="setting">${dateField('term_start', 'Starts', s.term_start || '')}${dateField('term_end', 'Ends', s.term_end || '')}</div>`)
    + section('Breaks', breaks || '<p class="empty">No breaks.</p>')
    + `<section class="sec"><div class="group" data-add="break">${textField('label', 'Label')}${dateField('start', 'Starts')}${dateField('end', 'Ends')}</div><button class="btn wide" type="button" data-act="add-break">Add break</button></section>`;
}

function freePage(state) {
  const s = state.settings;
  return back('root', 'Settings')
    + group(`<div data-save="setting">${numberField('base_min', 'Base minutes a day', s.base_min, 0, MAX_MIN)}${numberField('workout_min', 'Workout minutes', s.workout_min, 0, MAX_MIN)}</div>`)
    + `<section class="sec"><p class="foot">Study and projects earn 1×, class time 0.5×, a workout earns its minutes, and habits earn nothing.</p></section>`;
}

function remindersPage(state) {
  const s = state.settings;
  return back('root', 'Settings')
    + group(actRow('notify', 'Turn on notifications'))
    + group(`<div data-save="setting">${timeField('nudge_time', 'Nudge time', s.nudge_time || '')}${timeField('due_alert_time', 'Deadline alert', s.due_alert_time || '')}</div>`);
}

const DAY_OPTIONS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => [String(i), d]);
const titled = (title, body) => `<section class="sec">${title ? `<h2>${esc(title)}</h2>` : ''}${body}</section>`;

const bySort = (list) => [...list].sort((x, y) => x.sort - y.sort);
const NEW_STORE = '__new';
const SAVE_KIND = { meals: 'meal', shop_items: 'shop', cook_sections: 'cook' };
const HEALTH_LABEL = { meals: 'meal', shop_items: 'grocery item', cook_sections: 'cook section' };
const stepsField = (value) => `<div class="frow"><span class="flab">Steps, one per line</span>`
  + `<textarea data-f="steps" rows="8">${esc(value)}</textarea><span class="ferr" data-err="steps" hidden></span></div>`;
const addButton = (act, label) => `<button class="btn wide" type="button" data-act="${act}">${label}</button>`;

// One editable row: a swipe-to-delete header with its name, then its fields, which autosave as a block.
function healthBlock(table, id, name, fields) {
  return `<div class="group"><div class="entry" data-swipe="${table}" data-id="${esc(id)}"><div class="ein row"><span class="name">${esc(name || 'Untitled')}</span></div><button class="edel" type="button">Delete</button></div>`
    + `<div data-save="${SAVE_KIND[table]}" data-id="${esc(id)}">${fields}</div></div>`;
}

// Health plan editor: the plan settings, then meals, grocery items and cook sections with add and delete.
function healthPage(state) {
  const s = state.settings;
  const plan = `<div class="group" data-save="health">${textField('start_kg', 'Start kg', String(s.start_kg ?? ''))}`
    + `${textField('goal_kg', 'Goal kg', String(s.goal_kg ?? ''))}${selectField('shop_day', 'Shop day', DAY_OPTIONS, String(s.shop_day ?? 0))}`
    + `${dateField('health_from', 'Starts', s.health_from || '')}</div>`;
  const meals = bySort(state.meals).map((m) => healthBlock('meals', m.id, m.title,
    `${textField('title', 'Meal', m.title)}${textField('what', 'What', m.what || '')}${numberField('kcal', 'Kcal', m.kcal ?? '', 0, 3000)}`)).join('')
    + addButton('add-meal', 'Add meal');
  const items = bySort(state.shop_items).map((it) => healthBlock('shop_items', it.id, it.title,
    `${textField('store', 'Store', it.store || '')}${textField('title', 'Item', it.title)}${textField('qty', 'Amount', it.qty || '')}`)).join('')
    + addButton('add-item', 'Add grocery item');
  const cook = bySort(state.cook_sections).map((c) => healthBlock('cook_sections', c.id, c.title,
    `${textField('title', 'Title', c.title)}${stepsField(c.steps || '')}`)).join('')
    + addButton('add-section', 'Add cook section');
  return back('root', 'Settings') + titled('Plan', plan) + titled('Meals', meals) + titled('Groceries', items) + titled('Cook steps', cook);
}

function backupPage(state) {
  const b = state.backup || {};
  // Weekly runs on Sundays, so a last good backup more than 8 days back means the job has stopped.
  const overdue = b.last_ok && b.last_ok < addDays(torontoNow(Date.now()).date, -8);
  const note = overdue ? `Weekly backup is overdue. Last one: ${show(b.last_ok)}.`
    : b.last_error ? `Last weekly backup failed: ${show(b.last_error)}`
    : b.last_ok ? `Last weekly backup: ${show(b.last_ok)}` : 'No weekly backup yet.';
  return back('root', 'Settings') + group(actRow('backup', 'Download backup')) + `<section class="sec"><p class="foot">${esc(note)}</p></section>`;
}

function devicePage() {
  const version = document.querySelector('meta[name="version"]')?.content || '';
  const sync = SYNC[syncStatus()] || '';
  return back('root', 'Settings') + group(
    `<div class="row"><span class="name">Sync</span><span class="meta">${esc(sync)}</span></div>`
    + `<div class="row"><span class="name">Version</span><span class="meta">${esc(version)}</span></div>`
    + actRow('key', 'Change key'),
  );
}

const PAGES = {
  root: rootPage,
  courses: (s) => listPage(s, 'course'),
  projects: (s) => listPage(s, 'project'),
  habits: (s) => listPage(s, 'habit'),
  course: (s, id) => activityPage(s, 'course', id),
  project: (s, id) => activityPage(s, 'project', id),
  habit: (s, id) => activityPage(s, 'habit', id),
  term: termPage,
  free: freePage,
  reminders: remindersPage,
  health: healthPage,
  backup: backupPage,
  device: devicePage,
};

export function renderSettings(state) {
  const [kind, id] = page.split(':');
  return (PAGES[kind] || PAGES.root)(state, id);
}

// ---- navigation and writes ----

function paint() {
  const state = getState();
  if (!mount || !state) return;
  mount.innerHTML = renderSettings(state);
  bindSettings(mount);
}

function go(to) {
  page = to;
  document.getElementById('scroll').scrollTop = 0;
  paint();
}

// Rounds and clamps to lo..720. A blank or bad value becomes lo.
function clamp(raw, lo) {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(MAX_MIN, Math.max(lo, n)) : lo;
}

// Builds the full activity row from the form. Returns the put op, or null with the message shown.
function commitActivity(box, base, v) {
  if (!v.name.trim()) { setError(box, 'name', 'Enter a name'); return null; }
  const row = { ...base, name: v.name.trim(), color: v.color || null };
  if (base.type === 'habit') {
    const tick = v.kind === 'tick';
    row.tick_only = tick ? 1 : 0;
    if (!tick) row.min_minutes = clamp(v.min, 1); // tick habits do not use the minimum: keep it
    row.per_week = v.freq === 'daily' ? null : Number(v.freq);
  } else {
    row.code = v.code?.trim() || null;
  }
  const op = { op: 'put', table: 'activities', row };
  if (!validateOp(op)) { setError(box, 'name', 'Check this field'); return null; }
  setError(box, 'name', '');
  return op;
}

function saveActivity(box) {
  const a = getState().activities.find((x) => x.id === box.dataset.id);
  if (!a) return;
  const op = commitActivity(box, a, readFields(box));
  if (op) queue(op);
}

function saveSetting(el) {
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

const HEALTH_TABLE = { meal: 'meals', shop: 'shop_items', cook: 'cook_sections' };
const HEALTH_FIELDS = {
  meals: (v) => ({ what: v.what.trim() || null, kcal: v.kcal.trim() || null }),
  shop_items: (v) => ({ store: v.store.trim() || null, qty: v.qty.trim() || null }),
  cook_sections: (v) => ({ steps: v.steps.trim() || null }),
};

// Plan settings. Weights use the same reading as the Health tab: 30..200 kg, a comma decimal is fine.
function saveHealthSetting(el) {
  const box = el.closest('[data-save]');
  const key = el.dataset.f;
  setError(box, key, '');
  const raw = el.value.trim();
  if (!raw) { setError(box, key, 'Enter a value'); return; }
  if (key.endsWith('_kg')) {
    const kg = parseKg(raw);
    if (kg === null) { setError(box, key, 'Enter a weight from 30 to 200 kg'); return; }
    if (!queue({ op: 'setting', key, value: kg })) setError(box, key, 'Enter a weight from 30 to 200 kg');
    return;
  }
  if (!queue({ op: 'setting', key, value: raw })) setError(box, key, 'Enter a valid value');
}

// Checks one meal, grocery item or cook section and returns the full row, or null with the message shown.
function healthRow(box, table, base, v) {
  const title = v.title.trim();
  setError(box, 'title', title ? '' : 'Enter a title');
  if (!title) return null;
  if (table === 'meals') {
    setError(box, 'what', '');
    setError(box, 'kcal', '');
    if (v.what.trim().length > 200) { setError(box, 'what', 'Keep it to 200 characters or fewer'); return null; }
    const kcal = v.kcal.trim();
    if (kcal !== '' && !(/^\d+$/.test(kcal) && Number(kcal) <= 3000)) { setError(box, 'kcal', 'Enter whole kcal from 0 to 3000'); return null; }
  }
  setError(box, 'steps', '');
  if (table === 'cook_sections' && v.steps.length > 4000) { setError(box, 'steps', 'Too long: 4000 characters at most'); return null; }
  const row = { ...base, title, ...HEALTH_FIELDS[table](v) };
  if (!validateOp({ op: 'put', table, row })) { setError(box, 'title', 'Check this field'); return null; }
  return row;
}

// An existing row autosaves its block on change.
function saveHealthRow(box, table) {
  const base = getState()[table].find((r) => r.id === box.dataset.id);
  if (!base) return;
  const row = healthRow(box, table, base, readFields(box));
  if (row) queue({ op: 'put', table, row });
}

const storeNames = (state) => [...new Set(bySort(state.shop_items).map((it) => it.store).filter(Boolean))];
const SHEET_FIELDS = {
  meals: () => textField('title', 'Meal', '', 'Required') + textField('what', 'What') + numberField('kcal', 'Kcal', '', 0, 3000),
  shop_items: () => {
    const stores = storeNames(getState());
    const options = [...stores, NEW_STORE].map((n) => [n, n === NEW_STORE ? 'New store' : n]);
    return selectField('store_pick', 'Store', options, stores[0] || NEW_STORE)
      + textField('store_new', 'New store name')
      + textField('title', 'Item', '', 'Required') + textField('qty', 'Amount');
  },
  cook_sections: () => textField('title', 'Title', '', 'Required') + stepsField(''),
};

// Queues a new row from the add sheet. Returns true when it was queued.
function addHealthRow(body, table, sort) {
  const v = readFields(body);
  if (table === 'shop_items') {
    if (v.store_pick === NEW_STORE && !v.store_new.trim()) { setError(body, 'store_new', 'Enter a store name'); return false; }
    v.store = v.store_pick === NEW_STORE ? v.store_new.trim() : v.store_pick;
  }
  const row = healthRow(body, table, { id: newId(), sort }, v);
  if (!row) return false;
  queue({ op: 'put', table, row });
  return true;
}

function openHealthSheet(table) {
  const sort = Math.max(0, ...getState()[table].map((r) => r.sort)) + 1;
  openSheet({
    title: `New ${HEALTH_LABEL[table]}`,
    html: `<div class="group">${SHEET_FIELDS[table]()}</div><button class="btn wide" type="button" data-add-new>Add</button>`,
    bind: (body) => {
      body.onclick = (e) => {
        if (e.target.closest('[data-add-new]') && addHealthRow(body, table, sort)) closeSheet();
      };
    },
  });
}

function openAddSheet(type) {
  const state = getState();
  const sort = Math.max(0, ...state.activities.filter((a) => a.type === type).map((a) => a.sort)) + 1;
  const base = { id: newId(), type, name: '', code: null, color: '#007AFF', tick_only: 0, min_minutes: 0, sort, archived: 0, per_week: null };
  openSheet({
    title: `New ${LABEL[type].toLowerCase()}`,
    html: `<div class="group">${activityFields(base, type)}</div><button class="btn wide" type="button" data-add-new>Add</button>`,
    bind: (body) => {
      body.onclick = (e) => {
        const sw = e.target.closest('[data-color]');
        if (sw) { pickColour(sw); return; }
        if (!e.target.closest('[data-add-new]')) return;
        const op = commitActivity(body, base, readFields(body));
        if (!op) return;
        page = `${type}:${op.row.id}`;
        queue(op);
        closeSheet();
      };
    },
  });
}

function archive(state, id) {
  const a = state.activities.find((x) => x.id === id);
  if (!a) return;
  page = LIST_PAGE[a.type];
  queue({ op: 'del', table: 'activities', id });
  toast('Archived', () => queue({ op: 'put', table: 'activities', row: { ...a, archived: 0 } }));
}

// Swaps the item with its neighbour, then renumbers sort 1..n for the active list.
function move(state, type, id, dir) {
  const list = live(state, type);
  const i = list.findIndex((a) => a.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((a, k) => {
    if (a.sort !== k + 1) queue({ op: 'put', table: 'activities', row: { ...a, sort: k + 1 } });
  });
}

function addClass(v, courseId) {
  const box = mount.querySelector('[data-add="class"]');
  setError(box, 'start', v.start ? '' : 'Pick a start time');
  setError(box, 'end', !v.end ? 'Pick an end time' : v.start && v.end <= v.start ? 'End must be after the start' : '');
  if (!v.start || !v.end || v.end <= v.start) return;
  queue({ op: 'put', table: 'class_times', row: { id: newId(), activity_id: courseId, weekday: Number(v.weekday), start: v.start, end: v.end } });
}

function addBreak(v) {
  const box = mount.querySelector('[data-add="break"]');
  setError(box, 'start', v.start ? '' : 'Pick a start date');
  setError(box, 'end', !v.end ? 'Pick an end date' : v.start && v.end < v.start ? 'End is before the start' : '');
  if (!v.start || !v.end || v.end < v.start) return;
  queue({ op: 'put', table: 'breaks', row: { id: newId(), start_date: v.start, end_date: v.end, label: v.label.trim() || null } });
}

// Deletes a row and offers an undo that re-puts the full row.
function removeRow(table, id) {
  const row = getState()[table].find((r) => r.id === id);
  if (!row) return;
  queue({ op: 'del', table, id });
  toast('Deleted', () => queue({ op: 'put', table, row }));
}

function openDeadlineSheet(state, dlId, courseId) {
  const course = state.activities.find((a) => a.id === courseId);
  if (!course) return;
  const d = state.deadlines.find((x) => x.id === dlId) || null;
  const [date = '', time = ''] = (d?.due_at || '').split('T');
  const html = `<div class="group">${textField('title', 'Title', d?.title || '')}${dateField('date', 'Date', date)}${timeField('time', 'Time', time)}${selectField('kind', 'Type', [['assignment', 'Assignment'], ['exam', 'Exam']], d?.kind || 'assignment')}${textField('note', 'Note', d?.note || '')}</div>`
    + '<button class="btn wide" type="button" data-save-dl>Save</button>'
    + (d ? '<button class="btn wide stop" type="button" data-del-dl>Delete deadline</button>' : '');
  openSheet({
    title: d ? 'Deadline' : 'New deadline',
    sub: course.name,
    color: safeColor(course.color),
    html,
    bind: (body) => {
      body.onclick = (e) => {
        if (e.target.closest('[data-del-dl]')) {
          removeRow('deadlines', d.id);
          closeSheet();
        } else if (e.target.closest('[data-save-dl]')) {
          saveDeadline(body, d, course.id);
        }
      };
    },
  });
}

function saveDeadline(body, d, courseId) {
  const v = readFields(body);
  const title = v.title.trim();
  setError(body, 'title', title ? '' : 'Enter a title');
  setError(body, 'date', v.date ? '' : 'Pick a date');
  setError(body, 'time', v.time ? '' : 'Pick a time');
  if (!title || !v.date || !v.time) return;
  const row = {
    ...(d || {}), id: d?.id || newId(), activity_id: courseId, title, due_at: `${v.date}T${v.time}`,
    kind: v.kind, note: v.note.trim() || null, done: d?.done ? 1 : 0,
  };
  const op = { op: 'put', table: 'deadlines', row };
  if (!validateOp(op)) { setError(body, 'title', 'Check this field'); return; }
  queue(op);
  closeSheet();
}

// Downloads the full backup as a .json file. The key goes in a header only.
async function downloadBackup() {
  try {
    const res = await fetch(`${API_URL}/backup`, { headers: { Authorization: `Bearer ${getKey()}` }, cache: 'no-store' });
    if (!res.ok) { toast("Couldn't download the backup. Try again."); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `never-zero-backup-${torontoNow(Date.now()).date}.json`;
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

const ACTIONS = {
  add: (el) => openAddSheet(el.dataset.type),
  up: (el, state) => move(state, el.dataset.type, el.dataset.id, -1),
  down: (el, state) => move(state, el.dataset.type, el.dataset.id, 1),
  archive: (el, state) => archive(state, el.dataset.id),
  'add-class': (el, state, form) => addClass(form, el.dataset.id),
  'add-break': (el, state, form) => addBreak(form),
  'add-dl': (el, state) => openDeadlineSheet(state, '', el.dataset.id),
  'add-meal': () => openHealthSheet('meals'),
  'add-item': () => openHealthSheet('shop_items'),
  'add-section': () => openHealthSheet('cook_sections'),
  notify: () => turnOnNotifications(),
  backup: () => downloadBackup(),
  key: () => {
    if (!confirm('Remove the key from this device? You will need to paste it again.')) return;
    setKey('');
  },
};

const FORM_OF = { 'add-class': '[data-add="class"]', 'add-break': '[data-add="break"]' };

function onClick(e) {
  const el = e.target.closest('[data-go],[data-act],[data-color],[data-dl]');
  if (!el) return;
  // Read the add form first: blurring can release a held render that rebuilds it.
  const form = FORM_OF[el.dataset.act] ? readFields(mount.querySelector(FORM_OF[el.dataset.act])) : null;
  // A focused field commits (change) before the page is rebuilt. Otherwise its typed value is lost.
  if (document.activeElement && mount.contains(document.activeElement)) document.activeElement.blur();
  if (el.hasAttribute('data-go')) return go(el.dataset.go);
  if (el.hasAttribute('data-color')) return pickColour(el);
  if (el.hasAttribute('data-dl')) return openDeadlineSheet(getState(), el.dataset.dl, pageId());
  ACTIONS[el.dataset.act]?.(el, getState(), form);
}

function onChange(e) {
  const box = e.target.closest('[data-save]');
  if (!box) return;
  const kind = box.dataset.save;
  if (kind === 'setting') saveSetting(e.target);
  else if (kind === 'health') saveHealthSetting(e.target);
  else if (HEALTH_TABLE[kind]) saveHealthRow(box, HEALTH_TABLE[kind]);
  else saveActivity(box);
}

// Keeps focus on a pressed button so the field's change lands before the click, not in a render between.
function onMouseDown(e) {
  if (e.target.closest('button')) e.preventDefault();
}

// Called by app.js after every render, and on each page change.
export function bindSettings(root) {
  mount = root;
  root.onclick = onClick;
  root.onchange = onChange;
  root.onmousedown = onMouseDown;
  root.querySelectorAll('[data-swipe]').forEach((el) => swipeToDelete(el, () => removeRow(el.dataset.swipe, el.dataset.id)));
}
