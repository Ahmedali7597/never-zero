import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countUp, dashOffset, dots, ring, safeColor } from '../web/next/js/rings.js';
import { fmt } from '../web/next/js/format.js';

test('dashOffset maps 0..1 to 100..0 and clamps', () => {
  assert.equal(dashOffset(0), 100);
  assert.equal(dashOffset(0.25), 75);
  assert.equal(dashOffset(1), 0);
  assert.equal(dashOffset(1.5), 0);
  assert.equal(dashOffset(-1), 100);
  assert.equal(dashOffset(undefined), 100);
});

test('safeColor keeps only hex colours', () => {
  assert.equal(safeColor('#a1B2c3'), '#a1B2c3');
  assert.equal(safeColor('red;background:url(x)'), '');
  assert.equal(safeColor(undefined), '');
});

test('ring draws from the last shown value, so a re-render animates', () => {
  const first = ring('course1', 0.5, '#123456');
  assert.match(first, /data-to="0.5"/);
  assert.match(first, /stroke-dashoffset:50/);
  const second = ring('course1', 0.8, '#123456');
  assert.match(second, /data-to="0.8"/);
  assert.match(second, /stroke-dashoffset:50/);
});

test('ring ignores a bad colour', () => {
  assert.doesNotMatch(ring('x', 0, 'bad"onload'), /style="--c/);
});

test('dots mark a dot as fresh only when it turned on since the last render', () => {
  const a = dots('habit1', [false, false, false, false, false, false, false]);
  assert.doesNotMatch(a, /fresh/);
  const b = dots('habit1', [false, false, false, false, false, false, true]);
  assert.equal(b.match(/fresh/g).length, 1);
  const c = dots('habit1', [false, false, false, false, false, false, true]);
  assert.doesNotMatch(c, /fresh/);
});

test('fmt gives hours and minutes without a 24-hour clock', () => {
  assert.equal(fmt(125), '2h 5m');
  assert.equal(fmt(45), '45m');
  assert.equal(fmt(-30), '-30m');
  assert.equal(fmt(0), '0m');
});

test('countUp sets the end value at once when from equals to', () => {
  const el = { textContent: '' };
  countUp(el, 30, 30);
  assert.equal(el.textContent, '30m');
});

test('parseKg takes comma or dot, rounds to 0.1, rejects out of range', async () => {
  const { parseKg, WEEKDAYS, PALETTE } = await import('../web/next/js/format.js');
  assert.equal(parseKg('70,4'), 70.4);
  assert.equal(parseKg(' 81.26 '), 81.3);
  assert.equal(parseKg('250'), null);
  assert.equal(parseKg('29.9'), null);
  assert.equal(parseKg('7o'), null);
  assert.equal(WEEKDAYS[0], 'Mon');
  assert.equal(PALETTE.length, 8);
});

test('shortDate shows weekday, month and day', async () => {
  const { shortDate } = await import('../web/next/js/format.js');
  assert.equal(shortDate('2026-12-20'), 'Sun, Dec 20');
});
