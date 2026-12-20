// Expected values read from PrayerCal on Google Calendar (2026-12-19), Toronto time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prayerTimes } from '../worker/src/prayer.js';

const EXPECTED = {
  '2026-12-20': { fajr: '06:11', dhuhr: '12:17', asr: '15:05', maghrib: '16:46', isha: '18:21' },
  '2027-01-15': { fajr: '06:13', dhuhr: '12:29', asr: '15:27', maghrib: '17:09', isha: '18:39' },
};

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

for (const [date, want] of Object.entries(EXPECTED)) {
  test(`prayerTimes(${date}) matches PrayerCal within 1 minute`, () => {
    const got = prayerTimes(date);
    for (const name of Object.keys(want)) {
      const diff = Math.abs(toMinutes(got[name]) - toMinutes(want[name]));
      assert.ok(diff <= 1, `${name}: got ${got[name]}, PrayerCal ${want[name]}`);
    }
  });
}
