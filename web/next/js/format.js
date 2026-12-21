// Minutes as text, same as fmt in web/js/ui.js: 125 -> '2h 5m', 45 -> '45m', 0 -> '0m'.
// Kept here so the preview never imports the old ui.js.
export function fmt(min) {
  const m = Math.abs(Math.round(min));
  const sign = Math.round(min) < 0 ? '-' : '';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${sign}${h}h ${r}m` : `${sign}${r}m`;
}

// Colour choices for courses and habits, and weekday names (Mon first).
export const PALETTE = [
  ['Blue', '#007AFF'], ['Orange', '#FF9500'], ['Purple', '#AF52DE'], ['Indigo', '#5856D6'],
  ['Teal', '#30B0C7'], ['Pink', '#FF2D55'], ['Green', '#34C759'], ['Yellow', '#FFCC00'],
];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// A typed weight in kg, comma or dot, rounded to 0.1; null unless 30..200.
export function parseKg(raw) {
  const s = String(raw).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const kg = Math.round(Number(s) * 10) / 10;
  return kg >= 30 && kg <= 200 ? kg : null;
}

// A YYYY-MM-DD date as 'Sun, Dec 20'. Read at noon UTC, so the day can't shift.
export const shortDate = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
  .format(new Date(`${date}T12:00:00Z`));
