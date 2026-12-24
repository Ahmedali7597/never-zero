// Entry point: key screen and banners, tab renderers, re-render on change, date roll, resume and update check.
import { getKey, getState, onChange, setKey, startSync, subscribePush, syncStatus } from './api.js';
import { TZ, torontoNow } from './rules.js';
import { esc, f7, isBusy, requestRender } from './kit.js';
import * as today from './today.js';
import * as health from './health.js';
import * as settings from './settings.js';

const LABELS = { today: 'Today', health: 'Health', settings: 'Settings' };
const TAB_KEY = 'nz2-tab';
const RELOAD_KEY = 'nz2-reloaded';
const BANNERS = {
  offline: 'Offline. Changes are kept on this phone and sent when you are back online.',
  error: "Can't save right now. Will retry.",
  badkey: 'That app key was not accepted. Paste it again.',
};

const tabs = {};
// A tab supplies render(state, now) -> html and bind(el) for its page content.
export function registerTab(name, def) {
  tabs[name] = def;
}

registerTab('today', today);
registerTab('health', health);
registerTab('settings', settings);

let tab = Object.hasOwn(tabs, localStorage.getItem(TAB_KEY)) ? localStorage.getItem(TAB_KEY) : 'today';
let lastDate = null;

// The date line under the title, in Toronto time.
function dateLine(now) {
  const d = new Date(`${now.date}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(d);
}

function bannerHtml(status) {
  const msg = BANNERS[status];
  if (!msg) return '';
  return `<div class="nz-banner${status === 'badkey' || status === 'error' ? ' warn' : ''}">${esc(msg)}</div>`;
}

function keyScreen() {
  return `
    <div class="block"><p>Paste your app key to load your data.</p></div>
      <div class="list list-strong inset"><ul>
        <li class="item-content item-input"><div class="item-inner"><div class="item-input-wrap">
          <input id="keyin" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="App key">
        </div></div></li>
      </ul></div>
      <div class="block"><button class="button button-fill" id="keysave" type="button">Save</button></div>`;
}

function bindKey(el) {
  const input = el.querySelector('#keyin');
  const save = () => setKey(input.value);
  el.querySelector('#keysave').onclick = save;
  input.onkeydown = (e) => { if (e.key === 'Enter') save(); };
}

// Reads the date at render time, never a cached one.
function renderTab(name) {
  const el = document.querySelector(`.page-content[data-tab="${name}"]`);
  if (!el) return; // Framework7 can remove the Settings root page while deeper pages are open
  const now = torontoNow(Number(localStorage.nz2_now) || Date.now());
  const status = syncStatus();
  lastDate = now.date;
  document.querySelectorAll(`[data-for="${name}"]`).forEach((t) => {
    t.textContent = getKey() ? LABELS[name] : 'Never Zero';
  });
  const head = `<div class="nz-dateline">${esc(dateLine(now))}</div>${bannerHtml(status)}`;

  if (status === 'nokey' || status === 'badkey') {
    el.innerHTML = head + keyScreen();
    bindKey(el);
    return;
  }
  const state = getState();
  if (!state) {
    el.innerHTML = `${head}<div class="nz-empty">${status === 'offline' ? 'Waiting for a connection.' : 'Loading.'}</div>`;
    return;
  }
  el.innerHTML = head + tabs[name].render(state, now);
  tabs[name].bind(el);
}

document.querySelectorAll('.tab-link').forEach((a) => {
  a.addEventListener('click', () => {
    tab = a.dataset.nzTab;
    localStorage.setItem(TAB_KEY, tab);
    renderTab(tab);
  });
});

// Reloads once per new version. Skipped while a sheet or a text field is in use,
// checked again after the fetch because the user can act during it.
async function checkForUpdate() {
  const current = document.querySelector('meta[name="version"]').content;
  if (current === '__VERSION__' || isBusy()) return;
  try {
    const res = await fetch(`version.txt?fresh=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const latest = (await res.text()).trim();
    if (latest && latest !== current && sessionStorage.getItem(RELOAD_KEY) !== latest && !isBusy()) {
      sessionStorage.setItem(RELOAD_KEY, latest);
      location.reload();
    }
  } catch { /* offline: check again next time */ }
}

onChange(requestRender);
document.addEventListener('nz-render', () => renderTab(tab));
// On resume the date may have rolled over while hidden, so re-render before any tap.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    requestRender();
    checkForUpdate();
  }
});
// Roll to the new day when left open past midnight.
setInterval(() => {
  if (torontoNow(Number(localStorage.nz2_now) || Date.now()).date !== lastDate) requestRender();
}, 60000);

// The old app's storage held a copy of the key and its Apps Script URL. The app never reads it.
localStorage.removeItem('never-zero-v2');
// Left behind by the redesign preview.
localStorage.removeItem('nz2next-tab');
startSync();
if (tab !== 'today') f7.tab.show(`#view-${tab}`, false);
renderTab(tab);
checkForUpdate();
// Tells the reload guard in index.html that this version started.
window.nzStarted = true;
sessionStorage.removeItem('nzRetry');

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {});
}

// Quietly refresh the push subscription on open once notifications are allowed.
if (getKey() && 'Notification' in window && Notification.permission === 'granted') {
  subscribePush().catch(() => {});
}
