// Health plan editor: plan settings, then meals, grocery items and cook sections. Rows autosave on change,
// swipe to delete (with undo, via removeRow), and add through a sheet. Same limits and messages as web/js/settings.js.
import { getState, queue } from '../../js/api.js';
import { newId, validateOp } from '../../js/ops.js';
import { parseKg } from '../../js/health.js';
import { esc } from './kit.js';
import { dateField, fieldList, numberField, readFields, selectField, setError, textField } from './fields.js';
import { formSheet, swipeRow } from './settings-activities.js';

const DAY_OPTIONS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => [String(i), d]);
const NEW_STORE = '__new';
const SAVE_KIND = { meals: 'meal', shop_items: 'shop', cook_sections: 'cook' };
const HEALTH_TABLE = { meal: 'meals', shop: 'shop_items', cook: 'cook_sections' };
const HEALTH_LABEL = { meals: 'meal', shop_items: 'grocery item', cook_sections: 'cook section' };
const HEALTH_FIELDS = {
  meals: (v) => ({ what: v.what.trim() || null, kcal: v.kcal.trim() || null }),
  shop_items: (v) => ({ store: v.store.trim() || null, qty: v.qty.trim() || null }),
  cook_sections: (v) => ({ steps: v.steps.trim() || null }),
};

const bySort = (list) => [...list].sort((x, y) => x.sort - y.sort);
const section = (title, html) => `<div class="block-title">${esc(title)}</div>${html}`;
const addRow = (act, label) => `<div class="nz-btnrow"><button class="button button-fill" type="button" data-act="${act}">${esc(label)}</button></div>`;

// Steps are a multi-line textarea row, with its own message line.
const stepsRow = (value) => `<li class="item-content item-input"><div class="item-inner"><div class="item-title item-label">Steps, one per line</div>`
  + `<div class="item-input-wrap"><textarea data-f="steps" rows="8">${esc(value)}</textarea></div>`
  + '<div class="item-input-info" data-err="steps" hidden></div></div></li>';

// One editable row: a swipe-to-delete header with its name, then its fields, which autosave as a block.
function healthBlock(table, id, name, rows) {
  const head = swipeRow(table, id, `<div class="item-content swipeout-content"><div class="item-inner"><div class="item-title">${esc(name || 'Untitled')}</div></div></div>`);
  return fieldList(head + rows, ` data-save="${SAVE_KIND[table]}" data-id="${esc(id)}"`);
}

const mealRows = (m) => textField('title', 'Meal', m.title) + textField('what', 'What', m.what || '') + numberField('kcal', 'Kcal', m.kcal ?? '', 0, 3000);
const itemRows = (it) => textField('store', 'Store', it.store || '') + textField('title', 'Item', it.title) + textField('qty', 'Amount', it.qty || '');
const cookRows = (c) => textField('title', 'Title', c.title) + stepsRow(c.steps || '');

// ---- page ----

export function healthBody(state) {
  const s = state.settings;
  const plan = fieldList(textField('start_kg', 'Start kg', String(s.start_kg ?? ''))
    + textField('goal_kg', 'Goal kg', String(s.goal_kg ?? ''))
    + selectField('shop_day', 'Shop day', DAY_OPTIONS, String(s.shop_day ?? 0))
    + dateField('health_from', 'Starts', s.health_from || ''), ' data-save="health"');
  const meals = bySort(state.meals).map((m) => healthBlock('meals', m.id, m.title, mealRows(m))).join('');
  const items = bySort(state.shop_items).map((it) => healthBlock('shop_items', it.id, it.title, itemRows(it))).join('');
  const cook = bySort(state.cook_sections).map((c) => healthBlock('cook_sections', c.id, c.title, cookRows(c))).join('');
  return section('Plan', plan)
    + section('Meals', meals + addRow('add-meal', 'Add meal'))
    + section('Groceries', items + addRow('add-item', 'Add grocery item'))
    + section('Cook steps', cook + addRow('add-section', 'Add cook section'));
}

// ---- checks and writes ----

// Plan settings. Weights use the same reading as the Health tab: 30..200 kg, a comma decimal is fine.
export function saveHealthSetting(el) {
  const box = el.closest('[data-save]');
  const key = el.dataset.f;
  setError(box, key, '');
  const raw = el.value.trim();
  if (!raw) { setError(box, key, 'Enter a value'); return; }
  if (key.endsWith('_kg')) {
    const kg = parseKg(raw);
    if (kg === null) { setError(box, key, 'Enter a weight from 30 to 200 kg'); return; }
    if (!queue({ op: 'setting', key, value: kg })) setError(box, key, 'Enter a weight from 30 to 200 kg');
    return;
  }
  if (!queue({ op: 'setting', key, value: raw })) setError(box, key, 'Enter a valid value');
}

// Checks one meal, grocery item or cook section and returns the full row, or null with the message shown.
function healthRow(box, table, base, v) {
  const title = v.title.trim();
  setError(box, 'title', title ? '' : 'Enter a title');
  if (!title) return null;
  if (table === 'meals') {
    setError(box, 'what', '');
    setError(box, 'kcal', '');
    if (v.what.trim().length > 200) { setError(box, 'what', 'Keep it to 200 characters or fewer'); return null; }
    const kcal = v.kcal.trim();
    if (kcal !== '' && !(/^\d+$/.test(kcal) && Number(kcal) <= 3000)) { setError(box, 'kcal', 'Enter whole kcal from 0 to 3000'); return null; }
  }
  setError(box, 'steps', '');
  if (table === 'cook_sections' && v.steps.length > 4000) { setError(box, 'steps', 'Too long: 4000 characters at most'); return null; }
  const row = { ...base, title, ...HEALTH_FIELDS[table](v) };
  if (!validateOp({ op: 'put', table, row })) { setError(box, 'title', 'Check this field'); return null; }
  return row;
}

// An existing row autosaves its block on change. box.dataset.save is meal, shop or cook.
export function saveHealthRow(box) {
  const table = HEALTH_TABLE[box.dataset.save];
  const base = getState()[table].find((r) => r.id === box.dataset.id);
  if (!base) return;
  const row = healthRow(box, table, base, readFields(box));
  if (row) queue({ op: 'put', table, row });
}

const storeNames = (state) => [...new Set(bySort(state.shop_items).map((it) => it.store).filter(Boolean))];
const SHEET_FIELDS = {
  meals: () => textField('title', 'Meal', '', 'Required') + textField('what', 'What') + numberField('kcal', 'Kcal', '', 0, 3000),
  shop_items: () => {
    const stores = storeNames(getState());
    const options = [...stores, NEW_STORE].map((n) => [n, n === NEW_STORE ? 'New store' : n]);
    return selectField('store_pick', 'Store', options, stores[0] || NEW_STORE)
      + textField('store_new', 'New store name')
      + textField('title', 'Item', '', 'Required') + textField('qty', 'Amount');
  },
  cook_sections: () => textField('title', 'Title', '', 'Required') + stepsRow(''),
};

// Queues a new row from the add sheet. Returns true when it was queued.
function addHealthRow(box, table, sort) {
  const v = readFields(box);
  if (table === 'shop_items') {
    if (v.store_pick === NEW_STORE && !v.store_new.trim()) { setError(box, 'store_new', 'Enter a store name'); return false; }
    v.store = v.store_pick === NEW_STORE ? v.store_new.trim() : v.store_pick;
  }
  const row = healthRow(box, table, { id: newId(), sort }, v);
  if (!row) return false;
  queue({ op: 'put', table, row });
  return true;
}

function openHealthSheet(table) {
  const sort = Math.max(0, ...getState()[table].map((r) => r.sort)) + 1;
  const html = fieldList(SHEET_FIELDS[table]()) + '<div class="nz-btnrow"><button class="button button-fill" type="button" data-add-new>Add</button></div>';
  formSheet(`New ${HEALTH_LABEL[table]}`, html, (e, sheet) => {
    if (e.target.closest('[data-add-new]') && addHealthRow(sheet.el, table, sort)) sheet.close();
  });
}

// Actions from the health page's add buttons. Same signature as the other settings actions.
export const HEALTH_ACTIONS = {
  'add-meal': () => openHealthSheet('meals'),
  'add-item': () => openHealthSheet('shop_items'),
  'add-section': () => openHealthSheet('cook_sections'),
};
