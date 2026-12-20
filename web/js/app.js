// Entry point: tabs, key setup, render on change and on date roll, update check, service worker.
import { getKey, getState, onChange, setKey, startSync, subscribePush, syncStatus } from './api.js';
import { TZ, torontoNow } from './rules.js';
import { isSheetOpen, largeTitle } from './ui.js';
import { renderToday, bindToday } from './today.js';
import { renderHealth, bindHealth } from './health.js';
import { renderSettings, bindSettings } from './settings.js';

const TABS = {
  today: { title: 'Today', render: renderToday, bind: bindToday },
  health: { title: 'Health', render: renderHealth, bind: bindHealth },
  settings: { title: 'Settings', render: renderSettings, bind: bindSettings },
};
const TAB_KEY = 'nz2-tab';
const RELOAD_KEY = 'nz2-reloaded';
const BANNERS = {
  offline: 'Offline. Changes are kept on this phone and sent when you are back online.',
  error: "Can't save right now. Will retry.",
  badkey: 'That app key was not accepted. Paste it again.',
};

const $ = (id) => document.getElementById(id);
const view = $('view');
const scroll = $('scroll');
const saved = localStorage.getItem(TAB_KEY);
let tab = Object.hasOwn(TABS, saved) ? saved : 'today';
let lastDate = null;

function keyScreen() {
  return `
    <section class="sec">
      <div class="group keyscreen">
        <p>Paste your app key to load your data.</p>
        <div class="linkin">
          <input id="keyin" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="App key">
          <button class="btn" id="keysave" type="button">Save</button>
        </div>
      </div>
    </section>`;
}

function bindKey() {
  const input = $('keyin');
  const save = () => setKey(input.value);
  $('keysave').onclick = save;
  input.onkeydown = (e) => { if (e.key === 'Enter') save(); };
}

function dateLine(now) {
  const d = new Date(`${now.date}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(d);
}

function setBanner(status) {
  const el = $('banner');
  const msg = BANNERS[status];
  el.textContent = msg || '';
  el.classList.toggle('warn', status === 'badkey' || status === 'error');
  el.hidden = !msg;
}

// True while the user is typing in the main view or the sheet.
function isEditing() {
  const el = document.activeElement;
  if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return false;
  if (el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.type)) return false; // switches don't need a held render
  return view.contains(el) || $('sheet').contains(el);
}

// Re-renders now, or once the field being typed in blurs. Only one render is held back at a time.
// The hold is released too if that field leaves the document without a blur (e.g. a sheet closes).
let pending = null; // { el, onBlur } while a render is held
function releasePending() {
  if (!pending) return;
  pending.el.removeEventListener('blur', pending.onBlur);
  pending = null;
}
function requestRender() {
  if (pending && !pending.el.isConnected) releasePending();
  if (!isEditing()) { releasePending(); render(); return; }
  if (pending) return;
  const el = document.activeElement;
  const onBlur = () => { releasePending(); requestRender(); };
  pending = { el, onBlur };
  el.addEventListener('blur', onBlur);
}

function render() {
  const now = torontoNow(Number(localStorage.nz2_now) || Date.now());
  lastDate = now.date;
  $('dateline').textContent = dateLine(now);
  const status = syncStatus();
  setBanner(status);

  document.querySelectorAll('.tab').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  });
  $('title').textContent = getKey() ? TABS[tab].title : 'Never Zero';

  if (status === 'nokey' || status === 'badkey') {
    view.innerHTML = keyScreen();
    bindKey();
    return;
  }
  const state = getState();
  if (!state) {
    view.innerHTML = `<p class="empty">${status === 'offline' ? 'Waiting for a connection.' : 'Loading.'}</p>`;
    return;
  }
  view.innerHTML = TABS[tab].render(state, now);
  TABS[tab].bind(view);
}

// Reloads once per new version. Skipped while a sheet or a text field is in use,
// checked again after the fetch because the user can act during it.
function busy() {
  return isSheetOpen() || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
}

async function checkForUpdate() {
  const current = document.querySelector('meta[name="version"]').content;
  if (current === '__VERSION__' || busy()) return;
  try {
    const res = await fetch(`version.txt?fresh=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const latest = (await res.text()).trim();
    if (latest && latest !== current && sessionStorage.getItem(RELOAD_KEY) !== latest && !busy()) {
      sessionStorage.setItem(RELOAD_KEY, latest);
      location.reload();
    }
  } catch { /* offline: check again next time */ }
}

document.querySelectorAll('.tab').forEach((b) => {
  b.addEventListener('click', () => {
    tab = b.dataset.tab;
    localStorage.setItem(TAB_KEY, tab);
    scroll.scrollTop = 0;
    render();
  });
});

largeTitle(scroll, $('title'));
onChange(requestRender);
document.addEventListener('sheetchanged', requestRender);
startSync();
// On resume the date may have rolled over while the page was hidden, so re-render before any tap.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  requestRender();
  checkForUpdate();
});
// Roll to the new day when the app is left open past midnight.
setInterval(() => { if (torontoNow(Number(localStorage.nz2_now) || Date.now()).date !== lastDate) requestRender(); }, 60000);
// The old app's storage held a copy of the key and its Apps Script URL. The new app never reads it.
localStorage.removeItem('never-zero-v2');
render();
checkForUpdate();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// Quietly refresh the push subscription on open once notifications are allowed.
if (getKey() && 'Notification' in window && Notification.permission === 'granted') {
  subscribePush().catch(() => {});
}
