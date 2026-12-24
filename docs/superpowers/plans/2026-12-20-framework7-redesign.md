# Framework7 Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Never Zero's three tabs on Framework7's iOS theme at a preview address (`/never-zero/next/`), with the same data, sync and behaviour as today, so the app moves and reacts like an iPhone app.

**Architecture:** A new front end in `web/next/` loads one vendored Framework7 bundle (UMD `window.Framework7`) and plain ES modules. It imports the existing data layer and pure modules from `web/js/` (`api.js`, `rules.js`, `ops.js`, and `parseKg` from `health.js`) so there is one source for sync and maths; only screen code is new. Each tab is a Framework7 View with its own page stack; Settings sub-pages are routed pages. The preview has its own service worker and cache, isolated from the live app.

**Tech Stack:** Framework7 9.4.0 (`framework7-bundle.min.js` + `framework7-bundle.min.css`, MIT), HTML/CSS/JS ES modules, no build, GitHub Pages, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-20-framework7-redesign-design.md` (read it first). The original app spec `docs/superpowers/specs/2026-12-19-never-zero-design.md` still defines what each screen shows and does.

## Global Constraints

- No build step, no bundler, nothing loaded from another website at run time. Framework7 files live in `web/next/vendor/framework7/` (`framework7-bundle.min.js`, `framework7-bundle.min.css`, `LICENSE`), version 9.4.0, copied from the npm package (`npm pack framework7@9.4.0`).
- Framework7 iOS theme (`theme: 'ios'`), dark mode follows the system (`darkMode: 'auto'`), kit default colours and list styles. The app's own pieces (course rings, 7-day dots, prayer row, summary card) use Framework7 CSS variables (`--f7-theme-color`, `--f7-list-bg-color`, text colours) so they match light and dark.
- Times on screen are 12-hour via `clock12` from `web/js/rules.js`. Never show `HH:MM` 24-hour text.
- Time zone `America/Toronto`; week Monday–Sunday; weekday 1 = Mon … 7 = Sun.
- Same behaviour as the live app (`web/js/*.js`): same ops sent through `queue()`, same validation (`validateOp` in `web/js/ops.js`, the same field limits and error messages as `web/js/settings.js` / `web/js/forms.js`), same undo toasts, same reads of the date at action time (`torontoNow(Date.now())`, never a date cached at render).
- Don't change `web/js/api.js`, `web/js/rules.js`, `web/js/ops.js` or the Worker. If a task needs a change there, stop and report.
- `prefers-reduced-motion: reduce` turns page/sheet transitions into fades or instant changes and turns off count-up numbers and ring/dot fill animation.
- Text inputs, selects and textareas use 16 px text (iOS zooms below that). Touch targets at least 44 px.
- Escape every user string put into HTML (`esc` from `web/js/ui.js` or an equivalent in `web/next/js/`).
- Code style: small files (aim under 250 lines), one job each, plain names, comments only where the why isn't obvious, `// ponytail:` on deliberate shortcuts. No attribution lines in commits.
- Private data never enters the repo (no key, no health values, nothing from `seed/`).

## Review Focus

1. **Two service workers wiping each other's caches.** The live `web/sw.js` deletes every cache that isn't its own on activate, and a naive preview `sw.js` would do the same. Expected: the preview SW (scope `/never-zero/next/`) only touches caches whose names start with `nz2-next-`; the live SW skips caches starting with `nz2-next-`. Pinned in Task 1 (test on both files).
2. **Same storage, two apps.** Preview and live app share localStorage (`nz2`, the outbox, `nz2-tab`). Expected: the preview reads the same key and outbox, never clears or rewrites them in a new format, and uses its own keys for its own UI state (e.g. `nz2next-tab`). Pinned in Task 1.
3. **Midnight and resume.** A page left open past midnight or resumed from the background must tick/log on the new date. Expected: every tap reads `torontoNow(Date.now())` at tap time, and the view re-renders on `visibilitychange`. Pinned in Tasks 2 and 3.
4. **Offline.** Expected: after one online visit the preview opens offline (vendor files, CSS, every module in `web/next/js/` and the shared `web/js/` modules it imports are precached) and shows "Offline…" instead of a blank screen. Pinned in Task 1 (shell-list test) and Task 6 (offline reload check).
5. **Re-render while the user is mid-gesture or typing.** A sync landing while a sheet, a swipeout or a text field is open must not reset it. Expected: re-renders are held while a sheet/popup is open, a swipeout is open, or an input has focus, and run when it closes. Pinned in Tasks 2 and 4.

---

### Task 1: Preview shell

**Files:**
- Create: `web/next/index.html`, `web/next/app.css`, `web/next/js/app.js`, `web/next/js/kit.js`, `web/next/sw.js`, `web/next/manifest.webmanifest`, `web/next/vendor/framework7/{framework7-bundle.min.js,framework7-bundle.min.css,LICENSE}`, `test/next-sw.test.js`
- Modify: `web/sw.js` (cache cleanup skips `nz2-next-*`), `.github/workflows/deploy.yml` (stamp `__VERSION__` in `web/next/index.html` too), `test/sw.test.js` (live SW skips `nz2-next-` caches)

**Interfaces:**
- Consumes: `getKey, setKey, getState, onChange, startSync, syncStatus` from `web/js/api.js`; `torontoNow` from `web/js/rules.js`.
- Produces:
  - `web/next/js/kit.js`: `export const f7` (the Framework7 app instance), `export function esc(s)`, `export function toast(msg, undoFn?)` (Framework7 toast with an Undo button when `undoFn` is given; 4 s), `export function isBusy()` (true while a sheet/popup/swipeout is open or an input/textarea/select has focus), `export function requestRender()` (re-render now, or once `isBusy()` turns false).
  - `web/next/js/app.js`: registers tab renderers via `export function registerTab(name, { render(state, now) -> html, bind(el) })`; tabs `today`, `health`, `settings`.
  - Page ids `#view-today`, `#view-health`, `#view-settings` (Framework7 Views, `main` on Today).

- [ ] **Step 1:** `npm pack framework7@9.4.0`, copy the three vendor files into `web/next/vendor/framework7/`.
- [ ] **Step 2: Write the failing tests.** `test/next-sw.test.js`: reads `web/next/sw.js`; asserts its cache name starts with `nz2-next-`, its activate cleanup only deletes names starting with `nz2-next-`, and its precache list contains every file in `web/next/js/`, both vendor files, `index.html`, `app.css`, and each `../js/*.js` module that `web/next/js/` imports (parse the import lines). Extend `test/sw.test.js`: the live `web/sw.js` activate cleanup keeps names starting with `nz2-next-`. Run `npm test`: fails.
- [ ] **Step 3: Implement.**
  - `index.html`: Framework7 app root with a tabbar (Today, Health, Settings, same SVG icons as `web/index.html`) and three tab Views; links the vendor CSS then `app.css`; loads the vendor JS with a plain `<script>` then `js/app.js` as a module; same meta tags as `web/index.html` (viewport-fit=cover, apple-mobile-web-app tags, `<meta name="version" content="__VERSION__">`, `noindex`).
  - `app.js`: create the Framework7 app (`theme: 'ios'`, `darkMode: 'auto'`, iOS swipe-back on), show the same key screen and banners as `web/js/app.js` when there's no key/bad key/offline/error, render each tab's page content from its registered renderer, re-render on `onChange`, on date roll (60 s interval like the live app) and on `visibilitychange`, remember the tab in `localStorage['nz2next-tab']`, register `sw.js` with scope `./`.
  - Placeholder renderers for the three tabs (a large title and "Coming in Task N") so the shell is testable.
  - `sw.js`: cache `nz2-next-v1`, `skipWaiting`/`clients.claim`, precache list, network-first with the same 3 s fallback as `web/sw.js`, activate deletes only other `nz2-next-*` caches.
  - `web/sw.js`: activate cleanup skips names starting with `nz2-next-`.
  - `deploy.yml`: the stamp step also runs the `__VERSION__` sed on `web/next/index.html`.
- [ ] **Step 4: Verify.** `npm test` passes; `node --check` on every new .js; serve `web/` on 8080 with the local Worker on 8787 (controller sets `localStorage.nz2_api` and the test key) and open `http://localhost:8080/next/` at 375×812: tabbar with three tabs, tab switch animates, placeholders show, no console errors.
- [ ] **Step 5: Commit** `next: Framework7 preview shell with its own service worker`.

### Task 2: Today tab and the log sheet

**Files:**
- Create: `web/next/js/today.js`, `web/next/js/logsheet.js`, `web/next/js/rings.js`
- Modify: `web/next/js/app.js` (register Today), `web/next/app.css`, `web/next/sw.js` (precache new files)

**Interfaces:**
- Consumes: `kit.js` (Task 1); `getState, queue` (api.js); `COURSE_MIN, dayTotals, freeBalance, inTerm, last7, timerMinutes, weekCount, torontoNow, clock12` (rules.js); `newId` (ops.js).
- Produces: `registerTab('today', …)`; `openLogSheet(activityId)` and `startTimer(id)` / `stopTimer()` in `web/next/js/logsheet.js` (same ops and settings keys as `web/js/logsheet.js`); `ring(pct, color) -> svg html` in `rings.js`.

- [ ] **Step 1:** Port every section of `web/js/today.js` (summary card, prayer row with next prayer highlighted and tap-to-tick, courses with rings and "Next:" deadline, class rows with Skipped toggle, projects, habits with 7-day dots and "N of M this week", timer banner, deadlines strip with "Overdue") to Framework7 markup: inset lists / cards, `list-button`/`item-link` rows with the iOS active state, Framework7 toggle for Skipped.
- [ ] **Step 2:** Port `web/js/logsheet.js` to a Framework7 sheet modal (swipe-to-close, backdrop): quick-minute buttons, custom minutes (clamped 1..720), note, today's entries with swipeout delete + undo toast, timer start/stop. Date read at action time.
- [ ] **Step 3: Motion.** Rings animate `stroke-dashoffset` and dots fade/scale in when their value changes between renders (CSS transitions on persisted elements, or animate from the previous value kept in a module map keyed by activity id); the summary number counts up over ~400 ms. All off under reduced motion.
- [ ] **Step 4: Verify.** `npm test`, `node --check`; controller check at 375×812 against the local Worker: tick a prayer, log 10 min on a course (ring fills), delete it with undo, start and stop a timer; a sync while the sheet is open doesn't close it.
- [ ] **Step 5: Commit** `next: Today tab and log sheet on Framework7`.

### Task 3: Health tab

**Files:**
- Create: `web/next/js/health.js`
- Modify: `web/next/js/app.js`, `web/next/app.css`, `web/next/sw.js`

**Interfaces:**
- Consumes: `kit.js`; `getState, queue`; `torontoNow, clock12` and the health helpers in rules.js; `parseKg` from `web/js/health.js`.
- Produces: `registerTab('health', …)`.

- [ ] **Step 1:** Port every section of `web/js/health.js`: meals with "N of M" and tap-to-tick, meal dots, workout "N of 3" (Monday → today), weight entry (Framework7 list input, `parseKg` rules: comma decimal, 30..200, strict; same error text), groceries grouped by store with tick rows (`buy:<id>` on the shop week) and the "clears itself every <day>" footer, cook sections as Framework7 accordions. Taps read the date at tap time.
- [ ] **Step 2: Verify.** `npm test`, `node --check`; controller check at 375×812: tick a meal, a grocery item, add a weight of "70,4", open a cook section.
- [ ] **Step 3: Commit** `next: Health tab on Framework7`.

### Task 4: Settings, part 1 — navigation, courses, projects, habits

**Files:**
- Create: `web/next/js/settings.js` (root page + router glue), `web/next/js/settings-activities.js`, `web/next/js/fields.js`
- Modify: `web/next/js/app.js`, `web/next/app.css`, `web/next/sw.js`

**Interfaces:**
- Consumes: `kit.js`; `getState, queue`; `newId, validateOp` (ops.js); `PALETTE, WEEKDAYS` (web/js/forms.js); `clock12, torontoNow`.
- Produces: `registerTab('settings', …)`; routes `/settings/`, `/settings/courses/`, `/settings/course/:id/`, `/settings/projects/`, `/settings/habits/`, and placeholders for the Task 5 routes; `fields.js` exports Framework7 list-input helpers with the same signatures as `web/js/forms.js` (`textField, numberField, timeField, dateField, selectField, weekdayField, colourField, readFields, setError`).

- [ ] **Step 1:** Settings root as an inset list of `item-link` rows to each page (same groups and labels as `renderSettings` in `web/js/settings.js`). Sub-pages are Framework7 routed pages in the Settings View: slide in, back button with the previous page's title, swipe-back from the left edge.
- [ ] **Step 2:** Port courses (list, add, rename, colour, archive), course detail (class times with weekday + 12-hour display, deadlines with kind/date/time/done, swipeout delete + undo), projects and habits (tick-only vs timed minutes, per_week daily-or-N). Add/edit forms open in Framework7 sheets or popups with the same validation messages; deletes use swipeout + undo toast; same ops as `web/js/settings.js`.
- [ ] **Step 3: Verify.** `npm test`, `node --check`; controller check at 375×812: open Courses, swipe back, add a course and a class time (shows 12-hour), add and delete a deadline with undo, change a habit to 3 times a week.
- [ ] **Step 4: Commit** `next: Settings navigation, courses, projects and habits`.

### Task 5: Settings, part 2 — term, free time, reminders, health plan, backup, device

**Files:**
- Create: `web/next/js/settings-more.js`, `web/next/js/settings-health.js`
- Modify: `web/next/js/settings.js` (wire routes), `web/next/sw.js`

**Interfaces:**
- Consumes: Task 4's `fields.js` and route glue; `subscribePush, setKey, getKey, API_URL, syncStatus` (api.js).
- Produces: routes `/settings/term/`, `/settings/free/`, `/settings/reminders/`, `/settings/health/`, `/settings/backup/`, `/settings/device/`.

- [ ] **Step 1:** Port term (dates, breaks with swipeout, `term_end < term_start` refused), free time (base and workout minutes, clamps), reminders (nudge and deadline alert times, Turn on notifications), health plan editor (meals, shop items by store, cook sections, start/goal kg, shop day, health start date; add, edit, swipe-delete + undo; same limits: kcal 0..3000, What ≤ 200), backup (Download backup, last-backup and overdue lines), this device (sync status, Change key with confirm).
- [ ] **Step 2: Verify.** `npm test`, `node --check`; controller check at 375×812: each page opens and saves one value; Download backup produces a file; Change key asks first.
- [ ] **Step 3: Commit** `next: remaining Settings pages`.

### Task 6: Motion polish, offline check and preview deploy

**Files:**
- Modify: `web/next/app.css`, `web/next/js/*.js` as needed

- [ ] **Step 1:** Pass over every screen for iOS feel: active (pressed) states on every tappable row and button, Framework7 page/tab/sheet transitions on, large titles collapse on scroll where Framework7 supports it, reduced-motion respected, 16 px inputs, 44 px targets, safe areas on the tabbar and sheets.
- [ ] **Step 2: Verify offline.** Controller check: load `/next/` online once, then reload with the network off (browser offline mode): the app shows with the Offline banner and logging queues an entry; back online, it syncs.
- [ ] **Step 3: Commit and push** `next: motion polish`; CI green; `https://ahmedali7597.github.io/never-zero/next/` loads on the iPhone with the existing key.

### Task 7 (after Ahmed approves the preview): Switch-over

Done 2026-12-24 (step 1 in a72de50, steps 2 to 6 in 5c7417d; the iPhone checks in step 6 are Ahmed's). The order used (from the final whole-branch review):

1. Cut the preview's ties to old screen files first: move `PALETTE` and `WEEKDAYS` (now from `web/js/forms.js`) and `parseKg` (now from `web/js/health.js`) into preview-owned modules, so nothing in `web/next/js/` imports `forms.js`, `health.js`, `logsheet.js` or `ui.js` from `web/js/`.
2. Move `web/next/*` into `web/`, fixing every `../../js/`, `../js/` and `../icon` path; resolve the name clashes (health, logsheet, today, settings, app) by replacing the old files, not importing from them.
3. The new `web/sw.js` keeps the push and notificationclick handlers, keeps skipping requests under `next/` (so the redirect stub there is reached), uses cache `nz2-v3`, and on activate also deletes `nz2-next-*` caches.
4. Leave a tiny `web/next/sw.js` that calls `self.registration.unregister()` (and a `web/next/index.html` that redirects to `../`), so the preview worker stops serving its old copy.
5. Remove the "Try the new design" and "Back to the current design" rows. Delete the old screen files and old CSS (decide the spec's open CSS question first). Port the import-walk check from `test/next-sw.test.js` into `test/sw.test.js`.
6. Push, then check on the iPhone that the app picks up the new version on next open, reminders still arrive, and the old preview link redirects.
