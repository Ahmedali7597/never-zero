// Log sheet: quick-log chips, a stepper, a note, the timer and today's entries.
import { freeBalance, timerMinutes, torontoNow, TZ } from './rules.js';
import { getState, queue } from './api.js';
import { newId } from './ops.js';
import { esc, fmt, isSheetOpen, openSheet, swipeToDelete, toast } from './ui.js';

const CHIPS = [[10, '10m'], [15, '15m'], [30, '30m'], [45, '45m'], [60, '1h'], [90, '1½h'], [120, '2h'], [180, '3h']];
const TYPE = { course: 'Course', project: 'Project', habit: 'Habit' };
let stepMin = 30; // kept across sheet opens

// Read at action time, so a sheet left open past midnight logs to the new day. Same expression as app.js.
function nowNow() {
  return torontoNow(Number(localStorage.nz2_now) || Date.now());
}

// Only a hex colour is used as a CSS value.
export function safeColor(c) {
  return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '';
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

// Re-opens the sheet so its lists match the new state. Only while it is open.
function refresh(id) {
  if (isSheetOpen()) openLogSheet(id);
}

function timeOf(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
}

function bodyHtml(state, now, id, entries) {
  const s = state.settings;
  const timer = s.timer_start && s.timer_activity === id
    ? `<button class="btn wide stop" type="button" data-act="stop">Stop timer · ${fmt(timerMinutes(s.timer_start, Date.now()))}</button>`
    : '<button class="btn wide" type="button" data-act="start">Start timer</button>';
  const chips = CHIPS.map(([m, label]) => `<button class="chip" type="button" data-min="${m}">${label}</button>`).join('');
  const rows = entries.map((e) => `<div class="entry" data-entry="${esc(e.id)}"><div class="ein row"><span class="name">${fmt(e.minutes)}${e.note ? ` · ${esc(e.note)}` : ''}</span><span class="meta">${e.at_ms ? timeOf(e.at_ms) : ''}</span></div><button class="edel" type="button">Delete</button></div>`).join('');
  return `
    <div class="chips">${chips}</div>
    <div class="stepper">
      <button type="button" data-step="-5" aria-label="Less">−</button>
      <output>${fmt(stepMin)}</output>
      <button type="button" data-step="5" aria-label="More">+</button>
      <button class="btn" type="button" data-act="log">Log</button>
    </div>
    <input data-note maxlength="140" placeholder="Note (optional)" autocomplete="off">
    ${timer}
    <div>
      <h3 class="cap">Today</h3>
      ${rows ? `<div class="group">${rows}</div>` : '<p class="empty">Nothing logged today.</p>'}
    </div>`;
}

function bindLog(body, id, entries) {
  body.onclick = (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    const note = body.querySelector('[data-note]').value;
    if (el.dataset.min) {
      addEntry(id, nowNow().date, Number(el.dataset.min), note);
      refresh(id);
    } else if (el.dataset.step) {
      stepMin = Math.min(600, Math.max(5, stepMin + Number(el.dataset.step)));
      body.querySelector('output').textContent = fmt(stepMin);
    } else if (el.dataset.act === 'log') {
      addEntry(id, nowNow().date, stepMin, note);
      refresh(id);
    } else if (el.dataset.act === 'start') {
      startTimer(id);
      refresh(id);
    } else if (el.dataset.act === 'stop') {
      stopTimer();
      refresh(id);
    }
  };
  body.querySelectorAll('[data-entry]').forEach((row) => {
    const entry = entries.find((x) => x.id === row.dataset.entry);
    swipeToDelete(row, () => {
      queue({ op: 'del', table: 'entries', id: entry.id });
      toast('Entry deleted', () => {
        queue({ op: 'put', table: 'entries', row: entry });
        refresh(id);
      });
      refresh(id);
    });
  });
}

// id is an activity id or 'free'. Called from a click only: it opens the sheet.
export function openLogSheet(id) {
  const state = getState();
  const now = nowNow();
  const free = id === 'free';
  const a = free || !state ? null : state.activities.find((x) => x.id === id);
  if (!state || (!free && !a)) return;
  const entries = state.entries
    .filter((e) => e.date === now.date && e.activity_id === id)
    .sort((x, y) => (y.at_ms || 0) - (x.at_ms || 0));
  openSheet({
    title: free ? 'Free time' : a.name,
    sub: free ? `Week balance ${fmt(freeBalance(state, now).balance)}` : [TYPE[a.type], a.code].filter(Boolean).join(' · '),
    color: free ? '' : safeColor(a.color),
    html: bodyHtml(state, now, id, entries),
    bind: (body) => bindLog(body, id, entries),
  });
}
