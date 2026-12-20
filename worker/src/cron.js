// Which reminders are due now. Pure: the scheduled handler loads the data and sends what this returns.
import { withinWindow, atZero, freeBalance, addDays } from '../../web/js/rules.js';

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// state.prayer holds today's times under state.prayer[now.date]. sentKeys are reminder keys already sent.
export function dueReminders(state, now, sentKeys) {
  const out = [];
  const add = (key, title, body) => {
    if (!sentKeys.has(key)) out.push({ key, title, body });
  };

  const times = state.prayer?.[now.date] || {};
  for (const name of PRAYERS) {
    if (times[name] && withinWindow(now.time, times[name])) {
      add(`prayer:${name}:${now.date}`, cap(name), `It is time for ${cap(name)}.`);
    }
  }

  if (withinWindow(now.time, state.settings.nudge_time)) {
    const zero = atZero(state, now);
    if (zero.length) {
      // Courses and projects earn by the minute, so "10 minutes" fits them; a habit is just done or not.
      const names = (habit) => zero.filter((a) => (a.type === 'habit') === habit).map((a) => a.name).join(', ');
      const study = names(false);
      const habits = names(true);
      const body = [
        study && `${study} still at zero. 10 minutes still counts.`,
        habits && `${habits} not done yet today.`,
      ].filter(Boolean).join(' ');
      add(`zero:${now.date}`, 'Still at zero', body);
    }
  }

  if (withinWindow(now.time, state.settings.due_alert_time)) {
    const tomorrow = addDays(now.date, 1);
    for (const d of state.deadlines) {
      if (d.done || d.deleted || !d.due_at || d.due_at.slice(0, 10) !== tomorrow) continue;
      add(`due:${d.id}:${now.date}`, 'Due tomorrow', `${d.title} is due tomorrow.`);
    }
  }
  return out;
}

// One free-time reminder a day, only when this week's balance is below zero.
export function overBudget(state, now, sentKeys) {
  const key = `over:${now.date}`;
  if (sentKeys.has(key) || freeBalance(state, now).balance >= 0) return null;
  return {
    key,
    title: 'Free time over budget',
    body: "You are over this week's free time. That's okay, plan the next block.",
  };
}
