// Health tab: meals and workout ticks, weigh-ins, the grocery list and the cook steps.
// Ticks and weigh-ins go through queue(); the tab re-renders from state. Taps read the date at tap time.
import { getState, queue } from '../../js/api.js';
import { mealDots, shopWeek, torontoNow, TZ, weekStart } from '../../js/rules.js';
import { parseKg } from '../../js/health.js';
import { esc, toast } from './kit.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GREEN = '#34c759';
const openCooks = new Set(); // cook section ids left open, so a re-render keeps them open
const wired = new WeakSet();

const kgStr = (n) => (Math.round(n * 10) / 10).toFixed(1);
const dayGap = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5;
const shortDate = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' })
  .format(new Date(`${date}T12:00:00Z`));
const ticked = (state, key, date) => state.ticks.some((t) => t.key === key && t.date === date);
const byOrder = (list) => [...list].sort((a, b) => a.sort - b.sort);

// Weigh-ins oldest first, each with its change from the one before (or from the start) and the gap in days.
function weighRows(state, start) {
  const ws = [...state.weighins].sort((a, b) => a.date.localeCompare(b.date));
  return ws.map((w, i) => {
    const prev = i ? ws[i - 1] : null;
    return { ...w, ch: w.kg - (prev ? prev.kg : start), gap: prev ? dayGap(prev.date, w.date) : 0 };
  });
}

// A tick row toggles as a whole, so it has no link or chevron (same as the Today habit rows).
function tickRow(key, on, title, meta = '') {
  return `<li class="item-content nz-tick" role="checkbox" aria-checked="${on}" data-tick="${esc(key)}">`
    + `<div class="item-inner"><div class="item-title-row"><div class="item-title">${esc(title)}</div>`
    + `<div class="item-after"><span class="check${on ? ' on' : ''}" aria-hidden="true"></span></div></div>`
    + `${meta ? `<div class="item-subtitle">${esc(meta)}</div>` : ''}</div></li>`;
}

const listBox = (rows) => `<div class="list media-list list-strong inset list-dividers"><ul>${rows}</ul></div>`;
const section = (title, body, foot = '') => `<div class="block-title">${title}</div>${body}`
  + (foot ? `<div class="block-footer">${foot}</div>` : '');

function summary(state, now, meals) {
  const s = state.settings;
  const done = meals.filter((m) => ticked(state, `meal:${m.id}`, now.date)).length;
  const rows = weighRows(state, s.start_kg);
  const cur = rows.length ? rows[rows.length - 1].kg : s.start_kg;
  const dots = mealDots(state, now).map((on) => `<i class="${on ? 'on' : ''}"></i>`).join('');
  return `<div class="card"><div class="card-content card-content-padding hsum" style="--c:${GREEN}">`
    + `<div class="stack"><span class="sub">Eaten today</span><span class="big">${done}/${meals.length}</span></div>`
    + `<div class="stack end"><span class="sub">${kgStr(cur)} / ${esc(s.goal_kg)} kg</span><span class="dots">${dots}</span></div>`
    + '</div></div>';
}

function eatSection(state, now, meals) {
  const kcal = meals.reduce((a, m) => a + (m.kcal || 0), 0);
  const rows = meals.map((m) => {
    const key = `meal:${m.id}`;
    const meta = [m.what, m.kcal ? `~${m.kcal} kcal` : ''].filter(Boolean).join(' · ');
    return tickRow(key, ticked(state, key, now.date), m.title, meta);
  }).join('');
  return section('Eat today', listBox(rows), `Tap each one when you've eaten it. About ${kcal.toLocaleString('en-CA')} kcal a day.`);
}

function workoutSection(state, now) {
  const from = weekStart(now.date);
  const n = state.ticks.filter((t) => t.key === 'workout' && t.date >= from && t.date <= now.date).length;
  return section(`Workout · ${n} of 3 this week`, listBox(tickRow('workout', ticked(state, 'workout', now.date), 'Workout done today')));
}

function weightSection(state, now) {
  const s = state.settings;
  const rows = weighRows(state, s.start_kg);
  const last = rows[rows.length - 1];
  const cur = last ? last.kg : s.start_kg;
  const pct = s.goal_kg > s.start_kg ? Math.max(0, Math.min(100, ((cur - s.start_kg) / (s.goal_kg - s.start_kg)) * 100)) : 0;
  const slow = last && last.gap >= 5 && (last.ch / last.gap) * 7 < 0.25;
  const todayW = rows.find((w) => w.date === now.date);
  const history = rows.slice(-4).reverse().map((w) => `<li class="item-content"><div class="item-inner"><div class="item-title-row">`
    + `<div class="item-title">${kgStr(w.kg)} kg</div><div class="item-after">${w.ch >= 0 ? '+' : '−'}${kgStr(Math.abs(w.ch))} kg</div></div>`
    + `<div class="item-subtitle">${esc(shortDate(w.date))}</div></div></li>`).join('');
  const placeholder = todayW ? `Today: ${kgStr(todayW.kg)} kg` : 'Weight in kg';
  return `<div class="block-title">Weight</div>`
    + `<div class="card"><div class="card-content card-content-padding"><div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>`
    + `<p>${kgStr(cur)} kg now · goal ${esc(s.goal_kg)} kg · started ${esc(s.start_kg)} kg</p></div></div>`
    + (slow ? '<div class="nz-banner warn">Under 0.25 kg gained this week. Eat more this week.</div>' : '')
    + (history ? listBox(history) : '')
    + '<div class="list list-strong inset"><ul><li class="item-content item-input"><div class="item-inner"><div class="item-input-wrap">'
    + `<input type="text" inputmode="decimal" autocomplete="off" placeholder="${esc(placeholder)}" aria-label="Weight in kg" data-weight-in>`
    + '</div></div></li></ul></div>'
    + '<div class="block"><button class="button button-fill" type="button" data-weigh>Save</button>'
    + '<p class="nz-err" data-err="weight" hidden></p></div>'
    + `<div class="block-footer">${DAYS[s.shop_day ?? 0]} morning, before you eat and before you shop. Same scale each time.</div>`;
}

function grocerySection(state, now) {
  const s = state.settings;
  const shopDate = shopWeek(now.date, s.shop_day ?? 0);
  const items = byOrder(state.shop_items);
  const stores = new Map();
  for (const it of items) {
    const name = it.store || 'Other';
    if (!stores.has(name)) stores.set(name, []);
    stores.get(name).push(it);
  }
  const done = items.filter((it) => ticked(state, `buy:${it.id}`, shopDate)).length;
  const groups = [...stores].map(([name, list]) => `<div class="block-title">${esc(name)}</div>`
    + listBox(list.map((it) => tickRow(`buy:${it.id}`, ticked(state, `buy:${it.id}`, shopDate), it.title, it.qty || '')).join(''))).join('');
  return `<div class="block-title">Groceries · ${done} of ${items.length}</div>${groups}`
    + `<div class="block-footer">The list clears itself every ${DAYS[s.shop_day ?? 0]}.</div>`;
}

function cookSections(state) {
  const items = byOrder(state.cook_sections).map((c) => {
    const id = String(c.id);
    const steps = String(c.steps || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return `<li class="accordion-item${openCooks.has(id) ? ' accordion-item-opened' : ''}" data-cook="${esc(id)}">`
      + `<a class="item-content item-link accordion-item-toggle"><div class="item-inner"><div class="item-title">${esc(c.title)}</div></div></a>`
      + `<div class="accordion-item-content"><div class="block"><ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div></div></li>`;
  }).join('');
  return items ? `<div class="block-title">How to cook</div><div class="list accordion-list list-strong inset list-dividers"><ul>${items}</ul></div>` : '';
}

export function render(state, now) {
  const s = state.settings;
  const meals = byOrder(state.meals);
  const started = !s.health_from || now.date >= s.health_from;
  const top = started
    ? summary(state, now, meals) + eatSection(state, now, meals) + workoutSection(state, now) + weightSection(state, now)
    : `<div class="nz-banner">Starts ${esc(shortDate(s.health_from))}. The list and recipes are below so you can look ahead.</div>`;
  return top + grocerySection(state, now) + cookSections(state);
}

function toggle(el) {
  const state = getState();
  if (!state) return;
  const now = torontoNow(Number(localStorage.nz2_now) || Date.now());
  const key = el.dataset.tick;
  const date = key.startsWith('buy:') ? shopWeek(now.date, state.settings.shop_day ?? 0) : now.date;
  queue({ op: 'tick', key, date, on: !ticked(state, key, date) });
}

function saveWeight(root, raw) {
  const kg = parseKg(raw);
  const err = root.querySelector('[data-err="weight"]');
  const date = torontoNow(Number(localStorage.nz2_now) || Date.now()).date;
  if (kg === null || !queue({ op: 'put', table: 'weighins', row: { date, kg } })) {
    err.textContent = 'Type your weight in kg, 30 to 200, like 70.4';
    err.hidden = false;
    return;
  }
  toast(`Saved ${kgStr(kg)} kg`);
}

// F7 fires these on the accordion item and they bubble up to the page; wired once per page element.
function wire(root) {
  if (wired.has(root)) return;
  wired.add(root);
  root.addEventListener('accordion:opened', (e) => openCooks.add(e.target.dataset.cook));
  root.addEventListener('accordion:closed', (e) => openCooks.delete(e.target.dataset.cook));
}

// Buttons keep focus in the weight field, so its typed value is read first.
export function bind(root) {
  wire(root);
  root.onmousedown = (e) => { if (e.target.closest('button')) e.preventDefault(); };
  root.onclick = (e) => {
    const el = e.target.closest('[data-tick],[data-weigh]');
    if (!el) return;
    const input = root.querySelector('[data-weight-in]');
    const raw = input ? input.value : '';
    // A blur can re-render the tab, so restore what was typed into the fresh field.
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
    const fresh = root.querySelector('[data-weight-in]');
    if (fresh && raw) fresh.value = raw;
    if (el.hasAttribute('data-tick')) toggle(el);
    else saveWeight(root, raw);
  };
}
