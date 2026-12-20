// Log sheet: quick-log chips, a stepper, a note, the timer and today's entries. A Framework7 sheet.
// Same ops as web/js/logsheet.js. Dates are read at tap time, so a sheet left open past midnight logs to the new day.
import { clock12, freeBalance, timerMinutes, torontoNow } from '../../js/rules.js';
import { getState, queue } from '../../js/api.js';
import { newId } from '../../js/ops.js';
import { esc, f7, toast } from './kit.js';
import { fmt } from './format.js';
import { safeColor } from './rings.js';

const CHIPS = [[10, '10m'], [15, '15m'], [30, '30m'], [45, '45m'], [60, '1h'], [90, '1½h'], [120, '2h'], [180, '3h']];
const TYPE = { course: 'Course', project: 'Project', habit: 'Habit' };
let stepMin = 30; // kept across sheet opens; the stepper clamps it to 1..720, the same limit ops.js puts on entries
let sheet = null; // the Framework7 sheet this module opened

export function nowNow() {
  return torontoNow(Number(localStorage.nz2_now) || Date.now());
}

function addEntry(activityId, date, minutes, note) {
  queue({ op: 'put', table: 'entries', row: { id: newId(), date, activity_id: activityId, minutes, note: note || null, at_ms: Date.now() } });
}

export function startTimer(activityId) {
  const s = getState().settings;
  if (s.timer_start) {
    if (s.timer_activity === activityId) return;
    if (!confirm('Stop the running timer first? Its time will be logged.')) return;
    stopTimer();
  }
  queue({ op: 'setting', key: 'timer_activity', value: activityId });
  queue({ op: 'setting', key: 'timer_start', value: Date.now() });
}

// Logs the running time on the day it started, then clears both timer settings.
export function stopTimer() {
  const { timer_activity: act, timer_start: start } = getState().settings;
  if (!start) return;
  addEntry(act, torontoNow(start).date, timerMinutes(start, Date.now()));
  queue({ op: 'setting', key: 'timer_activity', value: '' });
  queue({ op: 'setting', key: 'timer_start', value: 0 });
}

function timeOf(ms) {
  return clock12(torontoNow(ms).time);
}

// The sheet's inner markup (navbar and body). null when the activity is gone.
function sheetParts(state, now, id) {
  const free = id === 'free';
  const a = free ? null : state.activities.find((x) => x.id === id);
  if (!free && !a) return null;
  const entries = state.entries
    .filter((e) => e.date === now.date && e.activity_id === id)
    .sort((x, y) => (y.at_ms || 0) - (x.at_ms || 0));
  const s = state.settings;
  const title = free ? 'Free time' : a.name;
  const sub = free ? `Week balance ${fmt(freeBalance(state, now).balance)}` : [TYPE[a.type], a.code].filter(Boolean).join(' · ');
  const c = free ? '' : safeColor(a.color);
  const timer = s.timer_start && s.timer_activity === id
    ? `<button class="button button-fill color-red" type="button" data-act="stop">Stop timer · ${fmt(timerMinutes(s.timer_start, Date.now()))}</button>`
    : '<button class="button button-outline" type="button" data-act="start">Start timer</button>';
  const chips = CHIPS.map(([m, label]) => `<button class="chip" type="button" data-min="${m}">${label}</button>`).join('');
  const rows = entries.map((e) => `<li class="swipeout" data-entry="${esc(e.id)}"><div class="item-content swipeout-content"><div class="item-inner"><div class="item-title">${fmt(e.minutes)}${e.note ? ` · ${esc(e.note)}` : ''}</div><div class="item-after">${e.at_ms ? timeOf(e.at_ms) : ''}</div></div></div><div class="swipeout-actions-right"><a class="swipeout-delete" role="button">Delete</a></div></li>`).join('');
  const html = `<div class="navbar"><div class="navbar-bg"></div><div class="navbar-inner"><div class="title">${esc(title)}</div><div class="right"><a class="link sheet-close">Done</a></div></div></div>
    <div class="sheet-modal-inner"><div class="page-content">
      <p class="sheet-sub">${c ? `<span class="cdot" style="--c:${c}"></span>` : ''}${esc(sub)}</p>
      <div class="chips">${chips}</div>
      <div class="stepper">
        <button type="button" data-step="-5" aria-label="Less">−</button>
        <output>${fmt(stepMin)}</output>
        <button type="button" data-step="5" aria-label="More">+</button>
        <button class="button button-fill" type="button" data-act="log">Log</button>
      </div>
      <div class="list list-strong inset"><ul><li class="item-content item-input"><div class="item-inner"><div class="item-input-wrap"><input type="text" data-note maxlength="140" placeholder="Note (optional)" autocomplete="off"></div></div></li></ul></div>
      <div class="block">${timer}</div>
      <div class="block-title">Today</div>
      ${rows ? `<div class="list list-strong inset"><ul>${rows}</ul></div>` : '<div class="block"><p class="nz-empty">Nothing logged today.</p></div>'}
    </div></div>`;
  return { html, entries };
}

// Wires the sheet's controls. Called after every render of the sheet's markup.
function bindSheet(el, id, entries) {
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || !el.contains(b)) return;
    const note = el.querySelector('[data-note]').value;
    if (b.dataset.min) {
      addEntry(id, nowNow().date, Number(b.dataset.min), note);
      refresh(id);
    } else if (b.dataset.step) {
      stepMin = Math.min(720, Math.max(1, stepMin + Number(b.dataset.step)));
      el.querySelector('output').textContent = fmt(stepMin);
    } else if (b.dataset.act === 'log') {
      addEntry(id, nowNow().date, stepMin, note);
      refresh(id);
    } else if (b.dataset.act === 'start') {
      startTimer(id);
      refresh(id);
    } else if (b.dataset.act === 'stop') {
      stopTimer();
      refresh(id);
    }
  };
  el.querySelectorAll('[data-entry]').forEach((row) => {
    const entry = entries.find((x) => x.id === row.dataset.entry);
    row.addEventListener('swipeout:deleted', () => {
      queue({ op: 'del', table: 'entries', id: entry.id });
      toast('Entry deleted', () => {
        queue({ op: 'put', table: 'entries', row: entry });
        refresh(id);
      });
      refresh(id);
    });
  });
}

function isOpen() {
  return Boolean(sheet?.el?.classList.contains('modal-in'));
}

// Re-renders the open sheet so its lists match the new state. Does nothing once it is closed.
function refresh(id) {
  if (!isOpen()) return;
  const state = getState();
  const parts = state && sheetParts(state, nowNow(), id);
  if (!parts) return;
  sheet.el.innerHTML = parts.html;
  bindSheet(sheet.el, id, parts.entries);
}

// id is an activity id or 'free'. Called from a click only: it opens the sheet.
export function openLogSheet(id) {
  const state = getState();
  if (!state) return;
  const parts = sheetParts(state, nowNow(), id);
  if (!parts) return;
  if (isOpen()) {
    refresh(id);
    return;
  }
  sheet = f7.sheet.create({
    content: `<div class="sheet-modal nz-log">${parts.html}</div>`,
    swipeToClose: true,
    backdrop: true,
    push: false,
    destroyOnClose: true,
  });
  bindSheet(sheet.el, id, parts.entries);
  sheet.open();
}
