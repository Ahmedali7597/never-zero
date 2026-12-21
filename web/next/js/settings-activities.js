// Settings: courses, projects and habits. Lists, detail pages (fields autosave, class times, deadlines),
// add and deadline sheets. Same ops, validation messages and undo toasts as web/js/settings.js.
import { getState, queue } from '../../js/api.js';
import { newId, validateOp } from '../../js/ops.js';
import { clock12 } from '../../js/rules.js';
import { shortDate, WEEKDAYS } from './format.js';
import { esc, f7, toast } from './kit.js';
import { safeColor } from './rings.js';
import { colourField, dateField, fieldList, numberField, pickColour, readFields, selectField, setError, textField, timeField, weekdayField } from './fields.js';

const MAX_MIN = 720;
const FREQ = [['daily', 'Daily'], ...Array.from({ length: 7 }, (_, i) => [String(i + 1), `${i + 1} ${i === 0 ? 'time' : 'times'} a week`])];
const KIND = { assignment: 'Assignment', exam: 'Exam' };
const LABEL = { course: 'Course', project: 'Project', habit: 'Habit' };

export const live = (state, type) => state.activities.filter((a) => a.type === type && !a.archived).sort((x, y) => x.sort - y.sort);
export const activityName = (state, type, id) => state?.activities.find((x) => x.id === id && x.type === type)?.name || LABEL[type];
const viewEl = () => f7.views.get('#view-settings');
const dot = (a) => {
  const c = safeColor(a.color);
  return `<span class="cdot"${c ? ` style="--c:${c}"` : ''}></span>`;
};

// ---- pages ----

// Lists of one type. Projects and habits can be moved up or down; courses keep their order.
export function listBody(state, type) {
  const rows = live(state, type).map((a, i, list) => {
    const meta = type === 'habit'
      ? [a.tick_only ? 'Tick' : 'Timed', a.per_week ? `${a.per_week} a week` : 'Daily'].join(' · ')
      : (a.code || '');
    const id = esc(a.id);
    const move = type === 'course' ? '' : `<span class="nz-mv"><button class="nz-mvb" type="button" data-act="up" data-type="${type}" data-id="${id}" aria-label="Move up"${i === 0 ? ' disabled' : ''}>▲</button><button class="nz-mvb" type="button" data-act="down" data-type="${type}" data-id="${id}" aria-label="Move down"${i === list.length - 1 ? ' disabled' : ''}>▼</button></span>`;
    return `<li class="item-content"><div class="item-inner nz-row"><a class="nz-go" href="/settings/${type}/${id}/">${dot(a)}<span class="nz-text"><span class="nz-name">${esc(a.name)}</span>${meta ? `<span class="nz-meta">${esc(meta)}</span>` : ''}</span></a>${move}</div></li>`;
  }).join('');
  const add = `<li class="item-content" data-act="add" data-type="${type}"><div class="item-inner"><div class="item-title nz-add">Add ${esc(LABEL[type].toLowerCase())}</div></div></li>`;
  return `<div class="list media-list list-strong inset list-dividers"><ul>${rows}${add}</ul></div>`;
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

export const titled = (title, rows) => `<div class="block-title">${esc(title)}</div><div class="list media-list list-strong inset list-dividers"><ul>${rows}</ul></div>`;
export const hint = (text) => `<li class="item-content"><div class="item-inner"><div class="item-title nz-muted">${esc(text)}</div></div></li>`;
export const swipeRow = (table, id, content) => `<li class="swipeout" data-swipe="${table}" data-id="${esc(id)}">${content}<div class="swipeout-actions-right"><a class="swipeout-delete" role="button">Delete</a></div></li>`;

function classSection(state, a) {
  const times = state.class_times
    .filter((c) => c.activity_id === a.id)
    .sort((x, y) => x.weekday - y.weekday || x.start.localeCompare(y.start));
  const rows = times.map((c) => swipeRow('class_times', c.id,
    `<div class="item-content swipeout-content"><div class="item-inner"><div class="item-title">${esc(`${WEEKDAYS[c.weekday - 1]} ${clock12(c.start)} – ${clock12(c.end)}`)}</div></div></div>`)).join('')
    || hint('No class times yet.');
  const form = fieldList(weekdayField('weekday', 'Day', 1) + timeField('start', 'Starts', '09:00') + timeField('end', 'Ends', '11:00'), ' data-add="class"')
    + `<div class="nz-btnrow"><button class="button button-fill" type="button" data-act="add-class" data-id="${esc(a.id)}">Add class time</button></div>`;
  return titled('Class times', rows) + form;
}

function deadlineSection(state, a) {
  const list = state.deadlines
    .filter((d) => d.activity_id === a.id)
    .sort((x, y) => x.due_at.localeCompare(y.due_at));
  const rows = list.map((d) => swipeRow('deadlines', d.id,
    `<div class="item-content swipeout-content" role="button" data-dl="${esc(d.id)}" data-course="${esc(a.id)}"><div class="item-inner"><div class="item-title">${esc(d.title)}</div>`
    + `<div class="item-subtitle">${esc(`${KIND[d.kind] || d.kind} · ${shortDate(d.due_at.slice(0, 10))}, ${clock12(d.due_at.slice(11, 16))}${d.done ? ' · done' : ''}`)}</div></div></div>`)).join('')
    + `<li class="item-content" data-act="add-dl" data-id="${esc(a.id)}"><div class="item-inner"><div class="item-title nz-add">Add deadline</div></div></li>`;
  return titled('Deadlines', rows);
}

// Detail page of one activity. Fields autosave on change; courses also list class times and deadlines.
export function activityBody(state, type, id) {
  const a = state.activities.find((x) => x.id === id && x.type === type);
  if (!a) return '<div class="nz-empty">This one is gone.</div>';
  const fields = fieldList(activityFields(a, type), ` data-save="activity" data-id="${esc(a.id)}"`);
  const extra = type === 'course' ? classSection(state, a) + deadlineSection(state, a) : '';
  const archive = `<div class="list list-strong inset list-dividers"><ul><li class="item-content" data-act="archive" data-id="${esc(a.id)}"><div class="item-inner"><div class="item-title nz-danger">Archive</div></div></li></ul></div>`;
  return fields + extra + archive;
}

// ---- checks and writes ----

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

// Rounds and clamps to lo..720. A blank or bad value becomes lo.
export function clamp(raw, lo) {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(MAX_MIN, Math.max(lo, n)) : lo;
}

// Autosave for a detail page's fields.
export function saveActivity(box) {
  const a = getState().activities.find((x) => x.id === box.dataset.id);
  if (!a) return;
  const op = commitActivity(box, a, readFields(box));
  if (op) queue(op);
}

function addClass(pageEl, v, courseId) {
  const box = pageEl.querySelector('[data-add="class"]');
  setError(box, 'start', v.start ? '' : 'Pick a start time');
  setError(box, 'end', !v.end ? 'Pick an end time' : v.start && v.end <= v.start ? 'End must be after the start' : '');
  if (!v.start || !v.end || v.end <= v.start) return;
  queue({ op: 'put', table: 'class_times', row: { id: newId(), activity_id: courseId, weekday: Number(v.weekday), start: v.start, end: v.end } });
}

// Deletes a row and offers an undo that re-puts the full row.
export function removeRow(table, id) {
  const row = getState()[table].find((r) => r.id === id);
  if (!row) return;
  queue({ op: 'del', table, id });
  toast('Deleted', () => queue({ op: 'put', table, row }));
}

// Archive hides the activity (the del op on activities sets archived) and goes back to its list.
function archive(state, id) {
  const a = state.activities.find((x) => x.id === id);
  if (!a) return;
  queue({ op: 'del', table: 'activities', id });
  toast('Archived', () => queue({ op: 'put', table: 'activities', row: { ...a, archived: 0 } }));
  viewEl().router.back();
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

// ---- sheets ----

// A Framework7 sheet with a navbar. onClick(event, sheet) gets every click inside it.
export function formSheet(title, html, onClick) {
  const sheet = f7.sheet.create({
    content: `<div class="sheet-modal nz-form"><div class="navbar"><div class="navbar-bg"></div><div class="navbar-inner"><div class="title">${esc(title)}</div><div class="right"><a class="link sheet-close">Done</a></div></div></div><div class="sheet-modal-inner"><div class="page-content">${html}</div></div></div>`,
    swipeToClose: true,
    backdrop: true,
    push: false,
    destroyOnClose: true,
  });
  sheet.el.addEventListener('click', (e) => onClick(e, sheet));
  sheet.open();
  return sheet;
}

const SAVE = '<div class="nz-btnrow"><button class="button button-fill" type="button" data-add-new>Add</button></div>';

function openAddSheet(type) {
  const state = getState();
  const sort = Math.max(0, ...state.activities.filter((a) => a.type === type).map((a) => a.sort)) + 1;
  const base = { id: newId(), type, name: '', code: null, color: '#007AFF', tick_only: 0, min_minutes: 0, sort, archived: 0, per_week: null };
  formSheet(`New ${LABEL[type].toLowerCase()}`, fieldList(activityFields(base, type)) + SAVE, (e, sheet) => {
    const sw = e.target.closest('[data-color]');
    if (sw) { pickColour(sw); return; }
    if (!e.target.closest('[data-add-new]')) return;
    const op = commitActivity(sheet.el, base, readFields(sheet.el));
    if (!op) return;
    queue(op);
    sheet.close();
    viewEl().router.navigate(`/settings/${type}/${op.row.id}/`);
  });
}

// Adds or edits one deadline. d is the existing row, or null for a new one.
export function openDeadlineSheet(state, dlId, courseId) {
  const course = state.activities.find((a) => a.id === courseId);
  if (!course) return;
  const d = state.deadlines.find((x) => x.id === dlId) || null;
  const [date = '', time = ''] = (d?.due_at || '').split('T');
  const html = fieldList(textField('title', 'Title', d?.title || '') + dateField('date', 'Date', date) + timeField('time', 'Time', time)
    + selectField('kind', 'Type', [['assignment', 'Assignment'], ['exam', 'Exam']], d?.kind || 'assignment') + textField('note', 'Note', d?.note || ''))
    + '<div class="nz-btnrow"><button class="button button-fill" type="button" data-save-dl>Save</button></div>'
    + (d ? '<div class="nz-btnrow"><button class="button button-fill color-red" type="button" data-del-dl>Delete deadline</button></div>' : '');
  formSheet(d ? 'Deadline' : 'New deadline', html, (e, sheet) => {
    if (e.target.closest('[data-del-dl]')) {
      removeRow('deadlines', d.id);
      sheet.close();
    } else if (e.target.closest('[data-save-dl]')) {
      saveDeadline(sheet, d, course.id);
    }
  });
}

function saveDeadline(sheet, d, courseId) {
  const box = sheet.el;
  const v = readFields(box);
  const title = v.title.trim();
  setError(box, 'title', title ? '' : 'Enter a title');
  setError(box, 'date', v.date ? '' : 'Pick a date');
  setError(box, 'time', v.time ? '' : 'Pick a time');
  if (!title || !v.date || !v.time) return;
  const row = {
    ...(d || {}), id: d?.id || newId(), activity_id: courseId, title, due_at: `${v.date}T${v.time}`,
    kind: v.kind, note: v.note.trim() || null, done: d?.done ? 1 : 0,
  };
  const op = { op: 'put', table: 'deadlines', row };
  if (!validateOp(op)) { setError(box, 'title', 'Check this field'); return; }
  queue(op);
  sheet.close();
}

// Actions from the buttons on list and detail pages. Each gets the element, the state, its page and the class form values.
export const ACTIONS = {
  add: (el) => openAddSheet(el.dataset.type),
  up: (el, state) => move(state, el.dataset.type, el.dataset.id, -1),
  down: (el, state) => move(state, el.dataset.type, el.dataset.id, 1),
  archive: (el, state) => archive(state, el.dataset.id),
  'add-class': (el, state, pageEl, form) => addClass(pageEl, form, el.dataset.id),
  'add-dl': (el, state) => openDeadlineSheet(state, '', el.dataset.id),
};
