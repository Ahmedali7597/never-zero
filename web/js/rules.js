// Shared maths for Never Zero, imported by the browser app and the Worker.
// Dates are 'YYYY-MM-DD' and times 'HH:MM' in America/Toronto. Date maths uses
// UTC arithmetic only, so local-time parsing can never shift a day.

export const TZ = 'America/Toronto';
export const COURSE_MIN = 10;
export const RATES = { course: 1, project: 1, cls: 0.5 };

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
});
const WEEKDAYS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function torontoNow(ms) {
  const parts = {};
  for (const p of clock.formatToParts(new Date(ms))) parts[p.type] = p.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    weekday: WEEKDAYS[parts.weekday],
  };
}

function utcDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(date, n) {
  const d = utcDate(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 'HH:MM' 24-hour → '2:05 PM'. Anything else is returned as is, so a missing time still shows a dash.
export function clock12(hhmm) {
  const m = /^(\d{2}):(\d{2})/.exec(hhmm || '');
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

// 1 = Monday ... 7 = Sunday
function weekdayOf(date) {
  return utcDate(date).getUTCDay() || 7;
}

export function weekStart(date) {
  return addDays(date, 1 - weekdayOf(date));
}

export function minutesOf(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function withinWindow(nowTime, target, span = 5) {
  const diff = minutesOf(nowTime) - minutesOf(target);
  return diff >= 0 && diff < span;
}

export function inTerm(state, date) {
  const { term_start, term_end } = state.settings;
  if (!term_start || !term_end) return false;
  if (date < term_start || date > term_end) return false;
  return !state.breaks.some((b) => date >= b.start_date && date <= b.end_date);
}

// shopDay: 0 = Sunday ... 6 = Saturday
export function shopWeek(date, shopDay) {
  const dow = utcDate(date).getUTCDay();
  return addDays(date, -((dow - shopDay + 7) % 7));
}

// Minutes of each course's class counted for `date`. A class only counts
// once it has ended today, and never on a skipped date or outside term.
export function classMinutes(state, date, now) {
  const out = {};
  if (date > now.date || !inTerm(state, date)) return out;
  const weekday = weekdayOf(date);
  // An archived course keeps the class minutes of past days, so archiving does not change them.
  const courses = new Set(
    state.activities.filter((a) => a.type === 'course' && (!a.archived || date < now.date)).map((a) => a.id),
  );
  const skipped = new Set(
    state.class_skips.filter((s) => s.date === date).map((s) => s.class_time_id),
  );
  for (const ct of state.class_times) {
    if (ct.weekday !== weekday || !courses.has(ct.activity_id) || skipped.has(ct.id)) continue;
    if (date === now.date && minutesOf(ct.end) > minutesOf(now.time)) continue;
    const length = minutesOf(ct.end) - minutesOf(ct.start);
    out[ct.activity_id] = (out[ct.activity_id] || 0) + length;
  }
  return out;
}

// { [activityId | 'free']: { logged, cls, total } } for one date.
export function dayTotals(state, date, now) {
  const cls = classMinutes(state, date, now);
  const out = { free: { logged: 0, cls: 0, total: 0 } };
  for (const a of state.activities) {
    // Archived activities keep their logged minutes; their class minutes are already left out by classMinutes.
    out[a.id] = { logged: 0, cls: cls[a.id] || 0, total: 0 };
  }
  for (const e of state.entries) {
    if (e.date === date && out[e.activity_id]) out[e.activity_id].logged += e.minutes;
  }
  for (const row of Object.values(out)) row.total = row.logged + row.cls;
  return out;
}

export function earned(state, date, now) {
  const totals = dayTotals(state, date, now);
  let sum = 0;
  for (const a of state.activities) {
    const row = totals[a.id];
    if (!row) continue;
    if (a.type === 'course') sum += RATES.course * row.logged + RATES.cls * row.cls;
    if (a.type === 'project') sum += RATES.project * row.logged;
  }
  const workout = state.ticks.some((t) => t.key === 'workout' && t.date === date);
  return sum + (workout ? state.settings.workout_min : 0);
}

// Carry and overage: the sum of (base + earned - free used) from Monday to today.
export function freeBalance(state, now) {
  let balance = 0;
  for (let d = weekStart(now.date); d <= now.date; d = addDays(d, 1)) {
    const used = dayTotals(state, d, now).free.logged;
    balance += state.settings.base_min + earned(state, d, now) - used;
  }
  return {
    balance,
    todayEarned: earned(state, now.date, now),
    todayUsed: dayTotals(state, now.date, now).free.logged,
  };
}

export function atZero(state, now) {
  const totals = dayTotals(state, now.date, now);
  const termOn = inTerm(state, now.date);
  const ticked = new Set(state.ticks.filter((t) => t.date === now.date).map((t) => t.key));
  const out = [];
  for (const a of state.activities) {
    if (a.archived) continue;
    const row = totals[a.id];
    let zero = false;
    if (a.type === 'course') zero = termOn && row.total === 0;
    if (a.type === 'habit' && !a.per_week) {
      zero = a.tick_only ? !ticked.has(`habit:${a.id}`) : row.logged === 0;
    }
    if (zero) out.push({ id: a.id, name: a.name, type: a.type });
  }
  return out;
}

// One day counts for an activity: a tick for tick habits, minutes for the rest.
function dayDone(state, activityId, date, now) {
  const a = state.activities.find((x) => x.id === activityId);
  if (a && a.type === 'habit' && a.tick_only) {
    return state.ticks.some((t) => t.key === `habit:${a.id}` && t.date === date);
  }
  const row = dayTotals(state, date, now)[activityId];
  return !!row && row.total > 0;
}

// Last 7 days, oldest first, last item = today.
export function last7(state, now, activityId) {
  const out = [];
  for (let i = 6; i >= 0; i--) out.push(dayDone(state, activityId, addDays(now.date, -i), now));
  return out;
}

// Days this week (Monday to today) that the activity was done.
export function weekCount(state, now, activityId) {
  let n = 0;
  for (let d = weekStart(now.date); d <= now.date; d = addDays(d, 1)) {
    if (dayDone(state, activityId, d, now)) n++;
  }
  return n;
}

// Last 7 days, oldest first: true when every meal was ticked that day.
export function mealDots(state, now) {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(now.date, -i);
    const ticked = new Set(state.ticks.filter((t) => t.date === date).map((t) => t.key));
    out.push(state.meals.length > 0 && state.meals.every((m) => ticked.has(`meal:${m.id}`)));
  }
  return out;
}

// Whole minutes since a start time, at least 1 and at most 720.
export function timerMinutes(startMs, nowMs) {
  return Math.min(720, Math.max(1, Math.round((nowMs - startMs) / 60000)));
}
