// Form field helpers for the Settings pages. Each field carries data-f=key; readFields reads them back.
import { esc } from './ui.js';
import { safeColor } from './logsheet.js';

export const PALETTE = [
  ['Blue', '#007AFF'], ['Orange', '#FF9500'], ['Purple', '#AF52DE'], ['Indigo', '#5856D6'],
  ['Teal', '#30B0C7'], ['Pink', '#FF2D55'], ['Green', '#34C759'], ['Yellow', '#FFCC00'],
];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function row(label, control, key) {
  const err = key ? `<span class="ferr" data-err="${esc(key)}" hidden></span>` : '';
  return `<label class="frow"><span class="flab">${esc(label)}</span>${control}${err}</label>`;
}

export function textField(key, label, value = '', placeholder = '') {
  return row(label, `<input data-f="${esc(key)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`, key);
}

export function numberField(key, label, value, min, max) {
  return row(label, `<input data-f="${esc(key)}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${esc(value)}">`, key);
}

export function timeField(key, label, value = '') {
  return row(label, `<input data-f="${esc(key)}" type="time" value="${esc(value)}">`, key);
}

export function dateField(key, label, value = '') {
  return row(label, `<input data-f="${esc(key)}" type="date" value="${esc(value)}">`, key);
}

export function selectField(key, label, options, value) {
  const opts = options.map(([v, text]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('');
  return row(label, `<select data-f="${esc(key)}">${opts}</select>`, key);
}

export function weekdayField(key, label, value = 1) {
  const opts = WEEKDAYS.map((name, i) => [i + 1, name]);
  return selectField(key, label, opts, value);
}

// Hidden input holds the value; swatches call pickColour.
export function colourField(value) {
  const c = safeColor(value) || PALETTE[0][1];
  const swatches = PALETTE.map(([name, hex]) => `<button class="swatch" type="button" data-color="${hex}" aria-label="${esc(name)}" aria-pressed="${hex === c}" style="--c:${hex}"></button>`).join('');
  return `<div class="colourf"><input type="hidden" data-f="color" value="${c}"><div class="swatches">${swatches}</div></div>`;
}

// Sets the swatch's colour into its field and fires change, so an autosaving page picks it up.
export function pickColour(btn) {
  const box = btn.closest('.colourf');
  const input = box.querySelector('input[data-f="color"]');
  input.value = btn.dataset.color;
  for (const b of box.querySelectorAll('[data-color]')) b.setAttribute('aria-pressed', String(b === btn));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

// Every [data-f] inside box, as { key: value }. Checkboxes give a boolean.
export function readFields(box) {
  const out = {};
  for (const el of box.querySelectorAll('[data-f]')) {
    out[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return out;
}

// Shows or clears the inline message under a field.
export function setError(box, key, msg = '') {
  const el = box.querySelector(`[data-err="${key}"]`);
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}
