// Prayer times for Hamilton, ON, computed on the server (no outside service).
// Standard methods miss PrayerCal by 6-11 min on Fajr and Isha, so the angles
// are custom: found by grid search against PrayerCal (worst gap 1 min).
import { Coordinates, CalculationParameters, PrayerTimes, Madhab } from 'adhan';

const COORDS = new Coordinates(43.2557, -79.8711);
export const METHOD = new CalculationParameters('PrayerCal match', 17, 16.2);
METHOD.madhab = Madhab.Hanafi;

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Toronto',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// date: 'YYYY-MM-DD'. Returns 'HH:MM' Toronto times.
export function prayerTimes(date) {
  const [y, m, d] = date.split('-').map(Number);
  const times = new PrayerTimes(COORDS, new Date(y, m - 1, d, 12), METHOD);
  const fmt = (t) => clock.format(t);
  return {
    fajr: fmt(times.fajr),
    dhuhr: fmt(times.dhuhr),
    asr: fmt(times.asr),
    maghrib: fmt(times.maghrib),
    isha: fmt(times.isha),
  };
}
