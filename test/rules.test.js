import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../web/js/rules.js';

const state = {
  settings: {
    base_min: 120, workout_min: 45, nudge_time: '20:00', due_alert_time: '19:00',
    term_start: '2027-01-05', term_end: '2027-04-23',
    start_kg: 60, goal_kg: 70, shop_day: 6, health_from: '2026-12-19',
  },
  activities: [
    { id: 'c1', type: 'course', name: 'Course 1', code: 'C1', color: '#007aff', tick_only: 0, min_minutes: 10, sort: 1, archived: 0 },
    { id: 'p1', type: 'project', name: 'Game', code: '', color: '#34c759', tick_only: 0, min_minutes: 0, sort: 2, archived: 0 },
    { id: 'h1', type: 'habit', name: 'Read', code: '', color: '#ff9500', tick_only: 1, min_minutes: 0, sort: 3, archived: 0 },
    { id: 'h2', type: 'habit', name: 'Practice', code: '', color: '#af52de', tick_only: 0, min_minutes: 20, sort: 4, archived: 0 },
  ],
  class_times: [{ id: 'ct1', activity_id: 'c1', weekday: 1, start: '09:00', end: '11:00' }],
  class_skips: [],
  deadlines: [],
  breaks: [{ id: 'b1', start_date: '2027-02-15', end_date: '2027-02-19', label: 'Reading week' }],
  entries: [],
  ticks: [],
  weighins: [],
  meals: [],
  shop_items: [],
  cook_sections: [],
  prayer: {},
  backup: { last_ok: null, last_error: null },
};

const skipMonday = {
  ...state,
  class_skips: [{ class_time_id: 'ct1', date: '2027-01-11' }],
};

const freeOn = (date, minutes) => ({ id: `f-${date}`, date, activity_id: 'free', minutes, note: '', at_ms: 0 });

test('torontoNow applies Toronto time across the DST start', () => {
  assert.deepEqual(
    r.torontoNow(Date.UTC(2027, 2, 14, 7, 30)),
    { date: '2027-03-14', time: '03:30', weekday: 7 },
  );
});

test('weekStart returns the Monday on or before the date', () => {
  assert.equal(r.weekStart('2027-01-10'), '2027-01-04');
  assert.equal(r.weekStart('2027-01-04'), '2027-01-04');
});

test('withinWindow is true for 0 to 4 minutes after the target', () => {
  assert.equal(r.withinWindow('20:03', '20:00'), true);
  assert.equal(r.withinWindow('20:05', '20:00'), false);
  assert.equal(r.withinWindow('19:59', '20:00'), false);
});

test('inTerm respects term edges and breaks', () => {
  assert.equal(r.inTerm(state, '2027-01-04'), false);
  assert.equal(r.inTerm(state, '2027-01-05'), true);
  assert.equal(r.inTerm(state, '2027-02-16'), false);
  assert.equal(r.inTerm(state, '2027-04-24'), false);
});

test('classMinutes counts a class only after it ends', () => {
  const at = (time) => ({ date: '2027-01-11', time });
  assert.equal(r.classMinutes(state, '2027-01-11', at('10:59')).c1, undefined);
  assert.equal(r.classMinutes(state, '2027-01-11', at('11:00')).c1, 120);
});

test('classMinutes ignores a skipped class', () => {
  const now = { date: '2027-01-11', time: '12:00' };
  assert.equal(r.classMinutes(skipMonday, '2027-01-11', now).c1, undefined);
});

test('classMinutes ignores a class in a break', () => {
  const now = { date: '2027-02-15', time: '12:00' };
  assert.equal(r.classMinutes(state, '2027-02-15', now).c1, undefined);
});

test('earned adds study, project, half-rate class and workout', () => {
  const s = {
    ...state,
    entries: [
      { id: 'e1', date: '2027-01-11', activity_id: 'c1', minutes: 30, note: '', at_ms: 0 },
      { id: 'e2', date: '2027-01-11', activity_id: 'p1', minutes: 60, note: '', at_ms: 0 },
    ],
    ticks: [{ key: 'workout', date: '2027-01-11' }],
  };
  assert.equal(r.earned(s, '2027-01-11', { date: '2027-01-11', time: '12:00' }), 195);
});

test('earned keeps logged minutes of an archived course', () => {
  const now = { date: '2027-01-13', time: '12:00' };
  const s = { ...state, entries: [{ id: 'e1', date: '2027-01-12', activity_id: 'c1', minutes: 30, note: '', at_ms: 0 }] };
  const before = r.earned(s, '2027-01-12', now);
  const archived = { ...s, activities: s.activities.map((a) => (a.id === 'c1' ? { ...a, archived: 1 } : a)) };
  assert.equal(before, 30);
  assert.equal(r.earned(archived, '2027-01-12', now), before);
});

test('archiving a course keeps the class minutes of past days', () => {
  const s = { ...state, class_times: [...state.class_times, { id: 'ct2', activity_id: 'c1', weekday: 3, start: '09:00', end: '11:00' }] };
  const archived = { ...s, activities: s.activities.map((a) => (a.id === 'c1' ? { ...a, archived: 1 } : a)) };
  const wed = { date: '2027-01-13', time: '12:00' };
  assert.equal(r.earned(s, '2027-01-11', wed), 60);
  assert.equal(r.earned(archived, '2027-01-11', wed), 60);
  assert.equal(r.classMinutes(s, '2027-01-13', wed).c1, 120);
  assert.equal(r.classMinutes(archived, '2027-01-13', wed).c1, undefined);
});

test('freeBalance carries leftover and overage across the week', () => {
  const now = { date: '2027-01-13', time: '08:00' };
  const under = { ...skipMonday, entries: [freeOn('2027-01-11', 300)] };
  const over = { ...skipMonday, entries: [freeOn('2027-01-11', 500)] };
  assert.equal(r.freeBalance(under, now).balance, 120 * 3 - 300);
  assert.equal(r.freeBalance(over, now).balance, -140);
});

test('freeBalance on a Monday ignores the previous week', () => {
  const s = { ...state, entries: [freeOn('2027-01-11', 300)] };
  assert.equal(r.freeBalance(s, { date: '2027-01-18', time: '08:00' }).balance, 120);
});

test('atZero lists due courses and habits, not projects', () => {
  const ids = (s, now) => r.atZero(s, now).map((a) => a.id);
  assert.deepEqual(ids(skipMonday, { date: '2027-01-11', time: '20:00' }), ['c1', 'h1', 'h2']);
  assert.deepEqual(ids(state, { date: '2027-01-04', time: '20:00' }), ['h1', 'h2']);
});

test('shopWeek finds the most recent shop day', () => {
  assert.equal(r.shopWeek('2027-01-13', 6), '2027-01-09');
});

const wed = { date: '2027-01-13', time: '12:00' };

test('last7 marks a course day by its minutes, oldest first, last is today', () => {
  const s = { ...skipMonday, entries: [{ id: 'e1', date: '2027-01-12', activity_id: 'c1', minutes: 30, note: '', at_ms: 0 }] };
  assert.deepEqual(r.last7(s, wed, 'c1'), [false, false, false, false, false, true, false]);
});

test('last7 marks a tick habit by its habit tick', () => {
  const s = { ...state, ticks: [{ key: 'habit:h1', date: '2027-01-13' }] };
  const dots = r.last7(s, wed, 'h1');
  assert.equal(dots.length, 7);
  assert.equal(dots[6], true);
});

test('weekCount counts the ticked days since Monday', () => {
  const s = { ...state, ticks: [{ key: 'habit:h1', date: '2027-01-11' }, { key: 'habit:h1', date: '2027-01-13' }] };
  assert.equal(r.weekCount(s, wed, 'h1'), 2);
});

test('atZero does not list a habit with a weekly target', () => {
  const s = { ...skipMonday, activities: skipMonday.activities.map((a) => (a.id === 'h2' ? { ...a, per_week: 3 } : a)) };
  assert.deepEqual(r.atZero(s, { date: '2027-01-11', time: '20:00' }).map((a) => a.id), ['c1', 'h1']);
});

test('mealDots is true only when every meal is ticked', () => {
  const meals = [{ id: 'm1', title: 'Breakfast' }, { id: 'm2', title: 'Lunch' }];
  const both = { ...state, meals, ticks: [{ key: 'meal:m1', date: '2027-01-13' }, { key: 'meal:m2', date: '2027-01-13' }] };
  const one = { ...state, meals, ticks: [{ key: 'meal:m1', date: '2027-01-13' }] };
  assert.equal(r.mealDots(both, wed)[6], true);
  assert.equal(r.mealDots(both, wed)[5], false);
  assert.equal(r.mealDots(one, wed)[6], false);
  assert.equal(r.mealDots({ ...state, meals: [] }, wed)[6], false);
});

test('timerMinutes rounds and clamps to 1..720', () => {
  assert.equal(r.timerMinutes(0, 25 * 60000), 25);
  assert.equal(r.timerMinutes(0, 10000), 1);
  assert.equal(r.timerMinutes(0, 20 * 3600000), 720);
});

test('clock12 shows 12-hour times', () => {
  assert.equal(r.clock12('00:05'), '12:05 AM');
  assert.equal(r.clock12('06:11'), '6:11 AM');
  assert.equal(r.clock12('12:00'), '12:00 PM');
  assert.equal(r.clock12('18:21'), '6:21 PM');
  assert.equal(r.clock12('23:59'), '11:59 PM');
  assert.equal(r.clock12(undefined), undefined);
});
