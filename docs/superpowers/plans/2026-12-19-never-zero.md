# Never Zero 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A home-screen web app that tracks study, class time, habits, projects, prayer, free time and health, synced across devices, with phone reminders and Google Calendar sync, running free on GitHub Pages and Cloudflare.

**Architecture:** Static front end (plain ES modules, no build) on GitHub Pages talks to one Cloudflare Worker with a D1 database. The Worker also runs a once-a-minute cron for reminders, calendar retries and the weekly backup. Pure maths (`rules.js`) and op validation (`ops.js`) live in `web/js/` and are imported by both sides.

**Tech Stack:** HTML/CSS/JS (ES2022 modules), Cloudflare Workers + D1 + Cron Triggers, wrangler, `adhan` (prayer times), a Workers-compatible web push library or hand-written Web Crypto push, Google Calendar REST API with a service account, GitHub Actions, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-19-never-zero-design.md` (read it before any task).

## Global Constraints

- Time zone `America/Toronto` everywhere. Dates are `YYYY-MM-DD` local strings, times `HH:MM` 24-hour. The week starts Monday (weekday 1 = Mon ... 7 = Sun).
- Front end: no build step, no npm packages, no frameworks, no web fonts. System font stack only.
- No private data in the repo: health plan, weigh-ins, keys and seed SQL live in `seed/` (gitignored) or in Worker secrets.
- App address `https://ahmedali7597.github.io/never-zero/`. The Worker accepts only that origin (plus `http://localhost:8080` for local dev).
- Auth header `Authorization: Bearer <APP_KEY>`. A wrong key gets HTTP 401 `{"error":"bad_key"}`.
- Course minimum: 10 min a day. Free time: base 120 min/day (setting `base_min`), course study and projects earn ×1, class ×0.5, workout tick earns `workout_min` (default 45), habits earn 0. The balance runs Monday to today with carry and overage.
- Reminders: `nudge_time` default `20:00`, `due_alert_time` default `19:00`, all five prayers, free-time-over-budget once a day.
- Prayer location: Hamilton, ON (43.2557, -79.8711), Hanafi Asr.
- VAPID subject is the app URL (`https://ahmedali7597.github.io/never-zero/`), never an email address.
- Code style: small files, one job each, plain names, a comment only where the why isn't obvious. Mark deliberate shortcuts with `// ponytail:` naming the limit.
- Apple HIG: bottom tab bar (Today · Health · Settings), large titles, inset grouped lists, bottom sheets with grabber, swipe to delete, 44 px touch targets, safe areas, light/dark from the system, `prefers-reduced-motion` honoured.
- Commits: no attribution lines.

## Review Focus

1. **Old service worker on the phone.** The old app's `sw.js` stays registered at `/never-zero/`. The new `sw.js` must have a new cache name, call `skipWaiting()` and `clients.claim()`, and delete old caches, so the first open after switch-over shows the new app. Pinned in Task 5, step 4.
2. **Retries and repeats.** A flaky connection re-sends the same outbox batch. Repeating a put must not create a second entry, and a repeated tick-on must not toggle it off. Pinned in Task 2 (`applyOp` idempotence tests) and Task 3 (server test).
3. **Midnight, DST and a missed cron minute.** The app left open past midnight must roll to the new day. DST days must not shift class or prayer times. A cron run that fires late must still send a due reminder, but only once. Pinned in Task 1 (`torontoNow` DST test, `withinWindow`) and Task 6 (date roll).
4. **Deleting things with history.** Deleting a course must archive it, not orphan its entries. Deleting a deadline must also remove its calendar event, even if the calendar call fails the first time. Pinned in Task 2 (del on activities → archived) and Task 10 (soft delete + retry).
5. **Bad input.** Pasted keys with spaces, minutes typed as 0 or 9999, a weight of "70,4", an empty course name. Trim keys. Clamp minutes to 1..720. Accept a comma decimal for weight and reject outside 30..200 kg. Reject empty names. Pinned in Task 2 (`validateOp` tests) and Task 8 (weight input).

---

### Task 1: Repo skeleton and `rules.js`

**Files:**
- Create: `package.json`, `.gitignore`, `web/js/rules.js`, `test/rules.test.js`

**Interfaces:**
- Produces (all exported from `web/js/rules.js`):
  - `TZ = 'America/Toronto'`, `COURSE_MIN = 10`, `RATES = { course: 1, project: 1, cls: 0.5 }`
  - `torontoNow(ms: number) -> { date: string, time: string, weekday: number }`, weekday 1=Mon..7=Sun, via `Intl.DateTimeFormat` with `timeZone: TZ`
  - `addDays(date: string, n: number) -> string`
  - `weekStart(date: string) -> string`, the Monday on or before `date`
  - `minutesOf(time: string) -> number`, `'20:30'` gives 1230
  - `withinWindow(nowTime: string, target: string, span = 5) -> boolean`, true when `0 <= minutesOf(nowTime) - minutesOf(target) < span`
  - `inTerm(state, date) -> boolean`, false if `term_start` or `term_end` is unset, if `date` is outside them, or if it falls inside any `state.breaks` range (inclusive)
  - `classMinutes(state, date, now) -> { [activityId]: number }`. Counts `class_times` whose weekday matches `date`, for non-archived courses, when `inTerm`, not in `class_skips` for that date, and (when `date === now.date`) only if `end <= now.time`. Future dates give `{}`.
  - `dayTotals(state, date, now) -> { [activityId | 'free']: { logged, cls, total } }`
  - `earned(state, date, now) -> number`. Courses: `logged*1 + cls*0.5`. Projects: `logged*1`. Plus `settings.workout_min` if tick `workout` exists on `date`.
  - `freeBalance(state, now) -> { balance, todayEarned, todayUsed }`, the sum from `weekStart(now.date)` to `now.date` of `settings.base_min + earned - freeUsed`
  - `atZero(state, now) -> Array<{ id, name, type }>`. Courses active and `inTerm` with `total === 0`. Non-archived habits: tick habits without tick `habit:<id>` today, timed habits with 0 logged today.
  - `shopWeek(date: string, shopDay: number) -> string`, the most recent `shopDay` (0=Sun..6=Sat) on or before `date`
- State shape used by every task (also the `GET /state` response):

```js
{ settings: { base_min, workout_min, nudge_time, due_alert_time, term_start, term_end, start_kg, goal_kg, shop_day, health_from },
  activities: [{ id, type: 'course'|'project'|'habit', name, code, color, tick_only: 0|1, min_minutes, sort, archived: 0|1 }],
  class_times: [{ id, activity_id, weekday, start, end }], class_skips: [{ class_time_id, date }],
  deadlines: [{ id, activity_id, title, due_at: 'YYYY-MM-DDTHH:MM', kind: 'due'|'exam', note, done: 0|1 }],
  breaks: [{ id, start_date, end_date, label }],
  entries: [{ id, date, activity_id /* or 'free' */, minutes, note, at_ms }],
  ticks: [{ key, date }], weighins: [{ date, kg }],
  meals: [{ id, title, what, kcal, sort }], shop_items: [{ id, store, title, qty, sort }], cook_sections: [{ id, title, steps /* newline-separated */, sort }],
  prayer: { [date]: { fajr, dhuhr, asr, maghrib, isha } },  // today and tomorrow
  backup: { last_ok, last_error } }
```

- [ ] **Step 1: Init.** `git init` in `School\NeverZero`. Add `package.json` (`"type": "module"`, `"scripts": { "test": "node --test \"test/*.test.js\"" }`) and `.gitignore` (`node_modules/`, `.wrangler/`, `seed/`, `.dev.vars`).
- [ ] **Step 2: Write failing tests** in `test/rules.test.js` with a fixture: term 2027-01-05..2027-04-23, break 2027-02-15..2027-02-19, course `c1` with class Mon 09:00–11:00 (120 min), project `p1`, tick habit `h1`, timed habit `h2`, base 120, workout 45. Tests:
  - `torontoNow(Date.UTC(2027,2,14,7,30))` gives `{date:'2027-03-14', time:'03:30', weekday:7}` (DST starts that day: 07:30 UTC = 03:30 EDT)
  - `weekStart('2027-01-10') === '2027-01-04'`, `weekStart('2027-01-04') === '2027-01-04'`
  - `withinWindow('20:03','20:00') === true`, `withinWindow('20:05','20:00') === false`, `withinWindow('19:59','20:00') === false`
  - `inTerm` false on 2027-01-04, true on 2027-01-05, false on 2027-02-16, false on 2027-04-24
  - `classMinutes(s,'2027-01-11',{date:'2027-01-11',time:'10:59'}).c1 === undefined`, and at `'11:00'` it is `120`. With a skip for that date it is `undefined`. On 2027-02-15 (break) it is `undefined`.
  - `earned`: 30 min logged on c1 + Monday class + 60 min on p1 + workout tick gives `30 + 60 + 60 + 45 = 195`
  - `freeBalance` on Wed 2027-01-13 with no earning and 300 min free logged on Monday gives `balance === 120*3 - 300 === 60`. With 500 free logged on Monday it is `-140` (overage carries).
  - `freeBalance` on Mon 2027-01-18 ignores the previous week's entries
  - `atZero` on 2027-01-11 at 20:00 with nothing logged lists c1, h1, h2 but not p1. On 2027-01-04 (before term) it lists h1, h2 only.
  - `shopWeek('2027-01-13', 6) === '2027-01-09'`
- [ ] **Step 3:** Run `npm test`. Expected: FAIL (module not found).
- [ ] **Step 4:** Implement `web/js/rules.js` to the interfaces above. Date maths on `YYYY-MM-DD` uses `Date.UTC` arithmetic only, never local `Date` parsing.
- [ ] **Step 5:** Run `npm test`. Expected: all pass.
- [ ] **Step 6:** Commit `rules: shared maths for class time, free time and reminders`.

### Task 2: `ops.js`, shared op validation and local apply

**Files:**
- Create: `web/js/ops.js`, `test/ops.test.js`

**Interfaces:**
- Consumes: state shape (Task 1).
- Produces:
  - `TABLES`: per table, its primary key and a column → type map (`'text'|'int'|'real'|'date'|'time'|'datetime'`), with max text length 200 (`note` 140, `steps` 4000). Tables: `activities, class_times, deadlines, breaks, entries, weighins (pk date), meals, shop_items, cook_sections`.
  - Op types:
    - `{op:'put', table, row}`: upsert by pk
    - `{op:'del', table, id}`: on `activities` it means set `archived=1`, on everything else remove
    - `{op:'tick', key, date, on: boolean}`: set or clear, never toggle
    - `{op:'skip', class_time_id, date, on: boolean}`
    - `{op:'setting', key, value}`: key must be one of the `settings` keys in Task 1
  - `validateOp(op) -> op | null`: drops unknown tables, unknown columns and unknown settings. Coerces types, trims text, clamps `entries.minutes` to 1..720 and `weighins.kg` to 30..200 (outside gives null). Rejects an empty `activities.name`, `meals.title` or `shop_items.title`. Checks `date`/`time` format by regex.
  - `applyOp(state, op) -> void`: mutates the JSON state the same way the server will
  - `newId() -> string`: `Date.now().toString(36) + 4 random base36 chars`

- [ ] **Step 1: Write failing tests:**
  - `validateOp({op:'put',table:'entries',row:{id:'a',date:'2027-01-11',activity_id:'c1',minutes:9999}}).row.minutes === 720`
  - minutes `0` gives `1`. Table `'users'` gives `null`. A put on activities with `name:'  '` gives `null`.
  - `validateOp({op:'setting',key:'base_min',value:'90'}).value === 90`, unknown key gives `null`
  - `applyOp` put of the same entry twice leaves one entry. A tick `on:true` twice leaves one tick. Tick `on:false` removes it.
  - `applyOp` del on activities sets `archived` to 1 and keeps its entries
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `web/js/ops.js`.
- [ ] **Step 4:** `npm test`. Expected: pass.
- [ ] **Step 5:** Commit `ops: shared validation and local apply`.

### Task 3: Worker, D1 schema, `/state` and `/ops`, prayer times

**Files:**
- Create: `worker/wrangler.toml`, `worker/migrations/0001_init.sql`, `worker/src/index.js` (router, auth, CORS), `worker/src/db.js` (load state, apply ops in SQL), `worker/src/prayer.js`, `test/prayer.test.js`, `test/smoke.mjs`
- Modify: `package.json` (deps `adhan`. devDeps `wrangler`)

**Interfaces:**
- Consumes: `validateOp`, `TABLES` (Task 2), `torontoNow`, `addDays` (Task 1).
- Produces:
  - `GET /state` gives state JSON (Task 1 shape). `entries` and `ticks` are limited to `date >= addDays(today, -90)` (`// ponytail:` 90-day window keeps D1 reads low, backup has everything). Rows with `deadlines.deleted = 1` are left out.
  - `POST /ops` with body `{ ops: [...] }` runs `validateOp` on each (invalid ones are skipped), applies them in one D1 batch, and returns the new state. A put on `entries` with an existing id is ignored (`INSERT ... ON CONFLICT(id) DO NOTHING`). A del on deadlines sets `deleted=1, cal_dirty=1`. A put on deadlines sets `cal_dirty=1`.
  - `GET /backup` returns every row of every table as JSON with `Content-Disposition: attachment; filename="never-zero-YYYY-MM-DD.json"`
  - `prayerTimes(date: string) -> { fajr, dhuhr, asr, maghrib, isha }` in `worker/src/prayer.js`, using `adhan` with Hamilton coordinates, `Madhab.Hanafi` and constant `METHOD` (decided in step 2)
  - Schema: the spec's starting schema plus `deadlines.deleted INTEGER DEFAULT 0`, `ticks PRIMARY KEY (key, date)`, `class_skips PRIMARY KEY (class_time_id, date)`, `sent(key PRIMARY KEY, at_ms)`, `push_subs(endpoint PRIMARY KEY, p256dh, auth)`. Default settings are inserted by the migration: `base_min 120, workout_min 45, nudge_time '20:00', due_alert_time '19:00', shop_day 6, start_kg 60, goal_kg 70, health_from '2026-12-19'`.
  - `wrangler.toml`: `name = "never-zero"`, `main = "src/index.js"`, `compatibility_date` = today, D1 binding `DB`, `[triggers] crons = ["* * * * *"]`

- [ ] **Step 1: Read PrayerCal.** Use Claude in Chrome on Google Calendar `/u/2` to read the PrayerCal event times for 2026-12-20 and 2027-01-15. Write them into `test/prayer.test.js` as expected values.
- [ ] **Step 2: Write the failing test** `prayerTimes('2026-12-20')` matches each PrayerCal time within 1 minute (same for 2027-01-15). Try `CalculationMethod.NorthAmerica()` first, then `MuslimWorldLeague()`. If neither matches, set custom `fajrAngle`/`ishaAngle` until it does. Record the result in `docs/decisions.md`.
- [ ] **Step 3:** `npm test`. Expected: FAIL. Implement `prayer.js`. Expected: pass.
- [ ] **Step 4: Write `test/smoke.mjs`.** Against `BASE` (env, default `http://127.0.0.1:8787`) with key `KEY` (env, default `dev-key`), check:
  - `/state` without a key gives 401
  - with the key gives 200 and `settings.base_min === 120`
  - posting the same entry put twice gives one entry
  - a del on a deadline makes it disappear from state
  - a request with `Origin: https://evil.example` gets no `Access-Control-Allow-Origin`
- [ ] **Step 5:** Implement `index.js` and `db.js`. Local run: `.dev.vars` with `APP_KEY=dev-key`, then `npx wrangler d1 migrations apply DB --local` and `npx wrangler dev`. Key comparison is constant-time on equal-length strings.
- [ ] **Step 6:** Run `node test/smoke.mjs` against `wrangler dev`. Expected: `smoke ok`.
- [ ] **Step 7:** Commit `worker: D1 schema, state and ops API, prayer times`.

### Task 4: Accounts, repos and automatic deploy (needs Ahmed)

**Files:**
- Create: `.github/workflows/deploy.yml`, `README.md` (what it is, how to run locally, where secrets live)

**Interfaces:**
- Produces: the live Worker URL `https://never-zero.<subdomain>.workers.dev` and the live Pages site. Every push to `main` tests, then deploys both.

- [ ] **Step 1 (Ahmed):** Create a free Cloudflare account. Run `npx wrangler login` in a terminal and approve in the browser. Claude gives the exact commands in a code block.
- [ ] **Step 2:** Create the database with `npx wrangler d1 create never-zero` and put the id in `wrangler.toml`. Generate `APP_KEY` (32 random bytes, base64url) with `node -e`, write it only to `seed/app-key.txt`, and set it with `npx wrangler secret put APP_KEY < seed/app-key.txt`. Never print it in chat.
- [ ] **Step 3 (Ahmed):** Create a Cloudflare API token (template "Edit Cloudflare Workers", plus D1 Edit). Then run `gh secret set CLOUDFLARE_API_TOKEN -R Ahmedali7597/never-zero` and `gh secret set CLOUDFLARE_ACCOUNT_ID ...` himself. Claude gives the exact text.
- [ ] **Step 4:** Rename the old repo: `gh repo rename never-zero-old -R Ahmedali7597/never-zero --yes`. Create the public `Ahmedali7597/never-zero` and the private `Ahmedali7597/never-zero-backup`. Push. Set Pages to build from GitHub Actions: `gh api -X POST repos/Ahmedali7597/never-zero/pages -f build_type=workflow`.
- [ ] **Step 5:** Write `deploy.yml`. Three jobs:
  - `test`: `npm ci && npm test`
  - `pages` (needs test): replace `__VERSION__` in `web/index.html` with `${{ github.sha }}`, write `web/version.txt` with the SHA, then `actions/upload-pages-artifact` with path `web` and `actions/deploy-pages`
  - `worker` (needs test): `cloudflare/wrangler-action@v3` with `workingDirectory: worker`, commands `d1 migrations apply DB --remote` then `deploy`
- [ ] **Step 6:** Push. Expected: all three jobs green. Then `curl -s -o /dev/null -w "%{http_code}" <worker>/state` gives `401`, and `BASE=<worker> KEY=$(cat seed/app-key.txt) node test/smoke.mjs` gives `smoke ok` (smoke reads `KEY` from env).
- [ ] **Step 7:** Commit `deploy: GitHub Actions for Pages and Worker`.

### Task 5: Front-end shell

**Files:**
- Create: `web/index.html`, `web/app.css`, `web/manifest.webmanifest`, `web/sw.js`, `web/icon-180.png`, `web/icon-512.png` (copied from the old repo), `web/js/api.js`, `web/js/ui.js`, `web/js/app.js`

**Interfaces:**
- Consumes: `applyOp`, `validateOp`, `newId` (Task 2), `torontoNow` (Task 1), the Worker API (Task 3).
- Produces:
  - `api.js`: `API_URL` (the Worker URL), `getState() -> state` (cached server state with the outbox replayed through `applyOp`), `queue(op)` (validate, add to outbox, persist, notify, sync), `sync() -> Promise`, `onChange(fn)`, `getKey()`, `setKey(key)` (trimmed, also strips a pasted `#k=` prefix), `syncStatus() -> 'ok'|'saving'|'offline'|'badkey'|'nokey'`. localStorage key `nz2`. Sync runs on load, on `online`, on `visibilitychange` to visible, and every 20 s while offline.
  - `ui.js`: `esc(s)`, `fmt(min)` (`'1h 5m'`, `'45m'`, `'0m'`), `toast(msg, undoFn?)`, `openSheet({ title, sub, color, html, bind })`, `closeSheet()`, `swipeToDelete(rowEl, onDelete)`, `largeTitle(scrollEl, titleEl)`
  - `app.js`: tab routing (`today|health|settings`, remembered in `nz2-tab`), `render()` calling `renderToday/renderHealth/renderSettings(state, now)` from Tasks 6 to 8 (stub them in this task), a key setup screen when there is no key, a re-render when `torontoNow().date` changes (checked every 60 s), and an update check on load and when brought back: fetch `version.txt?fresh=<ms>` with `cache:'no-store'`, and if it differs from `<meta name="version">` and no sheet or input is focused, reload once per version (`sessionStorage`)

- [ ] **Step 1:** Write `index.html`:
  - viewport `viewport-fit=cover`, `apple-mobile-web-app-capable`, `<meta name="version" content="__VERSION__">`, theme colours for light and dark
  - a main scroll area with a large title
  - a bottom tab bar of three buttons with inline SVG icons and `role="tablist"`
  - a sheet container, a toast and the manifest link
- [ ] **Step 2:** Write `app.css` with iOS system colours as CSS variables (light, plus dark under `prefers-color-scheme`), the tab bar blur (`backdrop-filter`), inset grouped list, sheet, toast and reduced motion. The old app's CSS (`School\College\never-zero\index.html` lines 18–224) shows working values to borrow.
- [ ] **Step 3:** Write `api.js`, `ui.js` and `app.js`.
- [ ] **Step 4:** Write `sw.js`:
  - cache `nz2-v1`
  - network-first for same-origin GETs, with the cache as offline fallback
  - `skipWaiting()` on install, delete other caches and `clients.claim()` on activate
  - `push` and `notificationclick` handlers (body from payload `{title, body, url}`, click focuses or opens `url`)

  Register with `{ updateViaCache: 'none' }`.
- [ ] **Step 5: Check in the browser.** Serve `web/` with `npx serve web -l 8080` and use the built-in browser pane:
  - the key screen shows
  - pasting `dev-key` (against `wrangler dev`, with `API_URL` overridable by `localStorage.nz2_api` for dev) shows three tabs
  - offline mode (DevTools) keeps the app usable
  - a second tab sees changes after sync
  - mobile viewport 375×812, light and dark
- [ ] **Step 6:** Commit `web: app shell, sync, offline, updates`.

### Task 5b: Dots, weekly habits and timer: rules and schema (added after GitHub research)

**Files:**
- Create: `worker/migrations/0002_dots_weekly_timer.sql`
- Modify: `web/js/rules.js`, `web/js/ops.js`, `worker/src/db.js` (only if settings typing needs it), `test/rules.test.js`, `test/ops.test.js`

**Interfaces:**
- Consumes: Task 1 and Task 2 modules.
- Produces:
  - Column `activities.per_week INTEGER` (NULL = daily, 1..7 = times a week), added by migration 0002 and to `TABLES.activities` as optional `int`.
  - Settings keys `timer_activity` (text, an activity id or `'free'`, empty = no timer) and `timer_start` (int, epoch ms, 0 = none), added to the `SETTINGS` allowlist.
  - `last7(state, now, activityId) -> boolean[7]` (oldest first, last item = today). A day is true when the activity wasn't zero that day: `dayTotals(...).total > 0` for courses, projects and timed habits, the `habit:<id>` tick for tick habits.
  - `weekCount(state, now, activityId) -> number`: days from `weekStart(now.date)` to `now.date` that are true by the same rule
  - `mealDots(state, now) -> boolean[7]`: a day is true when every meal in `state.meals` has its `meal:<id>` tick that day (false if there are no meals)
  - `timerMinutes(startMs, nowMs) -> number`: `Math.round((nowMs - startMs) / 60000)` clamped to 1..720
  - `atZero` change: habits with `per_week` set are never listed

- [ ] **Step 1: Write failing tests** (fixture from Task 1):
  - `last7` for c1 with 30 min logged on 2027-01-12 only, at now 2027-01-13 12:00, gives `[false,false,false,false,false,true,false]`
  - `last7` for tick habit h1 with a tick on 2027-01-13 has its last item `true`
  - `weekCount` for h1 with ticks Mon and Wed, at Wed 2027-01-13, gives 2
  - `atZero` on 2027-01-11 20:00 with `h2.per_week = 3` and nothing logged doesn't list h2
  - `mealDots` with meals m1 and m2 and both ticked on 2027-01-13 only gives last item `true`. With only m1 ticked it is `false`.
  - `timerMinutes(0, 25*60000) === 25`, `timerMinutes(0, 10000) === 1`, `timerMinutes(0, 20*3600000) === 720`
  - `validateOp` put on activities with `per_week: 3` keeps it. `validateOp({op:'setting', key:'timer_start', value:'1700000000000'}).value === 1700000000000`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Write migration 0002, apply it locally (`cd worker && npx wrangler d1 migrations apply DB --local`) and remotely (`CI=true npx wrangler d1 migrations apply DB --remote`), then `npx wrangler deploy`.
- [ ] **Step 4:** `npm test` passes. `node test/smoke.mjs` against the local Worker gives `smoke ok`. A live check with the key: `POST /ops` with a `setting timer_start` op, then `GET /state` shows it.
- [ ] **Step 5:** Commit `rules: 7-day dots, weekly habits, timer helpers`.

### Task 6: Today tab

**Files:**
- Create: `web/js/today.js`, `web/js/logsheet.js`

**Interfaces:**
- Consumes: `dayTotals`, `freeBalance`, `inTerm`, `COURSE_MIN` (Task 1), `last7`, `weekCount`, `timerMinutes` (Task 5b), `queue`, `newId` (Tasks 2 and 5), `openSheet`, `toast`, `swipeToDelete`, `fmt` (Task 5).
- Produces: `renderToday(state, now) -> HTMLString`, `bindToday(root)`, `openLogSheet(activityId | 'free')`.

Sections in order:

1. **Summary card.** Free time left this week (`freeBalance.balance`, red under 0), today's earned and used, and a dot per active course and habit that fills when not zero.
2. **Prayer.** Five round buttons with name and time from `state.prayer[now.date]`. The next one (first whose time > now) is highlighted. Tap sends `tick prayer:<name>` on/off.
3. **Courses.** Only when `inTerm(now.date)`. Each row shows a ring of `total / COURSE_MIN`, the name, "Class 2h · logged 30m" or "Zero so far", and the next deadline. Classes today appear under the course with a "Skipped" switch (`skip` op). Tap opens the log sheet.
4. **Projects** and **Habits.** Tick habits are a checkbox row, timed habits a ring against `min_minutes`, and projects show minutes today. Each row opens the log sheet, except tick habits, which toggle.
Every course and habit row also shows its 7 dots (`last7`). Weekly habits show "N of M this week" (`weekCount` / `per_week`) instead of a daily status. A running timer (settings `timer_activity` + `timer_start`) shows as a banner at the top of Today with the activity name and elapsed time (updated every 30 s), plus a Stop button.
5. **Deadlines strip.** Not done and not past, soonest first. The pill shows "Exam · 3 days" or "Due · Tomorrow", red at 2 days or less. Tap on an assignment marks it done (put with `done:1`) with an undo toast. Exams aren't tappable.

The log sheet has:
- chips 10m, 15m, 30m, 45m, 1h, 1½h, 2h, 3h
- a ± 5 min stepper (5..600)
- a note field (140)
- a Start/Stop timer button. Start sets both timer settings. Stop queues an entry put with `timerMinutes(timer_start, Date.now())` on the date the timer started, then clears both settings. Starting while another timer runs asks to stop that one first.
- today's entries with swipe to delete and an undo toast
- a Free time variant titled "Free time" with the week balance in the sub line

- [ ] **Step 1:** Implement both files.
- [ ] **Step 2: Check in the browser** with a seeded local DB: one course with a class that ended, one tick habit and one timed habit, a project, and a deadline tomorrow. Expected:
  - logging 30m on the course updates the ring, the dot and the balance at once, and survives a reload
  - the Skipped switch removes the class minutes
  - the undo toast restores a deleted entry
  - with the system clock past midnight (or `now` overridden by `localStorage.nz2_now` for testing), the screen rolls to the new day within 60 s
- [ ] **Step 3:** Commit `web: Today tab`.

### Task 7: Settings tab

**Files:**
- Create: `web/js/settings.js`, `web/js/forms.js` (small helpers: text, number, time, date, colour and weekday fields that read back into an object)

**Interfaces:**
- Consumes: `queue`, `newId`, `getKey`, `setKey`, `API_URL` (Task 5).
- Produces: `renderSettings(state) -> HTMLString`, `bindSettings(root)`. Navigation is iOS style: a list of rows, tap pushes a detail page with a "‹ Settings" back button (state in a module variable, not the URL).

Pages:
- **Courses:** list, then a course page with name, code, colour (iOS palette: blue, orange, purple, indigo, teal, pink, green, yellow), class times (weekday + start + end, add/delete), deadlines (title, date, time, assignment/exam, note, add/edit/delete), and Archive.
- **Projects** and **Habits:** add, rename, reorder (up/down buttons), archive. Habits also get Timed with a minimum, or Tick, and Daily or N times a week (`per_week` 1..7).
- **Term:** start date, end date, breaks (label, start, end).
- **Free time:** base minutes, workout minutes. The earning rates appear as read-only text.
- **Reminders:** a "Turn on notifications" button (wired in Task 9), the nudge time and the deadline alert time.
- **Health plan:** link to the editor from Task 8.
- **Backup:** "Download backup" (fetches `GET /backup` with the key and saves the file), plus last weekly backup date or error from `state.backup`.
- **This device:** sync status, app version (meta), "Change key".

- [ ] **Step 1:** Implement.
- [ ] **Step 2: Check in the browser.** Expected:
  - adding a course with a Monday 09:00–11:00 class and a deadline shows them on Today
  - archiving hides the course but its entries still count in this week's balance
  - an empty name is refused with an inline message
  - Download backup saves a `.json` file
- [ ] **Step 3:** Commit `web: Settings tab`.

### Task 8: Health tab, health editor and seed

**Files:**
- Create: `web/js/health.js`, `seed/health-draft.md` (gitignored), `seed/seed.sql` (gitignored)
- Modify: `web/js/settings.js` (health editor page)

**Interfaces:**
- Consumes: `shopWeek` (Task 1), `queue` (Task 5), `forms.js` (Task 7).
- Produces: `renderHealth(state, now) -> HTMLString`, `bindHealth(root)`.

The tab matches the old Health tab (old `index.html` lines 490–571 show the behaviour). Before `health_from` it shows a banner.
- **Summary:** meals today N/5, 7 meal dots (`mealDots`, Task 5b), now / goal kg.
- **Eat today:** meal ticks `meal:<id>`.
- **Workout:** a tick `workout` showing "N of 3 this week".
- **Weight:** progress bar, last 4 weigh-ins with change, and a warning when the last gap is 5 days or more and gain is under 0.25 kg a week. Input accepts `70,4`, saves a `weighins` put, and replaces today's weigh-in if one exists.
- **Groceries:** grouped by `store`, ticks `buy:<item_id>` with date `shopWeek(now.date, shop_day)`, so the list clears on shop day.
- **Cook:** sections with numbered steps.

The editor in Settings covers meals (title, what, kcal), grocery items (store, title, qty), cook sections (title + steps textarea, one per line), start kg, goal kg, shop day and health start date.

- [ ] **Step 1: Draft the plan.** Write `seed/health-draft.md`: 5 meals, about 3,000 kcal a day, using only the items in `seed/grocery-list.md` (e.g. PB and jam toast with a banana and milk, a chicken burger with cheese and salad, an apple with peanut butter, fettuccine with tomato sauce, mushrooms, garlic and ginger and a beef patty, a milk–banana–peanut butter shake). Add cook steps written for a beginner, with food-safety reasons like the old plan. The grocery list goes in as Ahmed wrote it: stores "Every week", "Pantry", "Sometimes".
- [ ] **Step 2 (Ahmed):** Ahmed reviews `seed/health-draft.md`. Apply his changes. Do not seed before his OK.
- [ ] **Step 3:** Write `seed/seed.sql` from the approved draft plus any `health:weight:*` rows from the old Sheet's `topics` tab (read with the Google Sheets connector). Apply it with `npx wrangler d1 execute never-zero --remote --file seed/seed.sql`.
- [ ] **Step 4:** Implement `health.js` and the editor.
- [ ] **Step 5: Check in the browser.** Expected:
  - ticking a meal updates N/5
  - saving `70,4` shows 70.4 kg, and saving again the same day replaces it
  - a grocery tick is gone when `nz2_now` is set to the next Saturday
  - editing a cook step in Settings shows on the Health tab
- [ ] **Step 6:** Commit `web: Health tab and editor` (seed files stay uncommitted).

### Task 9: Web push reminders

**Files:**
- Create: `worker/src/push.js`, `worker/src/cron.js`, `test/cron.test.js`
- Modify: `worker/src/index.js` (`POST /push/subscribe`, the `scheduled` handler, the over-budget check after `/ops`), `web/js/settings.js` (enable button), `web/js/app.js` (re-subscribe on open)

**Interfaces:**
- Consumes: `torontoNow`, `withinWindow`, `atZero`, `freeBalance`, `addDays` (Task 1), `prayerTimes` (Task 3).
- Produces:
  - `sendPush(env, payload: {title, body, url}) -> Promise<void>` sends to every row in `push_subs` and deletes subscriptions that answer 404 or 410. VAPID keys come from secrets `VAPID_PUBLIC` and `VAPID_PRIVATE`, the subject is the app URL. Use `@block65/webcrypto-web-push`, which has a Cloudflare Workers + D1 example. If it fails under `wrangler dev`, use `@pushforge/builder`, and failing that write it with Web Crypto per RFC 8291/8292. Reminder text encourages and never shames (e.g. "Math is still at zero. 10 minutes still counts.").
  - `dueReminders(state, now, sentKeys: Set) -> Array<{ key, title, body }>`, a pure function in `cron.js`:
    - prayer `prayer:<name>:<date>` when `withinWindow(now.time, time)`
    - zero `zero:<date>` when `withinWindow(now.time, nudge_time)` and `atZero` is non-empty (body lists names)
    - due `due:<deadlineId>:<date>` when `withinWindow(now.time, due_alert_time)`, for deadlines not done with `due_at` on `addDays(now.date, 1)`
    - entries whose key is already in `sentKeys` are skipped
  - `scheduled` loads only settings, today's prayer times, the `sent` keys for today and (only inside the nudge or due window) today's entries, ticks and activities. Then it sends, and inserts the `sent` rows. CPU budget: under 10 ms of script time, so no loops over history.
  - After `/ops`, if any op put a `free` entry and `freeBalance(...).balance < 0` and `over:<date>` isn't sent, push "Free time over budget" (via `ctx.waitUntil`).
  - `POST /push/subscribe` with body `PushSubscription.toJSON()` upserts into `push_subs`.

- [ ] **Step 1: Write failing tests** in `test/cron.test.js`:
  - at `05:47` with fajr `05:45` there is one `prayer:fajr:<date>` reminder. With that key in `sentKeys` there is none.
  - at `20:00` with c1 at zero in term there is a `zero:` reminder naming c1. Outside term with habits done there is none.
  - at `19:02` with a deadline due tomorrow at 23:59 there is one `due:` reminder. At `19:06` there is none.
- [ ] **Step 2:** `npm test`. Expected: FAIL. Implement `cron.js`. Expected: pass.
- [ ] **Step 3:** Generate VAPID keys locally into `seed/vapid.json` and set both Worker secrets from it. The public key goes into `web/js/api.js` (it is public).
- [ ] **Step 4:** Implement `push.js`, the subscribe route, the enable button (`Notification.requestPermission()` from a tap, then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`) and re-subscribe on open when permission is granted.
- [ ] **Step 5: Check on the iPhone (Ahmed).** Open the home-screen app, Settings → Turn on notifications → Allow. Set `nudge_time` to two minutes from now with a course at zero (or temporarily set a test term). Expected: the notification arrives with no app open. Reset `nudge_time` to 20:00.
- [ ] **Step 6:** Commit `push: reminders for prayer, zero days, deadlines and free time`.

### Task 10: Google Calendar sync

**Files:**
- Create: `worker/src/calendar.js`
- Modify: `worker/src/index.js` (after `/ops`: `ctx.waitUntil(syncDirtyDeadlines(env, 5))`), `worker/src/cron.js` (call the same each minute)

**Interfaces:**
- Consumes: deadlines with `cal_dirty`, `deleted`, `cal_event_id` (Task 3).
- Produces:
  - `googleToken(env) -> Promise<string>`: RS256 JWT from secret `GOOGLE_SA` (service account JSON), scope `https://www.googleapis.com/auth/calendar.events`, exchanged at `https://oauth2.googleapis.com/token`. Cache it in a module variable until 5 minutes before expiry.
  - `syncDirtyDeadlines(env, limit) -> Promise<void>`. For each dirty deadline:
    - deleted: delete its event (404/410 count as done), then delete the row
    - no event yet: insert one
    - otherwise: patch the event
    - success sets `cal_dirty=0`. Failure leaves it dirty for the next cron.
  - Event: summary `"<code> <title>"`, prefixed `"Exam: "` for exams and `"Done: "` when done. Time zone `America/Toronto`. Exams run from `due_at` for 2 h. Assignments end at `due_at` and start 30 min before. Calendar id from secret `GOOGLE_CALENDAR_ID`.

- [ ] **Step 1 (Ahmed, guided):** Claude walks him through it with exact clicks:
  1. Create a Google Cloud project "never-zero" on ahmedali.mohamed7597 and enable the Google Calendar API.
  2. Create service account "never-zero-calendar" and download its JSON key into `seed/`.
  3. Create the calendar "Never Zero" and share it with the service account email ("Make changes to events").
  4. Copy the calendar id.
  5. Ahmed runs `npx wrangler secret put GOOGLE_SA < seed/<key>.json` and `npx wrangler secret put GOOGLE_CALENDAR_ID` himself.
- [ ] **Step 2:** Implement `calendar.js` and the wiring.
- [ ] **Step 3: Check it live.** Expected:
  - adding a deadline in the app puts the event in the "Never Zero" calendar within a minute
  - editing its time moves the event, marking it done renames it "Done: …", and deleting it removes the event
  - a run with a broken `GOOGLE_CALENDAR_ID` leaves `cal_dirty=1`, and fixing it heals on the next cron
- [ ] **Step 4:** Commit `calendar: one-way deadline sync with retry`.

### Task 11: Weekly backup

**Files:**
- Create: `worker/src/backup.js`
- Modify: `worker/src/cron.js` (Sunday, `withinWindow(now.time,'03:00')`, sent key `backup:<date>`), `worker/src/db.js` (`backup` in state from settings keys `backup_last_ok`, `backup_last_error`)

**Interfaces:**
- Consumes: the `GET /backup` export function from Task 3 (call it directly, not over HTTP).
- Produces: `weeklyBackup(env, date) -> Promise<void>` does a `PUT https://api.github.com/repos/Ahmedali7597/never-zero-backup/contents/<date>.json` (base64 body, header `User-Agent: never-zero`, token from secret `GH_BACKUP_TOKEN`). It saves `backup_last_ok` or `backup_last_error`.

- [ ] **Step 1 (Ahmed):** Create a fine-grained GitHub token limited to `never-zero-backup` with Contents read/write and the longest expiry GitHub allows. Run `npx wrangler secret put GH_BACKUP_TOKEN`. Add the expiry date to `docs/known-issues.md`.
- [ ] **Step 2:** Implement. For a one-off check, temporarily allow `?force=1` on an authed `POST /backup/run` that calls `weeklyBackup`. Expected: the file appears in the backup repo and Settings shows the date. Remove `force` afterwards, or keep it behind the key (implementer's call).
- [ ] **Step 3:** Commit `backup: weekly export to private repo`.

### Task 12: Switch-over and acceptance

- [ ] **Step 1 (Ahmed):** On the iPhone, open the existing Never Zero icon. Expected: the new app's key screen (the new service worker took over). Paste the key from `seed/app-key.txt` (Claude shows the file path, Ahmed copies it). Repeat on the PC.
- [ ] **Step 2:** Ahmed enters the Winter 2027 term dates, courses, class times and deadlines (or asks Claude to fill them from Canvas through the API with his key).
- [ ] **Step 3: Wait for a real scheduled run.** Expected: at least one prayer reminder and one 7 pm or 8 pm reminder arrive on the phone with nobody running anything, and the first Sunday backup file appears. A scheduled job is done only after that.
- [ ] **Step 4:** Update `docs/progress.md`, `docs/decisions.md`, `docs/known-issues.md`. Update the College memory note `never-zero-tracker.md` to point to the new app, the Worker and `School\NeverZero`.

### Task 13: Delete the old app (only after Ahmed says he is satisfied)

Each step is confirmed with Ahmed right before it runs.

- [ ] **Step 1:** Export each tab of Sheet `1p6OhQ4TS0ySR6CP94HIbdI611j4Wml38iIjjoFXGwk4` (log, topics, links, plan) to CSV in `Downloads\Backups\Never Zero old\`.
- [ ] **Step 2:** `gh auth refresh -s delete_repo` (Ahmed approves in the browser), then `gh repo delete Ahmedali7597/never-zero-old --yes`.
- [ ] **Step 3:** Delete the "Never Zero API" Apps Script project at script.google.com (authuser=2) and move the "Never Zero" Sheet to the Drive trash. Use Claude in Chrome, or Ahmed does it if the browser refuses.
- [ ] **Step 4:** Delete `Downloads\School\College\never-zero` (keep `Never Zero icon.png`). Log the deletion in `Downloads\Backups\PC Reset\moves-log.csv`.
