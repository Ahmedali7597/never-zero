// Visual pieces of the Today tab: course rings, 7-day dots and the count-up summary.
// Each keeps the value it last showed, so a re-render animates from there, not from zero.
// Under prefers-reduced-motion everything is set at once.
import { fmt } from './format.js';

const shown = new Map();
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp01 = (p) => Math.min(1, Math.max(0, Number(p) || 0));

// Only a hex colour goes into a CSS value, so a bad colour can't inject CSS.
export function safeColor(c) {
  return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '';
}

// Fraction 0..1 to the stroke-dashoffset of a circle drawn with pathLength 100.
export function dashOffset(pct) {
  return 100 - clamp01(pct) * 100;
}

// key (the activity id) ties the ring to its last shown value.
export function ring(key, pct, color) {
  const id = `ring:${key}`;
  const to = clamp01(pct);
  const from = !reduced() && shown.has(id) ? shown.get(id) : to;
  shown.set(id, to);
  const c = safeColor(color);
  return `<svg class="ring"${c ? ` style="--c:${c}"` : ''} viewBox="0 0 36 36" aria-hidden="true">`
    + '<circle class="ring-track" cx="18" cy="18" r="15.9" pathLength="100"/>'
    + `<circle class="ring-fill" data-to="${to}" cx="18" cy="18" r="15.9" pathLength="100" style="stroke-dashoffset:${dashOffset(from)}"/>`
    + '</svg>';
}

// Moves rings from the value they were drawn with to their new value. Call after the markup is in the page.
export function animateRings(root) {
  const fills = root.querySelectorAll('.ring-fill[data-to]');
  if (!fills.length || reduced()) return;
  // ponytail: a forced layout so the start value is applied before the change, which lets the CSS transition run.
  void root.offsetWidth;
  for (const el of fills) el.style.strokeDashoffset = dashOffset(Number(el.dataset.to));
}

// Seven dots, oldest first. A dot that turned on since the last render gets the 'fresh' class and pops in.
export function dots(key, cells, color) {
  const id = `dots:${key}`;
  const prev = shown.get(id);
  shown.set(id, cells);
  const c = safeColor(color);
  const html = cells.map((on, i) => `<i class="${on ? 'on' : ''}${prev && on && !prev[i] ? ' fresh' : ''}"></i>`).join('');
  return `<span class="dots"${c ? ` style="--c:${c}"` : ''}>${html}</span>`;
}

// Counts el's text from `from` to `to` over about 400 ms. Reduced motion shows the end value at once.
export function countUp(el, from, to, ms = 400) {
  if (from === to || reduced()) {
    el.textContent = fmt(to);
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = fmt(from + (to - from) * k);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
