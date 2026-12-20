import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLES, validateOp, applyOp, newId } from '../web/js/ops.js';

function emptyState() {
  return {
    settings: { base_min: 120, workout_min: 45 },
    activities: [],
    class_times: [],
    class_skips: [],
    deadlines: [],
    breaks: [],
    entries: [],
    ticks: [],
    weighins: [],
    meals: [],
    shop_items: [],
    cook_sections: [],
  };
}

test('TABLES has the synced tables and no server-only columns', () => {
  for (const t of ['activities', 'class_times', 'deadlines', 'breaks', 'entries', 'weighins', 'meals', 'shop_items', 'cook_sections']) {
    assert.ok(TABLES[t], `missing table ${t}`);
  }
  assert.equal(TABLES.weighins.pk, 'date');
  assert.equal(TABLES.deadlines.cols.deleted, undefined);
  assert.equal(TABLES.deadlines.cols.cal_event_id, undefined);
  assert.equal(TABLES.deadlines.cols.cal_dirty, undefined);
});

test('validateOp clamps entry minutes to 1..720', () => {
  const op = validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', activity_id: 'c1', minutes: 9999 } });
  assert.equal(op.row.minutes, 720);
});

test('validateOp turns minutes 0 into 1', () => {
  const op = validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', activity_id: 'c1', minutes: 0 } });
  assert.equal(op.row.minutes, 1);
});

test('validateOp drops an unknown table', () => {
  assert.equal(validateOp({ op: 'put', table: 'users', row: { id: 'u1' } }), null);
});

test('inherited object keys are not tables', () => {
  for (const t of ['constructor', 'toString', '__proto__']) {
    assert.equal(validateOp({ op: 'put', table: t, row: { id: 'x' } }), null);
    assert.equal(validateOp({ op: 'del', table: t, id: 'x' }), null);
  }
});

test('applyOp with inherited object keys does not throw', () => {
  const state = emptyState();
  for (const t of ['constructor', 'toString', '__proto__']) {
    assert.doesNotThrow(() => applyOp(state, { op: 'put', table: t, row: { id: 'x' } }));
    assert.doesNotThrow(() => applyOp(state, { op: 'del', table: t, id: 'x' }));
  }
});

test('validateOp rejects booleans and arrays for int columns', () => {
  assert.equal(validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', minutes: true } }), null);
  assert.equal(validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', minutes: [] } }), null);
});

test('validateOp drops unknown columns', () => {
  const op = validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', activity_id: 'c1', minutes: 30, deleted: 1 } });
  assert.equal(op.row.deleted, undefined);
});

test('validateOp rejects an activity with a blank name', () => {
  assert.equal(validateOp({ op: 'put', table: 'activities', row: { id: 'c1', type: 'course', name: '  ' } }), null);
});

test('validateOp rejects rows missing a NOT NULL column', () => {
  assert.equal(validateOp({ op: 'put', table: 'entries', row: { id: 'a', activity_id: 'c1', minutes: 30 } }), null);
  assert.equal(validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', minutes: 30 } }), null);
  assert.equal(validateOp({ op: 'put', table: 'class_times', row: { id: 'ct', activity_id: 'c1', start: '09:00', end: '10:00' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'activities', row: { id: 'c1', name: 'Course 1' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'deadlines', row: { id: 'd1', due_at: '2027-01-11T19:00' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'breaks', row: { id: 'b1', start_date: '2027-02-15' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'cook_sections', row: { id: 'k1', steps: 'x' } }), null);
});

test('validateOp keeps a row with every NOT NULL column', () => {
  const op = validateOp({ op: 'put', table: 'class_times', row: { id: 'ct', activity_id: 'c1', weekday: 1, start: '09:00', end: '10:00' } });
  assert.equal(op.row.weekday, 1);
});

test('validateOp rejects a meal or shop item with a blank title', () => {
  assert.equal(validateOp({ op: 'put', table: 'meals', row: { id: 'm1', title: ' ' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'shop_items', row: { id: 's1', title: '' } }), null);
});

test('validateOp accepts a comma decimal weight and rejects out-of-range weight', () => {
  const ok = validateOp({ op: 'put', table: 'weighins', row: { date: '2027-01-10', kg: '70,4' } });
  assert.equal(ok.row.kg, 70.4);
  assert.equal(validateOp({ op: 'put', table: 'weighins', row: { date: '2027-01-10', kg: '5,6' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'weighins', row: { date: '2027-01-10', kg: 250 } }), null);
});

test('validateOp rejects a bad date or time format', () => {
  assert.equal(validateOp({ op: 'put', table: 'class_times', row: { id: 'x', activity_id: 'c1', weekday: 1, start: '9:00', end: '10:00' } }), null);
  assert.equal(validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '11/01/2027', minutes: 30 } }), null);
});

test('validateOp trims text and truncates to the column limit', () => {
  const op = validateOp({ op: 'put', table: 'entries', row: { id: ' a ', date: '2027-01-11', activity_id: 'c1', minutes: 30, note: `  ${'x'.repeat(300)}  ` } });
  assert.equal(op.row.id, 'a');
  assert.equal(op.row.note.length, 140);
});

test('validateOp setting coerces int and rejects unknown keys', () => {
  assert.equal(validateOp({ op: 'setting', key: 'base_min', value: '90' }).value, 90);
  assert.equal(validateOp({ op: 'setting', key: 'nope', value: '1' }), null);
  assert.equal(validateOp({ op: 'setting', key: 'constructor', value: '1' }), null);
});

test('validateOp tick requires a non-empty key up to 80 chars and a valid date', () => {
  assert.deepEqual(
    validateOp({ op: 'tick', key: 'prayer:fajr', date: '2027-01-11', on: true }),
    { op: 'tick', key: 'prayer:fajr', date: '2027-01-11', on: true },
  );
  assert.equal(validateOp({ op: 'tick', key: '', date: '2027-01-11', on: true }), null);
  assert.equal(validateOp({ op: 'tick', key: 'x'.repeat(81), date: '2027-01-11', on: true }), null);
  assert.equal(validateOp({ op: 'tick', key: 'workout', date: 'bad', on: true }), null);
});

test('applyOp put of the same entry twice leaves one entry', () => {
  const state = emptyState();
  const op = validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', activity_id: 'c1', minutes: 30 } });
  applyOp(state, op);
  applyOp(state, op);
  assert.equal(state.entries.length, 1);
});

test('applyOp tick on twice leaves one tick', () => {
  const state = emptyState();
  const op = validateOp({ op: 'tick', key: 'workout', date: '2027-01-11', on: true });
  applyOp(state, op);
  applyOp(state, op);
  assert.equal(state.ticks.length, 1);
});

test('applyOp tick off removes the tick', () => {
  const state = emptyState();
  applyOp(state, validateOp({ op: 'tick', key: 'workout', date: '2027-01-11', on: true }));
  applyOp(state, validateOp({ op: 'tick', key: 'workout', date: '2027-01-11', on: false }));
  assert.equal(state.ticks.length, 0);
});

test('applyOp skip on twice leaves one skip, off removes it', () => {
  const state = emptyState();
  const on = validateOp({ op: 'skip', class_time_id: 'ct1', date: '2027-01-11', on: true });
  applyOp(state, on);
  applyOp(state, on);
  assert.equal(state.class_skips.length, 1);
  applyOp(state, validateOp({ op: 'skip', class_time_id: 'ct1', date: '2027-01-11', on: false }));
  assert.equal(state.class_skips.length, 0);
});

test('applyOp del on activities archives it and keeps its entries', () => {
  const state = emptyState();
  applyOp(state, validateOp({ op: 'put', table: 'activities', row: { id: 'c1', type: 'course', name: 'Course 1' } }));
  applyOp(state, validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', activity_id: 'c1', minutes: 30 } }));
  applyOp(state, { op: 'del', table: 'activities', id: 'c1' });
  assert.equal(state.activities[0].archived, 1);
  assert.equal(state.entries.length, 1);
});

test('applyOp del on entries removes the row', () => {
  const state = emptyState();
  applyOp(state, validateOp({ op: 'put', table: 'entries', row: { id: 'a', date: '2027-01-11', activity_id: 'c1', minutes: 30 } }));
  applyOp(state, { op: 'del', table: 'entries', id: 'a' });
  assert.equal(state.entries.length, 0);
});

test('applyOp setting writes the value into state.settings', () => {
  const state = emptyState();
  applyOp(state, validateOp({ op: 'setting', key: 'base_min', value: '90' }));
  assert.equal(state.settings.base_min, 90);
});

test('validateOp keeps per_week on an activity and clamps it to 1..7', () => {
  const op = validateOp({ op: 'put', table: 'activities', row: { id: 'h2', type: 'habit', name: 'Gym', per_week: 3 } });
  assert.equal(op.row.per_week, 3);
  const big = validateOp({ op: 'put', table: 'activities', row: { id: 'h2', type: 'habit', name: 'Gym', per_week: 9 } });
  assert.equal(big.row.per_week, 7);
});

test('validateOp setting timer_start is an int, timer_activity may be empty', () => {
  assert.equal(validateOp({ op: 'setting', key: 'timer_start', value: '1700000000000' }).value, 1700000000000);
  assert.equal(validateOp({ op: 'setting', key: 'timer_start', value: 0 }).value, 0);
  assert.deepEqual(validateOp({ op: 'setting', key: 'timer_activity', value: '' }), { op: 'setting', key: 'timer_activity', value: '' });
  assert.deepEqual(validateOp({ op: 'setting', key: 'timer_activity', value: 'c1' }), { op: 'setting', key: 'timer_activity', value: 'c1' });
});

test('newId returns a base36 string of time plus 4 chars', () => {
  const id = newId();
  assert.match(id, /^[0-9a-z]+$/);
  assert.ok(id.length >= 8);
  assert.notEqual(newId(), newId());
});

test('validateOp rejects a class with a weekday outside 1..7', () => {
  const row = (weekday) => ({ op: 'put', table: 'class_times', row: { id: 'ct', activity_id: 'c1', weekday, start: '09:00', end: '10:00' } });
  assert.equal(validateOp(row(0)), null);
  assert.equal(validateOp(row(8)), null);
  assert.equal(validateOp(row(7)).row.weekday, 7);
});

test('validateOp rejects a class that does not end after it starts', () => {
  const row = (start, end) => ({ op: 'put', table: 'class_times', row: { id: 'ct', activity_id: 'c1', weekday: 1, start, end } });
  assert.equal(validateOp(row('10:00', '09:00')), null);
  assert.equal(validateOp(row('09:00', '09:00')), null);
  assert.equal(validateOp(row('09:00', '10:00')).row.end, '10:00');
});

test('validateOp setting shop_day must be an integer 0..6', () => {
  const sd = (value) => validateOp({ op: 'setting', key: 'shop_day', value });
  assert.equal(sd('0').value, 0);
  assert.equal(sd(6).value, 6);
  assert.equal(sd(7), null);
  assert.equal(sd(-1), null);
  assert.equal(sd('1.5'), null);
});
