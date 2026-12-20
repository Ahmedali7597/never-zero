// Preview entry point: key screen and banners, tab renderers, re-render on change, date roll and resume.
import { getKey, getState, onChange, setKey, startSync, syncStatus } from '../../js/api.js';
import { TZ, torontoNow } from '../../js/rules.js';
import { esc, f7, requestRender } from './kit.js';
import * as today from './today.js';
import * as health from './health.js';

const LABELS = { today: 'Today', health: 'Health', settings: 'Settings' };
const TAB_KEY = 'nz2next-tab';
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

const placeholder = (n) => ({ render: () => `<div class="nz-empty">Coming in Task ${n}</div>`, bind() {} });
registerTab('today', today);
registerTab('health', health);
registerTab('settings', placeholder(4));

let tab = Object.hasOwn(tabs, localStorage.getItem(TAB_KEY)) ? localStorage.getItem(TAB_KEY) : 'today';
let lastDate = null;

// Same wording as the live app's date line, in Toronto time.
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
    <div class="block">
      <p>Paste your app key to load your data.</p>
      <div class="list inset"><ul>
        <li class="item-content item-input"><div class="item-inner"><div class="item-input-wrap">
          <input id="keyin" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="App key">
        </div></div></li>
      </ul></div>
      <p><button class="button button-fill" id="keysave" type="button">Save</button></p>
    </div>`;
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

onChange(requestRender);
document.addEventListener('nz-render', () => renderTab(tab));
// On resume the date may have rolled over while hidden, so re-render before any tap.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') requestRender();
});
// Roll to the new day when left open past midnight.
setInterval(() => {
  if (torontoNow(Number(localStorage.nz2_now) || Date.now()).date !== lastDate) requestRender();
}, 60000);

startSync();
if (tab !== 'today') f7.tab.show(`#view-${tab}`, false);
renderTab(tab);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {});
}
