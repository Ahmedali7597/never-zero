// Framework7 app instance and the shared UI helpers for the preview's tab screens.
// The vendored classic script sets window.Framework7 before this module runs.
const Framework7 = window.Framework7;

export const f7 = new Framework7({
  el: '#app',
  theme: 'ios',
  darkMode: 'auto',
  iosSwipeBack: true,
});
// Each tab is its own view with its own page stack. Settings sub-pages will add routes here later.
f7.views.create('#view-today', { main: true });
f7.views.create('#view-health');
f7.views.create('#view-settings');

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

// Toasts are HTML, so the message is escaped. The Undo button only appears when undoFn is given.
export function toast(msg, undoFn) {
  f7.toast.create({
    text: esc(msg),
    closeTimeout: 4000,
    closeButton: Boolean(undoFn),
    closeButtonText: 'Undo',
    on: { closeButtonClick: () => undoFn?.() },
  }).open();
}

// True while a sheet, popup, popover, dialog or swipe-out is open, or a text field has focus.
// Checkboxes and radios are excluded, as in the live app: a switch needs no held render.
export function isBusy() {
  if (document.querySelector('.sheet-modal.modal-in, .popup.modal-in, .popover.modal-in, .actions-modal.modal-in, .dialog.modal-in, .swipeout-opened')) return true;
  const el = document.activeElement;
  if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return false;
  return !(el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.type));
}

// Asks app.js to re-render the active tab now, or once isBusy() is false.
// ponytail: polls every 300 ms until the sheet or field closes, instead of listening for each close event.
let held = null;
export function requestRender() {
  if (!isBusy()) {
    document.dispatchEvent(new Event('nz-render'));
    return;
  }
  if (held) return;
  held = setInterval(() => {
    if (isBusy()) return;
    clearInterval(held);
    held = null;
    document.dispatchEvent(new Event('nz-render'));
  }, 300);
}
