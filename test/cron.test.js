import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueReminders, overBudget } from '../worker/src/cron.js';

const settings = {
  base_min: 120, workout_min: 45, nudge_time: '20:00', due_alert_time: '19:00',
  term_start: '2027-01-05', term_end: '2027-04-23',
  start_kg: 60, goal_kg: 70, shop_day: 6, health_from: '2026-12-19',
};

const state = {
  settings,
  activities: [
    { id: 'c1', type: 'course', name: 'Course 1', code: 'C1', color: '#007aff', tick_only: 0, min_minutes: 10, sort: 1, archived: 0 },
    { id: 'h1', type: 'habit', name: 'Read', code: '', color: '#ff9500', tick_only: 1, min_minutes: 0, sort: 2, archived: 0 },
    { id: 'h2', type: 'habit', name: 'Practice', code: '', color: '#af52de', tick_only: 0, min_minutes: 20, sort: 3, archived: 0 },
  ],
  class_times: [{ id: 'ct1', activity_id: 'c1', weekday: 1, start: '09:00', end: '11:00' }],
  class_skips: [],
  deadlines: [],
  breaks: [],
  entries: [],
  ticks: [],
  weighins: [],
  meals: [],
  shop_items: [],
  cook_sections: [],
  prayer: {
    '2027-01-11': { fajr: '05:45', dhuhr: '12:30', asr: '15:50', maghrib: '17:20', isha: '19:00' },
  },
  backup: { last_ok: null, last_error: null },
};

const MON = '2027-01-11';
const TUE = '2027-01-12';
const at = (date, time) => ({ date, time, weekday: 1 });

test('one prayer reminder at its time, none once its key is sent', () => {
  const now = at(MON, '05:47');
  const list = dueReminders(state, now, new Set());
  const prayer = list.filter((r) => r.key.startsWith('prayer:'));
  assert.equal(prayer.length, 1);
  assert.equal(prayer[0].key, `prayer:fajr:${MON}`);
  assert.equal(prayer[0].title, 'Fajr');
  assert.deepEqual(dueReminders(state, now, new Set([`prayer:fajr:${MON}`])), []);
});

test('zero reminder at nudge time names the course at zero, only in term', () => {
  const list = dueReminders(state, at(TUE, '20:00'), new Set());
  const zero = list.filter((r) => r.key.startsWith('zero:'));
  assert.equal(zero.length, 1);
  assert.equal(zero[0].key, `zero:${TUE}`);
  assert.match(zero[0].body, /Course 1 still at zero\. 10 minutes still counts\./);
  assert.match(zero[0].body, /Read, Practice not done yet today\./);
  assert.doesNotMatch(zero[0].body, /Read.*10 minutes/);

  const off = { ...state, entries: [
    { id: 'e1', date: '2027-04-30', activity_id: 'h2', minutes: 20, note: '', at_ms: 0 },
  ], ticks: [{ key: 'habit:h1', date: '2027-04-30' }] };
  const outside = dueReminders(off, at('2027-04-30', '20:00'), new Set());
  assert.equal(outside.filter((r) => r.key.startsWith('zero:')).length, 0);
});

test('due reminder 19:02 for a deadline due tomorrow, none at 19:06', () => {
  const withDeadline = {
    ...state,
    deadlines: [{ id: 'd1', title: 'Essay', due_at: '2027-01-12T23:59', done: 0, deleted: 0 }],
  };
  const early = dueReminders(withDeadline, at(MON, '19:02'), new Set());
  const due = early.filter((r) => r.key.startsWith('due:'));
  assert.equal(due.length, 1);
  assert.equal(due[0].key, `due:d1:${MON}`);
  assert.match(due[0].body, /Essay/);

  const late = dueReminders(withDeadline, at(MON, '19:06'), new Set());
  assert.equal(late.filter((r) => r.key.startsWith('due:')).length, 0);
});

test('over budget: none when balance is fine, one reminder once free time runs over', () => {
  assert.equal(overBudget(state, at(TUE, '15:00'), new Set()), null);

  const over = {
    ...state,
    entries: [{ id: 'f1', date: TUE, activity_id: 'free', minutes: 400, note: '', at_ms: 0 }],
  };
  const reminder = overBudget(over, at(TUE, '15:00'), new Set());
  assert.equal(reminder.key, `over:${TUE}`);
  assert.equal(reminder.title, 'Free time over budget');
  assert.equal(overBudget(over, at(TUE, '15:00'), new Set([`over:${TUE}`])), null);
});
