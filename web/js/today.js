// Today tab: timer banner, summary, prayers, courses, projects, habits and deadlines.
import { clock12, COURSE_MIN, dayTotals, freeBalance, inTerm, last7, timerMinutes, weekCount } from './rules.js';
import { getState, queue } from './api.js';
import { esc, fmt, toast } from './ui.js';
import { openLogSheet, safeColor, stopTimer } from './logsheet.js';

const PRAYERS = [['fajr', 'Fajr'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']];
let today = null; // `now` from the last render, read by the click handlers

// Keeps the banner's elapsed time fresh between renders.
setInterval(() => {
  for (const el of document.querySelectorAll('[data-elapsed]')) {
    el.textContent = fmt(timerMinutes(Number(el.dataset.start), Date.now()));
  }
}, 30000);

function ticked(state, key, date) {
  return state.ticks.some((t) => t.key === key && t.date === date);
}

// Only a hex colour goes into the style, so a bad value can't inject CSS.
function colorAttr(a, extra = '') {
  const c = safeColor(a.color);
  const style = (c ? `--c:${c};` : '') + extra;
  return style ? ` style="${style}"` : '';
}

function dots(state, now, a) {
  const cells = last7(state, now, a.id).map((on) => `<i class="${on ? 'on' : ''}"></i>`).join('');
  return `<span class="dots"${colorAttr(a)}>${cells}</span>`;
}

function ring(pct, a) {
  const p = Math.round(Math.min(1, pct) * 100);
  return `<span class="ring"${colorAttr(a, `--p:${p}`)}></span>`;
}

function section(title, body) {
  return `<section class="sec"><h2>${title}</h2><div class="group">${body}</div></section>`;
}

// Not done, soonest first. Past-due ones stay in, so a forgotten assignment still shows as Overdue.
function openDeadlines(state) {
  return state.deadlines
    .filter((d) => !d.done)
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
}

function daysUntil(d, now) {
  const due = Date.parse(`${d.due_at.slice(0, 10)}T00:00:00Z`);
  return Math.round((due - Date.parse(`${now.date}T00:00:00Z`)) / 864e5);
}

function dueWhen(d, now) {
  if (d.due_at < `${now.date}T${now.time}`) return 'Overdue';
  const n = daysUntil(d, now);
  if (n <= 0) return 'Today';
  return n === 1 ? 'Tomorrow' : `${n} days`;
}

function timerBanner(state) {
  const { timer_activity: act, timer_start: start } = state.settings;
  if (!start) return '';
  const a = state.activities.find((x) => x.id === act);
  const name = act === 'free' ? 'Free time' : a ? a.name : 'Timer';
  return `<div class="timer"><span class="tn">${esc(name)}</span><span class="te" data-elapsed data-start="${start}">${fmt(timerMinutes(start, Date.now()))}</span><button class="btn tstop" type="button" data-stop>Stop</button></div>`;
}

function summary(state, now) {
  const fb = freeBalance(state, now);
  // Courses outside the term and weekly habits have no "zero today" to show.
  const cells = state.activities
    .filter((a) => !a.archived && a.type !== 'project')
    .filter((a) => !(a.type === 'course' && !inTerm(state, now.date)) && !(a.type === 'habit' && a.per_week))
    .map((a) => `<i class="${last7(state, now, a.id)[6] ? 'on' : ''}"${colorAttr(a)} title="${esc(a.name)}"></i>`)
    .join('');
  return `<section class="sec"><button class="group sum" type="button" data-open="free">
    <span class="sum-l">Free time left this week</span>
    <span class="sum-big${fb.balance < 0 ? ' neg' : ''}">${fmt(fb.balance)}</span>
    <span class="sum-sub">Today earned ${fmt(fb.todayEarned)} · used ${fmt(fb.todayUsed)}</span>
    <span class="dots">${cells}</span>
  </button></section>`;
}

function prayers(state, now) {
  const times = state.prayer?.[now.date] || {};
  const next = PRAYERS.find(([k]) => times[k] > now.time)?.[0];
  const cells = PRAYERS.map(([k, label]) => {
    const on = ticked(state, `prayer:${k}`, now.date);
    return `<button class="pray${k === next ? ' next' : ''}${on ? ' on' : ''}" type="button" data-tick="prayer:${k}" aria-pressed="${on}"><span>${label}</span><b>${esc(clock12(times[k]) || '–')}</b></button>`;
  }).join('');
  return `<section class="sec"><h2>Prayer</h2><div class="group pgrid">${cells}</div></section>`;
}

function courses(state, now) {
  if (!inTerm(state, now.date)) return '';
  const list = state.activities.filter((a) => a.type === 'course' && !a.archived);
  const totals = dayTotals(state, now.date, now);
  const skipped = new Set(state.class_skips.filter((s) => s.date === now.date).map((s) => s.class_time_id));
  const todays = state.class_times.filter((c) => c.weekday === now.weekday);
  const deadlines = openDeadlines(state);
  const rows = list.map((a) => {
    const t = totals[a.id];
    const parts = [];
    if (t.cls) parts.push(`Class ${fmt(t.cls)}`);
    if (t.logged) parts.push(`logged ${fmt(t.logged)}`);
    const next = deadlines.find((d) => d.activity_id === a.id);
    const nextLine = next ? `<span class="nextdue">Next: ${esc(next.title)} · ${dueWhen(next, now)}</span>` : '';
    const main = `<button class="row" type="button" data-open="${esc(a.id)}"><span class="rb"><span class="name">${esc(a.name)}</span><span class="meta">${parts.join(' · ') || 'Zero so far'}</span>${nextLine}${dots(state, now, a)}</span>${ring(t.total / COURSE_MIN, a)}</button>`;
    const classRows = todays
      .filter((c) => c.activity_id === a.id)
      .map((c) => `<div class="row cls"><span class="meta">Class ${esc(clock12(c.start))}–${esc(clock12(c.end))}</span><label class="switch"><span class="meta">Skipped</span><input type="checkbox" data-skip="${esc(c.id)}"${skipped.has(c.id) ? ' checked' : ''}><span class="track"><span class="knob"></span></span></label></div>`)
      .join('');
    return main + classRows;
  }).join('');
  return section('Courses', rows || '<p class="empty">No courses yet.</p>');
}

function projects(state, now) {
  const list = state.activities.filter((a) => a.type === 'project' && !a.archived);
  if (!list.length) return '';
  const totals = dayTotals(state, now.date, now);
  const rows = list.map((a) => `<button class="row" type="button" data-open="${esc(a.id)}"><span class="rb"><span class="name">${esc(a.name)}</span>${a.code ? `<span class="meta">${esc(a.code)}</span>` : ''}</span><span class="meta">${fmt(totals[a.id].logged)} today</span></button>`).join('');
  return section('Projects', rows);
}

function habits(state, now) {
  const list = state.activities.filter((a) => a.type === 'habit' && !a.archived);
  if (!list.length) return '';
  const totals = dayTotals(state, now.date, now);
  const rows = list.map((a) => {
    const weekly = a.per_week ? `${weekCount(state, now, a.id)} of ${a.per_week} this week` : '';
    if (a.tick_only) {
      const key = `habit:${a.id}`;
      const on = ticked(state, key, now.date);
      return `<button class="row" type="button" data-tick="${esc(key)}" aria-pressed="${on}"><span class="rb"><span class="name">${esc(a.name)}</span><span class="meta">${weekly}</span>${dots(state, now, a)}</span><span class="check${on ? ' on' : ''}"></span></button>`;
    }
    const logged = totals[a.id].logged;
    const daily = a.min_minutes ? `Today ${fmt(logged)} of ${fmt(a.min_minutes)}` : `Today ${fmt(logged)}`;
    const pct = a.min_minutes ? logged / a.min_minutes : (logged > 0 ? 1 : 0);
    const status = a.per_week ? '' : ring(pct, a);
    return `<button class="row" type="button" data-open="${esc(a.id)}"><span class="rb"><span class="name">${esc(a.name)}</span><span class="meta">${weekly || daily}</span>${dots(state, now, a)}</span>${status}</button>`;
  }).join('');
  return section('Habits', rows);
}

function deadlines(state, now) {
  const list = openDeadlines(state);
  if (!list.length) return '';
  const pills = list.map((d) => {
    const exam = d.kind === 'exam';
    const soon = daysUntil(d, now) <= 2;
    const tap = exam ? ' disabled' : ` data-done="${esc(d.id)}"`;
    return `<button class="pill${soon ? ' soon' : ''}" type="button"${tap}><span class="pl">${exam ? 'Exam' : 'Due'} · ${dueWhen(d, now)}</span><span class="pt">${esc(d.title)}</span></button>`;
  }).join('');
  return `<section class="sec"><h2>Deadlines</h2><div class="strip">${pills}</div></section>`;
}

export function renderToday(state, now) {
  today = now;
  return timerBanner(state) + summary(state, now) + prayers(state, now) + courses(state, now)
    + projects(state, now) + habits(state, now) + deadlines(state, now);
}

export function bindToday(root) {
  root.onclick = (e) => {
    const el = e.target.closest('[data-open],[data-tick],[data-done],[data-stop]');
    if (!el) return;
    if (el.hasAttribute('data-open')) {
      openLogSheet(el.dataset.open);
    } else if (el.hasAttribute('data-tick')) {
      const key = el.dataset.tick;
      const on = !ticked(getState(), key, today.date);
      queue({ op: 'tick', key, date: today.date, on });
    } else if (el.hasAttribute('data-done')) {
      const d = getState().deadlines.find((x) => x.id === el.dataset.done);
      if (!d) return;
      queue({ op: 'put', table: 'deadlines', row: { ...d, done: 1 } });
      toast('Marked done', () => queue({ op: 'put', table: 'deadlines', row: { ...d, done: 0 } }));
    } else {
      stopTimer();
    }
  };
  root.onchange = (e) => {
    const { skip } = e.target.dataset;
    if (skip) queue({ op: 'skip', class_time_id: skip, date: today.date, on: e.target.checked });
  };
}
