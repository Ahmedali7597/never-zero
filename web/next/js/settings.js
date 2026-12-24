// Settings tab: the root list, and the routed Settings pages in the Settings view (its own Framework7 view).
// Root rows are links to the pages. Sub-pages are built by pageHtml and refreshed from state on every render.
import { getState } from '../../js/api.js';
import { esc, f7, requestRender } from './kit.js';
import { pickColour, readFields } from './fields.js';
import {
  ACTIONS as ACTIVITY_ACTIONS, activityBody, activityName, listBody, live, openDeadlineSheet, removeRow, saveActivity,
} from './settings-activities.js';
import {
  backupBody, deviceBody, freeBody, MORE_ACTIONS, remindersBody, saveSetting, termBody,
} from './settings-more.js';
import { HEALTH_ACTIONS, healthBody, saveHealthRow, saveHealthSetting } from './settings-health.js';

const link = (to, title, after = '') => `<li><a class="item-link item-content" href="${to}"><div class="item-inner"><div class="item-title">${esc(title)}</div>`
  + `${after ? `<div class="item-after">${esc(after)}</div>` : ''}</div></a></li>`;
const group = (rows) => `<div class="list list-strong inset list-dividers"><ul>${rows}</ul></div>`;

// Same groups and labels as renderSettings in web/js/settings.js.
function rootBody(state) {
  const n = (t) => live(state, t).length;
  // Leaves the preview for the live app. "external" makes Framework7 load it as a normal page.
  const liveApp = '<li><a class="item-link item-content external" href="../"><div class="item-inner"><div class="item-title">Back to the current design</div></div></a></li>';
  return group(liveApp) + group(link('/settings/courses/', 'Courses', String(n('course'))) + link('/settings/projects/', 'Projects', String(n('project')))
    + link('/settings/habits/', 'Habits', String(n('habit'))))
    + group(link('/settings/term/', 'Term') + link('/settings/free/', 'Free time'))
    + group(link('/settings/reminders/', 'Reminders') + link('/settings/health/', 'Health plan'))
    + group(link('/settings/backup/', 'Backup') + link('/settings/device/', 'This device'));
}

const subPage = (title, body) => ({ title: () => title, back: 'Settings', body });
const activity = (type, back) => ({
  title: (s, id) => activityName(s, type, id),
  back,
  body: (s, id) => activityBody(s, type, id),
});
const list = (type, title) => ({ title: () => title, back: 'Settings', body: (s) => listBody(s, type) });

// title(state, id) and body(state, id) for each page. back is the label on the back link, when there is one.
const SPEC = {
  root: { title: () => 'Settings', body: rootBody },
  courses: list('course', 'Courses'),
  projects: list('project', 'Projects'),
  habits: list('habit', 'Habits'),
  course: activity('course', 'Courses'),
  project: activity('project', 'Projects'),
  habit: activity('habit', 'Habits'),
  term: subPage('Term', termBody),
  free: subPage('Free time', freeBody),
  reminders: subPage('Reminders', remindersBody),
  health: subPage('Health plan', healthBody),
  backup: subPage('Backup', backupBody),
  device: subPage('This device', deviceBody),
};

// The Settings view's page for one sub. Routes and the page builder both use this.
function pageHtml(sub, id = '') {
  const spec = SPEC[sub];
  const state = getState();
  const back = spec.back ? `<div class="left"><a class="link back"><i class="icon icon-back"></i><span>${esc(spec.back)}</span></a></div>` : '';
  const body = state ? spec.body(state, id) : '<div class="nz-empty">Loading.</div>';
  return `<div class="page" data-name="settings-${sub}"><div class="navbar"><div class="navbar-bg"></div><div class="navbar-inner">${back}`
    + `<div class="title">${esc(spec.title(state, id))}</div></div></div>`
    + `<div class="page-content" data-sub="${sub}" data-id="${esc(id)}">${body}</div></div>`;
}

const ROUTES = [
  ['/settings/', 'root'], ['/settings/courses/', 'courses'], ['/settings/projects/', 'projects'], ['/settings/habits/', 'habits'],
  ['/settings/course/:id/', 'course'], ['/settings/project/:id/', 'project'], ['/settings/habit/:id/', 'habit'],
  ['/settings/term/', 'term'], ['/settings/free/', 'free'], ['/settings/reminders/', 'reminders'],
  ['/settings/health/', 'health'], ['/settings/backup/', 'backup'], ['/settings/device/', 'device'],
].map(([path, sub]) => ({ path, async: ({ to, resolve }) => resolve({ content: pageHtml(sub, to.params.id) }) }));

// Settings sub-pages are not part of app.js's render, so they are rebuilt here, every page in the stack.
function refreshPages() {
  const state = getState();
  if (!state) return;
  document.querySelectorAll('#view-settings .page-content[data-sub]').forEach((el) => {
    const spec = SPEC[el.dataset.sub];
    el.innerHTML = spec.body(state, el.dataset.id);
    const title = el.closest('.page')?.querySelector('.navbar .title');
    if (title) title.textContent = spec.title(state, el.dataset.id);
  });
}

// Every action from the Settings pages, one map. Each gets the element, the state, its page and the add form's values.
const ACTIONS = { ...ACTIVITY_ACTIONS, ...MORE_ACTIONS, ...HEALTH_ACTIONS };

// Autosave for each kind of [data-save] box.
const SAVERS = {
  activity: (box) => saveActivity(box),
  setting: (box, el) => saveSetting(el),
  health: (box, el) => saveHealthSetting(el),
  meal: (box) => saveHealthRow(box),
  shop: (box) => saveHealthRow(box),
  cook: (box) => saveHealthRow(box),
};

f7.views.create('#view-settings', { routes: ROUTES, history: false });
// Going back to the first page makes Framework7 rebuild it empty, so fill it again.
document.querySelector('#view-settings').addEventListener('page:init', (e) => {
  if (e.target.dataset.name === 'settings') requestRender();
});
const root = document.getElementById('view-settings');

function blurFocus() {
  const el = document.activeElement;
  if (el && root.contains(el)) el.blur();
}

// Reads the add form first and colours apply at once: blurring can release a held render that rebuilds them.
function onClick(e) {
  const el = e.target.closest('[data-act],[data-dl],[data-color]');
  if (!el) return;
  if (el.hasAttribute('data-color')) { pickColour(el); return; }
  const pageEl = el.closest('.page');
  const box = pageEl.querySelector('[data-add]');
  const form = box ? readFields(box) : null;
  blurFocus(); // a focused field commits (change) before the page is rebuilt
  if (el.hasAttribute('data-dl')) { openDeadlineSheet(getState(), el.dataset.dl, el.dataset.course); return; }
  ACTIONS[el.dataset.act]?.(el, getState(), pageEl, form);
}

function onChange(e) {
  const box = e.target.closest('[data-save]');
  SAVERS[box?.dataset.save]?.(box, e.target);
}

// Buttons keep focus, so the field's change lands before the click, not in a render between.
function onMouseDown(e) {
  if (e.target.closest('button')) e.preventDefault();
}

function onSwipeDelete(e) {
  const row = e.target.closest('[data-swipe]');
  if (row) removeRow(row.dataset.swipe, row.dataset.id);
}

// One listener per event type on the view: its pages are rebuilt often.
root.addEventListener('click', onClick);
root.addEventListener('change', onChange);
root.addEventListener('mousedown', onMouseDown);
root.addEventListener('swipeout:deleted', onSwipeDelete);
document.addEventListener('nz-render', refreshPages);

// app.js calls render for the Settings tab (the root list). Its links are Framework7 routes, so bind does nothing.
export function render(state) {
  return rootBody(state);
}

export function bind() {}
