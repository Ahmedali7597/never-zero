// Health tab: meals and workout ticks, weigh-ins, the grocery list and the cook steps.
// Ticks and weigh-ins go through queue(); the tab re-renders from state.
import { getState, queue } from './api.js';
import { mealDots, shopWeek, TZ, weekStart } from './rules.js';
import { esc, toast } from './ui.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
let today = null; // `now` from the last render, read by the click handler

const kgStr = (n) => (Math.round(n * 10) / 10).toFixed(1);
const dayGap = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5;
const shortDate = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' })
  .format(new Date(`${date}T12:00:00Z`));
const ticked = (state, key, date) => state.ticks.some((t) => t.key === key && t.date === date);
const byOrder = (list) => [...list].sort((a, b) => a.sort - b.sort);

// '70,4' -> 70.4. Only a plain number from 30 to 200 is accepted. Settings uses it too.
export function parseKg(raw) {
  const s = String(raw).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const kg = Math.round(Number(s) * 10) / 10;
  return kg >= 30 && kg <= 200 ? kg : null;
}

// Weigh-ins oldest first, each with its change from the one before (or from the start) and the gap in days.
function weighRows(state, start) {
  const ws = [...state.weighins].sort((a, b) => a.date.localeCompare(b.date));
  return ws.map((w, i) => {
    const prev = i ? ws[i - 1] : null;
    return { ...w, ch: w.kg - (prev ? prev.kg : start), gap: prev ? dayGap(prev.date, w.date) : 0 };
  });
}

function tickRow(key, date, on, title, meta = '') {
  return `<button class="row" type="button" role="checkbox" aria-checked="${on}" data-tick="${esc(key)}" data-date="${esc(date)}">`
    + `<span class="rb"><span class="name">${esc(title)}</span>${meta ? `<span class="meta">${esc(meta)}</span>` : ''}</span>`
    + `<span class="check${on ? ' on' : ''}" aria-hidden="true"></span></button>`;
}

function summary(state, now, meals) {
  const s = state.settings;
  const done = meals.filter((m) => ticked(state, `meal:${m.id}`, now.date)).length;
  const rows = weighRows(state, s.start_kg);
  const cur = rows.length ? rows[rows.length - 1].kg : s.start_kg;
  const dots = mealDots(state, now).map((on) => `<i class="${on ? 'on' : ''}"></i>`).join('');
  return `<section class="sec"><div class="hsum" style="--c:var(--green)">
    <div class="stack"><span class="sub">Eaten today</span><span class="big">${done}/${meals.length}</span></div>
    <div class="stack end"><span class="sub">${kgStr(cur)} / ${s.goal_kg} kg</span><span class="dots">${dots}</span></div>
  </div></section>`;
}

function eatSection(state, now, meals) {
  const kcal = meals.reduce((a, m) => a + (m.kcal || 0), 0);
  const rows = meals.map((m) => {
    const meta = [m.what, m.kcal ? `~${m.kcal} kcal` : ''].filter(Boolean).join(' · ');
    return tickRow(`meal:${m.id}`, now.date, ticked(state, `meal:${m.id}`, now.date), m.title, meta);
  }).join('');
  return `<section class="sec"><h2>Eat today</h2><div class="group">${rows}</div>
    <p class="foot">Tap each one when you've eaten it. About ${kcal.toLocaleString('en-CA')} kcal a day.</p></section>`;
}

function workoutSection(state, now) {
  const from = weekStart(now.date);
  const n = state.ticks.filter((t) => t.key === 'workout' && t.date >= from && t.date <= now.date).length;
  return `<section class="sec"><h2>Workout · ${n} of 3 this week</h2><div class="group">
    ${tickRow('workout', now.date, ticked(state, 'workout', now.date), 'Workout done today')}</div></section>`;
}

function weightSection(state, now) {
  const s = state.settings;
  const rows = weighRows(state, s.start_kg);
  const last = rows[rows.length - 1];
  const cur = last ? last.kg : s.start_kg;
  const pct = s.goal_kg > s.start_kg ? Math.max(0, Math.min(100, ((cur - s.start_kg) / (s.goal_kg - s.start_kg)) * 100)) : 0;
  const slow = last && last.gap >= 5 && (last.ch / last.gap) * 7 < 0.25;
  const todayW = rows.find((w) => w.date === now.date);
  const history = rows.slice(-4).reverse().map((w) => `<div class="row"><span class="rb"><span class="name">${kgStr(w.kg)} kg</span>`
    + `<span class="meta">${esc(shortDate(w.date))}</span></span><span class="meta">${w.ch >= 0 ? '+' : '−'}${kgStr(Math.abs(w.ch))} kg</span></div>`).join('');
  const placeholder = todayW ? `Today: ${kgStr(todayW.kg)} kg` : 'Weight in kg';
  return `<section class="sec"><h2>Weight</h2><div class="group">
    <div class="hpad"><div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
      <p>${kgStr(cur)} kg now · goal ${s.goal_kg} kg · started ${s.start_kg} kg</p>
      ${slow ? '<p class="hwarn">Under 0.25 kg gained this week. Eat more this week.</p>' : ''}</div>
    ${history}
    <div class="weighrow"><input data-weight-in inputmode="decimal" autocomplete="off" placeholder="${esc(placeholder)}" aria-label="Weight in kg">
      <button class="btn" type="button" data-weigh>Save</button></div>
    <p class="ferr" data-err="weight" hidden></p></div>
    <p class="foot">${DAYS[s.shop_day ?? 0]} morning, before you eat and before you shop. Same scale each time.</p></section>`;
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
  const groups = [...stores].map(([name, list]) => `<div class="group"><div class="gh">${esc(name)}</div>`
    + list.map((it) => tickRow(`buy:${it.id}`, shopDate, ticked(state, `buy:${it.id}`, shopDate), it.title, it.qty || '')).join('')
    + '</div>').join('');
  return `<section class="sec" aria-label="Groceries"><h2>Groceries · ${done} of ${items.length}</h2>${groups}
    <p class="foot">Halal meat only. The list clears itself every ${DAYS[s.shop_day ?? 0]}.</p></section>`;
}

function cookSections(state) {
  return byOrder(state.cook_sections).map((c) => {
    const steps = String(c.steps || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return `<section class="sec" aria-label="${esc(c.title)}"><h2>${esc(c.title)}</h2><div class="group">`
      + `<ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div></section>`;
  }).join('');
}

export function renderHealth(state, now) {
  today = now;
  const s = state.settings;
  const meals = byOrder(state.meals);
  const started = !s.health_from || now.date >= s.health_from;
  const top = started
    ? summary(state, now, meals) + eatSection(state, now, meals) + workoutSection(state, now) + weightSection(state, now)
    : `<p class="banner">Starts ${esc(shortDate(s.health_from))}. The list and recipes are below so you can look ahead.</p>`;
  return top + grocerySection(state, now) + cookSections(state);
}

function saveWeight(root, raw) {
  const kg = parseKg(raw);
  const err = root.querySelector('[data-err="weight"]');
  if (kg === null || !queue({ op: 'put', table: 'weighins', row: { date: today.date, kg } })) {
    err.textContent = 'Type your weight in kg, 30 to 200, like 70.4';
    err.hidden = false;
    return;
  }
  toast(`Saved ${kgStr(kg)} kg`);
}

function toggle(el) {
  const state = getState();
  if (!state) return;
  const { tick: key, date } = el.dataset;
  queue({ op: 'tick', key, date, on: !ticked(state, key, date) });
}

// Bound by app.js after every render. Buttons keep focus in the weight field, so its typed value is read first.
export function bindHealth(root) {
  root.onmousedown = (e) => { if (e.target.closest('button')) e.preventDefault(); };
  root.onclick = (e) => {
    const el = e.target.closest('[data-tick],[data-weigh]');
    if (!el) return;
    const input = root.querySelector('[data-weight-in]');
    const raw = input ? input.value : '';
    // A blur re-renders the tab, so restore what was typed into the fresh field.
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
    const fresh = root.querySelector('[data-weight-in]');
    if (fresh && raw) fresh.value = raw;
    if (el.hasAttribute('data-tick')) toggle(el);
    else saveWeight(root, raw);
  };
}
