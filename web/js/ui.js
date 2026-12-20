// Shared UI pieces: escaping, durations, toast, bottom sheet, swipe to delete, large title.
const $ = (id) => document.getElementById(id);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

// 125 -> '2h 5m', 45 -> '45m', 0 -> '0m'
export function fmt(min) {
  const m = Math.abs(Math.round(min));
  const sign = Math.round(min) < 0 ? '-' : '';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${sign}${h}h ${r}m` : `${sign}${r}m`;
}

let toastTimer = 0;
function hideToast() {
  $('toast').classList.remove('show');
}

export function toast(msg, undoFn) {
  $('toastmsg').textContent = msg;
  const undo = $('toastundo');
  undo.hidden = !undoFn;
  undo.onclick = () => { hideToast(); undoFn?.(); };
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 4000);
}

let sheetOpen = false;
let clearTimer = 0;

export function isSheetOpen() {
  return sheetOpen;
}

// html is built by the caller with esc(); bind(bodyEl) wires its controls.
export function openSheet({ title, sub = '', color = '', html, bind }) {
  const sheet = $('sheet');
  clearTimeout(clearTimer);
  if (color) sheet.style.setProperty('--c', color);
  sheet.innerHTML = `
    <div class="sheet-head" data-grab>
      <div class="grabber"></div>
      <div class="headrow">
        <span class="cdot"></span>
        <div class="t"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>
        <button class="done-btn" type="button" data-close>Done</button>
      </div>
    </div>
    <div class="sheet-body">${html}</div>`;
  sheet.querySelector('[data-close]').onclick = closeSheet;
  bind?.(sheet.querySelector('.sheet-body'));
  enableDrag(sheet.querySelector('[data-grab]'));
  sheet.classList.add('open');
  sheet.setAttribute('aria-hidden', 'false');
  $('scrim').classList.add('open');
  $('scrim').onclick = closeSheet;
  sheetOpen = true;
  // Any old content just went away, and with it any focused field (no blur fires).
  document.dispatchEvent(new Event('sheetchanged'));
}

export function closeSheet() {
  const sheet = $('sheet');
  sheet.classList.remove('open', 'drag');
  sheet.style.transform = '';
  sheet.setAttribute('aria-hidden', 'true');
  $('scrim').classList.remove('open');
  sheetOpen = false;
  // Clear the content after the slide-out, unless a new sheet opened meanwhile.
  // 'sheetchanged' fires once the content is gone, so app.js can run a render it deferred.
  clearTimer = setTimeout(() => {
    if (sheetOpen) return;
    sheet.innerHTML = '';
    document.dispatchEvent(new Event('sheetchanged'));
  }, 500);
}

// Drag the grabber area down to dismiss; past 120 px closes, otherwise it snaps back.
function enableDrag(handle) {
  const sheet = $('sheet');
  let startY = null;
  handle.onpointerdown = (e) => {
    if (e.target.closest("button")) return; // Done: pointer capture would send its click to the header
    startY = e.clientY;
    sheet.classList.add('drag');
    handle.setPointerCapture(e.pointerId);
  };
  handle.onpointermove = (e) => {
    if (startY === null) return;
    sheet.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`;
  };
  const end = (e) => {
    if (startY === null) return;
    const dy = e.clientY - startY;
    startY = null;
    sheet.classList.remove('drag');
    if (dy > 120) closeSheet();
    else sheet.style.transform = '';
  };
  handle.onpointerup = end;
  handle.onpointercancel = end;
}

// rowEl is an .entry with a .ein face and an .edel button. Drag left past half the row
// to delete, or drag to reveal the button and tap it.
export function swipeToDelete(rowEl, onDelete) {
  const REVEAL = 88;
  const face = rowEl.querySelector('.ein') || rowEl;
  let x0 = null;
  let open = false;
  const offset = (x) => Math.max(-rowEl.offsetWidth, Math.min(0, x - x0 + (open ? -REVEAL : 0)));
  rowEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.edel')) return; // Delete tap: capture would send its click to the row
    x0 = e.clientX;
    face.style.transition = 'none';
    rowEl.setPointerCapture(e.pointerId);
  });
  rowEl.addEventListener('pointermove', (e) => {
    if (x0 !== null) face.style.transform = `translateX(${offset(e.clientX)}px)`;
  });
  const end = (e) => {
    if (x0 === null) return;
    const dx = offset(e.clientX);
    x0 = null;
    face.style.transition = '';
    if (dx < -rowEl.offsetWidth / 2) { onDelete(); return; }
    open = dx < -REVEAL / 2;
    face.style.transform = open ? `translateX(-${REVEAL}px)` : '';
  };
  rowEl.addEventListener('pointerup', end);
  rowEl.addEventListener('pointercancel', end);
  rowEl.querySelector('.edel')?.addEventListener('click', onDelete);
}

// The large title shrinks into a compact title once the list scrolls.
export function largeTitle(scrollEl, titleEl) {
  const update = () => titleEl.classList.toggle('compact', scrollEl.scrollTop > 24);
  scrollEl.addEventListener('scroll', update, { passive: true });
  update();
}
