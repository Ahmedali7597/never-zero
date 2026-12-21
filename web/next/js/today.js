// Today tab: timer banner, free-time summary, prayers, courses, projects, habits and deadlines.
// render(state, now) gives the html for the page; bind(el) wires it after the html is in place.
import { clock12, COURSE_MIN, dayTotals, freeBalance, inTerm, last7, timerMinutes, weekCount } from '../../js/rules.js';
import { getState, queue } from '../../js/api.js';
import { esc, toast } from './kit.js';
import { fmt } from './format.js';
import { animateRings, countUp, dots, ring, safeColor } from './rings.js';
import { nowNow, openLogSheet, stopTimer } from './logsheet.js';

const PRAYERS = [['fajr', 'Fajr'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']];
let lastBalance = null; // the free-time number last shown, so the next render counts from it

// Keeps the banner's elapsed time fresh between renders.
setInterval(() => {
  for (const el of document.querySelectorAll('[data-elapsed]')) {
    el.textContent = fmt(timerMinutes(Number(el.dataset.start), Date.now()));
  }
}, 30000);

function ticked(state, key, date) {
  return state.ticks.some((t) => t.key === key && t.date === date);
}

// A list block under a title. Media-list rows let the ring or check sit beside the text.
function section(title, rows) {
  return `<div class="block-title">${title}</div><div class="list media-list list-strong inset list-dividers"><ul>${rows}</ul></div>`;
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

function dotsFor(state, now, a) {
  return dots(a.id, last7(state, now, a.id), a.color);
}

function timerBanner(state) {
  const { timer_activity: act, timer_start: start } = state.settings;
  if (!start) return '';
  const a = state.activities.find((x) => x.id === act);
  const name = act === 'free' ? 'Free time' : a ? a.name : 'Timer';
  return `<div class="card timer-card"><div class="card-content card-content-padding timer-row">`
    + `<span class="tn">${esc(name)}</span><span class="te" data-elapsed data-start="${esc(start)}">${fmt(timerMinutes(start, Date.now()))}</span>`
    + '<button class="button button-fill color-red" type="button" data-stop>Stop</button></div></div>';
}

function summary(state, now) {
  const fb = freeBalance(state, now);
  // Courses outside the term and weekly habits have no "zero today" to show.
  const cells = state.activities
    .filter((a) => !a.archived && a.type !== 'project')
    .filter((a) => !(a.type === 'course' && !inTerm(state, now.date)) && !(a.type === 'habit' && a.per_week))
    .map((a) => `<i class="${last7(state, now, a.id)[6] ? 'on' : ''}"${safeColor(a.color) ? ` style="--c:${safeColor(a.color)}"` : ''} title="${esc(a.name)}"></i>`)
    .join('');
  const from = lastBalance ?? fb.balance;
  lastBalance = fb.balance;
  return '<div class="card sum-card"><a class="card-content card-content-padding sum-tap" data-open="free" role="button">'
    + '<div class="sum-l">Free time left this week</div>'
    + `<div class="sum-big${fb.balance < 0 ? ' neg' : ''}" data-from="${from}" data-to="${fb.balance}">${fmt(from)}</div>`
    + `<div class="sum-sub">Today earned ${fmt(fb.todayEarned)} · used ${fmt(fb.todayUsed)}</div>`
    + `<span class="dots sum-dots">${cells}</span>`
    + '</a></div>';
}

function prayers(state, now) {
  const times = state.prayer?.[now.date] || {};
  const next = PRAYERS.find(([k]) => times[k] > now.time)?.[0];
  const cells = PRAYERS.map(([k, label]) => {
    const on = ticked(state, `prayer:${k}`, now.date);
    return `<button class="pray${k === next ? ' next' : ''}${on ? ' on' : ''}" type="button" data-tick="prayer:${k}" aria-pressed="${on}"><span>${label}</span><b>${esc(clock12(times[k]) || '–')}</b></button>`;
  }).join('');
  return `<div class="block-title">Prayer</div><div class="card"><div class="card-content card-content-padding pgrid">${cells}</div></div>`;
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
    const nextLine = next ? `<div class="item-text">Next: ${esc(next.title)} · ${dueWhen(next, now)}</div>` : '';
    const main = `<li><a class="item-link item-content" data-open="${esc(a.id)}">`
      + `<div class="item-media">${ring(a.id, t.total / COURSE_MIN, a.color)}</div>`
      + '<div class="item-inner">'
      + `<div class="item-title-row"><div class="item-title">${esc(a.name)}</div><div class="item-after">${dotsFor(state, now, a)}</div></div>`
      + `<div class="item-subtitle">${parts.join(' · ') || 'Zero so far'}</div>${nextLine}`
      + '</div></a></li>';
    const classRows = todays
      .filter((c) => c.activity_id === a.id)
      .map((c) => `<li class="item-content nz-class"><div class="item-inner"><div class="item-title-row"><div class="item-title">Class ${esc(clock12(c.start))}–${esc(clock12(c.end))}</div>`
        + `<div class="item-after"><span class="skip-label">Skipped</span><label class="toggle"><input type="checkbox" data-skip="${esc(c.id)}"${skipped.has(c.id) ? ' checked' : ''}><span class="toggle-icon"></span></label></div></div></div></li>`)
      .join('');
    return main + classRows;
  }).join('');
  return section('Courses', rows || '<li class="item-content"><div class="item-inner"><div class="item-title">No courses yet.</div></div></li>');
}

function projects(state, now) {
  const list = state.activities.filter((a) => a.type === 'project' && !a.archived);
  if (!list.length) return '';
  const totals = dayTotals(state, now.date, now);
  const rows = list.map((a) => `<li><a class="item-link item-content" data-open="${esc(a.id)}"><div class="item-inner">`
    + `<div class="item-title-row"><div class="item-title">${esc(a.name)}</div><div class="item-after">${fmt(totals[a.id].logged)} today</div></div>`
    + `${a.code ? `<div class="item-subtitle">${esc(a.code)}</div>` : ''}</div></a></li>`).join('');
  return section('Projects', rows);
}

function habits(state, now) {
  const list = state.activities.filter((a) => a.type === 'habit' && !a.archived);
  if (!list.length) return '';
  const totals = dayTotals(state, now.date, now);
  const rows = list.map((a) => {
    const weekly = a.per_week ? `${weekCount(state, now, a.id)} of ${a.per_week} this week` : '';
    // A tick habit: the whole row toggles, so it is not a link and has no chevron.
    if (a.tick_only) {
      const key = `habit:${a.id}`;
      const on = ticked(state, key, now.date);
      return `<li class="item-content nz-tick" data-tick="${esc(key)}" role="button" aria-pressed="${on}"><div class="item-inner">`
        + `<div class="item-title-row"><div class="item-title">${esc(a.name)}</div><div class="item-after"><span class="check${on ? ' on' : ''}"></span></div></div>`
        + `<div class="item-subtitle">${weekly}</div>${dotsFor(state, now, a)}</div></li>`;
    }
    const logged = totals[a.id].logged;
    const daily = a.min_minutes ? `Today ${fmt(logged)} of ${fmt(a.min_minutes)}` : `Today ${fmt(logged)}`;
    const pct = a.min_minutes ? logged / a.min_minutes : (logged > 0 ? 1 : 0);
    const media = a.per_week ? '' : `<div class="item-media">${ring(a.id, pct, a.color)}</div>`;
    return `<li><a class="item-link item-content" data-open="${esc(a.id)}">${media}<div class="item-inner">`
      + `<div class="item-title-row"><div class="item-title">${esc(a.name)}</div><div class="item-after">${dotsFor(state, now, a)}</div></div>`
      + `<div class="item-subtitle">${weekly || daily}</div></div></a></li>`;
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
    const act = state.activities.find((x) => x.id === d.activity_id);
    const code = act ? act.code || act.name : '';
    return `<button class="pill${soon ? ' soon' : ''}" type="button"${tap}><span class="pl">${exam ? 'Exam' : 'Due'} · ${dueWhen(d, now)}</span>`
      + `<span class="pt">${esc(d.title)}</span>${code ? `<span class="pc">${esc(code)}</span>` : ''}</button>`;
  }).join('');
  return `<div class="block-title">Deadlines</div><div class="strip">${pills}</div>`;
}

export function render(state, now) {
  return timerBanner(state) + summary(state, now) + prayers(state, now) + courses(state, now)
    + projects(state, now) + habits(state, now) + deadlines(state, now);
}

export function bind(root) {
  animateRings(root);
  const big = root.querySelector('.sum-big');
  if (big) countUp(big, Number(big.dataset.from), Number(big.dataset.to));
  // Dates are read at tap time, not from the render, so a page left open past midnight writes to the new day.
  root.onclick = (e) => {
    const el = e.target.closest('[data-open],[data-tick],[data-done],[data-stop]');
    if (!el) return;
    if (el.hasAttribute('data-open')) {
      openLogSheet(el.dataset.open);
    } else if (el.hasAttribute('data-tick')) {
      const key = el.dataset.tick;
      const date = nowNow().date;
      const on = !ticked(getState(), key, date);
      queue({ op: 'tick', key, date, on });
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
    if (skip) queue({ op: 'skip', class_time_id: skip, date: nowNow().date, on: e.target.checked });
  };
}
