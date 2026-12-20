// Framework7 list-input helpers for the preview's Settings pages. Same names and arguments as web/js/forms.js.
// Each field returns an <li> row, so the caller wraps the rows with fieldList(). Each field carries data-f=key.
import { PALETTE, WEEKDAYS } from '../../js/forms.js';
import { esc } from './kit.js';
import { safeColor } from './rings.js';

// Label, control and the inline error line (hidden until setError fills it).
function row(label, control, key) {
  const err = key ? `<div class="item-input-info" data-err="${esc(key)}" hidden></div>` : '';
  return `<li class="item-content item-input"><div class="item-inner"><div class="item-title item-label">${esc(label)}</div>`
    + `<div class="item-input-wrap">${control}</div>${err}</div></li>`;
}

// An inset Framework7 list. attrs is extra markup on the list, e.g. data-save="activity".
export const fieldList = (rows, attrs = '') => `<div class="list list-strong inset list-dividers"${attrs}><ul>${rows}</ul></div>`;

export function textField(key, label, value = '', placeholder = '') {
  return row(label, `<input type="text" data-f="${esc(key)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`, key);
}

export function numberField(key, label, value, min, max) {
  return row(label, `<input type="number" data-f="${esc(key)}" inputmode="numeric" min="${min}" max="${max}" step="1" value="${esc(value)}">`, key);
}

export function timeField(key, label, value = '') {
  return row(label, `<input type="time" data-f="${esc(key)}" value="${esc(value)}">`, key);
}

export function dateField(key, label, value = '') {
  return row(label, `<input type="date" data-f="${esc(key)}" value="${esc(value)}">`, key);
}

export function selectField(key, label, options, value) {
  const opts = options.map(([v, text]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('');
  return row(label, `<select data-f="${esc(key)}">${opts}</select>`, key);
}

export function weekdayField(key, label, value = 1) {
  return selectField(key, label, WEEKDAYS.map((name, i) => [i + 1, name]), value);
}

// Hidden input holds the value; swatches call pickColour.
export function colourField(value) {
  const c = safeColor(value) || PALETTE[0][1];
  const swatches = PALETTE.map(([name, hex]) => `<button class="swatch" type="button" data-color="${hex}" aria-label="${esc(name)}" aria-pressed="${hex === c}" style="--c:${hex}"></button>`).join('');
  return `<li class="item-content item-input"><div class="item-inner"><div class="item-title item-label">Colour</div>`
    + `<div class="colourf"><input type="hidden" data-f="color" value="${c}"><div class="swatches">${swatches}</div></div></div></li>`;
}

// Sets the swatch's colour into its field and fires change, so an autosaving list picks it up.
export function pickColour(btn) {
  const box = btn.closest('.colourf');
  const input = box.querySelector('input[data-f="color"]');
  input.value = btn.dataset.color;
  for (const b of box.querySelectorAll('[data-color]')) b.setAttribute('aria-pressed', String(b === btn));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

// Every [data-f] inside box, as { key: value }.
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
