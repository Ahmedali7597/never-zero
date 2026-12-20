# Never Zero 2: design

Date: 2026-12-19. Owner: Ahmed. Status: draft, reviewed, waiting for approval.

## Why

The old Never Zero (repo `Ahmedali7597/never-zero`, source in `School\College\never-zero`) was built for Fall 2026 finals. Its whole plan sat in one JSON cell of a Google Sheet that only Claude could edit, so every new term needed a Claude session. A new semester starts in January 2027 and Ahmed wants new features. The rebuild has to run on its own for years without fixes and be easy to read.

## Goals

- One home-screen web app on iPhone and any other device, all showing the same data.
- Free to run, code on GitHub.
- Everything editable in the app: courses, class times, deadlines, habits, projects, health plan, settings. No Claude needed for a new term.
- Follows Apple's Human Interface Guidelines so it feels like an iPhone app.
- Code a student can read: plain HTML, CSS and JavaScript in small files, one job per file.

## Non-goals

- No App Store app (costs $99 a year or needs reinstalling every 7 days).
- No Progress tab, no topics checklist, no Gemini notebook links (Ahmed didn't keep them).
- No reading from Google Calendar. Sync goes one way, app to calendar.
- No multi-user support. One person, one key.

## Anti-goals (would make it a failure even if it works)

- Something breaks on its own after a few months: a free tier pauses, a token expires, a scheduled job gets switched off.
- Private data (weight, health plan, notes) ends up in the public repo.
- A change needs a manual redeploy step or a Claude session.

## Approaches considered (backend)

| | A. Google Sheet + Apps Script | B. Cloudflare Worker + D1 (chosen) | C. Supabase / Firebase |
|---|---|---|---|
| Notifications | Through the ntfy app | Real Never Zero web push | Push possible |
| Timing | Triggers, minute-ish | Cron every minute | pg_cron / functions |
| Calendar | CalendarApp, very simple | Google service account, one-time setup | OAuth, complex |
| Deploys | Manual redeploy in Google | GitHub Action on every push | CLI |
| Risk | Redeploy steps, slow saves | One more free account | Supabase pauses after 7 idle days; Firebase scheduled jobs need a card |

Ahmed picked B: real notifications, on-time prayer alerts, all code in one repo that deploys itself.

## Decided features

### Tabs (bottom tab bar)

Today · Health · Settings.

### Today

Order (builder's call to adjust if it reads badly on a phone): summary card, prayer, courses, projects, habits, upcoming deadlines.

- **Summary card.** Free time left this week, today's earned and used, dots for which courses and habits are not zero today.
- **Prayer.** Five taps (Fajr, Dhuhr, Asr, Maghrib, Isha), each with today's time for Hamilton, Ontario, using Hanafi Asr. The next prayer is highlighted. Times are computed by the server (no outside service). The calculation method must match Ahmed's existing PrayerCal Google calendar: the builder compares a few days and picks the standard method that matches within 1 minute. If none does, set custom Fajr and Isha angles until it matches (Claude's call).
- **Courses.** Target is the 10-minute minimum per course per day. Minutes today = logged study + class time. Shows status (zero / done), and the course's next deadline.
- **Class time** is counted automatically from each course's weekly class schedule. A class counts once its end time has passed, unless marked skipped, and never on a date inside the term's breaks or outside the term's start and end dates. Each class shown today has a "Skipped" toggle.
- **Outside the term and during breaks,** courses drop off Today and send no nudges. Prayer, habits, projects, health and the free-time budget run every day. Deadlines still show and still alert.
- **Projects** (game and side projects). Log minutes like a course. No minimum unless set.
- **Habits.** Each is timed (with a minimum in minutes) or a tick (done / not done). Ahmed adds his own. A habit is daily (the default) or N times a week (e.g. gym 3x). A weekly habit shows "2 of 3 this week" and is never counted as "at zero" on a single day.
- **Consistency dots** (added 2026-12-19 after the GitHub research). Each course and habit shows 7 small dots for the last 7 days, filled when that day wasn't zero. There's no streak counter that resets to 0. The Health meal summary uses the same dots (a day counts when all meals were ticked).
- **Start/stop timer** (added 2026-12-19). In the log sheet for a course, project or Free time: tap Start, then Stop logs the minutes (1 to 720). Only one timer runs at a time. It is saved on the server, so it survives closing the app and switching devices. A running timer shows on Today with its elapsed time. The time is logged on the day the timer started.
- **Logging.** Tap a course, project, habit or Free time to open a sheet with quick chips (10m, 15m, 30m, 45m, 1h, 1½h, 2h, 3h), a ± stepper, an optional note, and today's entries with swipe to delete. Undo toast after each log or delete (as in the old app).
- **Upcoming deadlines.** Horizontal strip, soonest first, with countdowns. Tap to mark an assignment done. Exams can't be marked done.

### Free-time budget

- Base: 120 minutes a day.
- Earned: 1 min per minute of course study, 1 min per minute of project time, 0.5 min per minute of class time, a fixed 45 min for a ticked workout. Timed habits earn nothing.
- The week runs Monday to Sunday. Leftover time carries to the next day and going over takes it off the next day: `balance = sum over Monday..today of (base + earned(day) - free_logged(day))`.
- Base and workout minutes are editable in Settings. The earning rates are fixed constants in `rules.js`.
- Balance under zero shows red.

### Health

Same as the old Health tab: five meals ticked daily with calorie notes and a meal streak, a workout tick (with "N of 3 this week"), a weekly weigh-in with progress to the goal weight and a warning if gain is under 0.25 kg a week, a grocery checklist that clears on shop day (Saturday), and cook steps in titled sections. Everything is editable in Settings: meals, calorie numbers, start and goal weight, shop day, grocery items by store, cook sections and steps.

### Settings

- Courses: name, code, colour, weekly class times (weekday, start, end), deadlines (title, date and time, assignment or exam, note).
- Projects and habits: add, rename, reorder, archive.
- Term: start date, end date, breaks (date ranges like reading week).
- Free time: base minutes, workout minutes.
- Reminders: "Turn on notifications" button, the nudge time (default 8:00 pm) and deadline alert time (default 7:00 pm).
- Health plan editor (above).
- This device: key, app version, last sync.

Archived items keep their history but leave the Today screen.

### Reminders (web push)

Sent by the server's once-a-minute cron, in America/Toronto time:

1. **Still at zero:** at 8:00 pm, if any course or habit is at zero today. One push listing them.
2. **Deadline tomorrow:** at 7:00 pm, for each assignment or exam due the next day.
3. **Prayer time:** when each of the five prayer times starts, all five including Fajr.
4. **Free time over budget:** when logging free time takes the week's balance below zero. Sent at most once a day.

Each reminder is sent at most once (dedupe table keyed by type and date). Expired subscriptions (HTTP 404/410) are deleted. The app re-subscribes on open if permission is granted but no subscription is stored. iPhone needs iOS 16.4 or later, the app added to the home screen, and permission asked from a button tap.

### Google Calendar sync (app to calendar only)

- A calendar named "Never Zero" on ahmedali.mohamed7597, shared with a Google service account ("Make changes to events").
- Creating, editing, finishing or deleting a deadline creates, updates or deletes its event. The event id is stored on the deadline.
- If a calendar call fails, the deadline is marked as needing sync and the cron retries it, so it heals on its own.
- One-time setup (Ahmed, guided with exact clicks): Google Cloud project, Calendar API on, service account, JSON key, share the calendar.

### Access

One long private key (the Worker secret `APP_KEY`), the same for every device, pasted once per device and kept in its storage. A lost device means making a new key and pasting it again on the others (Claude's call). Every API call sends it as a Bearer token. The server only accepts requests from the app's own address (CORS).

### Offline

Same pattern as the old app: changes go into a local outbox, the screen updates at once, and the outbox syncs when online. The state is cached locally so the app opens offline. Conflicts (Claude's call): every entry has its own id, so adds never clash. Ticks are sent as set or unset, never as a toggle. For ticks, settings and edits, the last change to reach the server wins.

### Backups

- Every Sunday the cron saves a full JSON export of the database to a private GitHub repo, `Ahmedali7597/never-zero-backup`, through the GitHub API (one file per week, e.g. `2027-01-10.json`). Token: a fine-grained token limited to that repo, stored as a Worker secret. If the backup fails, the app shows a warning in Settings.
- Settings has a "Download backup" button that saves the same JSON.
- D1's 7-day undo history is the third layer.

### Updates

The app checks for a new version each time it is opened or brought back, and reloads into it, except while a sheet is open or a field has focus. Each version reloads at most once, so a stale copy can't loop.

## Tech decisions

- **Front end:** plain HTML, CSS and JavaScript ES modules, no build step, no libraries. Hosted on GitHub Pages at `https://ahmedali7597.github.io/never-zero/`.
- **Server:** one Cloudflare Worker (free plan) with a D1 (SQLite) database and a cron trigger every minute. Server-side npm packages are allowed (wrangler bundles them). Use one for prayer-time maths (e.g. `adhan`) and, if it runs on Workers, one for web push. Otherwise write web push with Web Crypto.
- **Shared rules:** the pure maths (class auto-count, minutes per day, free-time balance, week boundaries, "at zero" check) lives in one file, `web/js/rules.js`, imported by both the app and the Worker so they can't disagree.
- **Repo layout (builder may adjust names):**
  ```
  never-zero/
    web/            index.html, app.css, sw.js, icons, manifest
      js/           app.js (state, sync, tabs), today.js, health.js, settings.js, sheet.js, rules.js, api.js
    worker/         src/index.js (routes), src/push.js, src/calendar.js, src/prayer.js, src/cron.js, schema.sql, wrangler.toml
    test/           rules.test.js (node --test)
    .github/workflows/deploy.yml   test, then deploy Pages, then deploy Worker
    docs/
  ```
- **Secrets** stay out of the repo. GitHub secret: `CLOUDFLARE_API_TOKEN`. Worker secrets: `APP_KEY`, VAPID keys, Google service account JSON, GitHub backup token. The D1 database id in `wrangler.toml` is not secret.
- **Time zone:** America/Toronto everywhere. Dates are stored as `YYYY-MM-DD` local dates. The week starts on Monday.
- **Tests:** `node --test` on `rules.js`, covering class auto-count (breaks, skips, term edges, class not yet ended), free-time balance across a week (carry and overage), Monday reset, and DST change days. CI runs them before deploying. Plus a short manual checklist on the iPhone.

## Design (iPhone feel)

Follow Apple's HIG:

- A bottom tab bar with a blurred background and SF Symbols-style line icons.
- A large title that shrinks to a small centred title on scroll.
- Inset grouped lists, bottom sheets with a grabber that close on a downward drag, and swipe to delete.
- The system font stack (`-apple-system`, SF Pro), 44 pt minimum touch targets, safe-area insets.
- Light and dark mode from the system setting, honouring reduced motion.
- iOS system colours, and a per-course colour picked from the iOS palette.

The old app's look (rings, pills, toast, sheet) is a good base. The builder may reuse its CSS ideas, but writes the code fresh. The existing icon (`icon-180.png`, `icon-512.png`) is kept.

## Data migration

From the old Google Sheet (`1p6OhQ4TS0ySR6CP94HIbdI611j4Wml38iIjjoFXGwk4`), bring over only:

- the health plan in `plan!A2` → `health`: meals, shop list, cook sections, shop day Saturday, from 2026-12-19
- any `health:weight:*` rows in the `topics` tab

Keep the weight targets, shop day and start date. Do not bring over the old grocery list, meals or cook steps. They were built around food Ahmed doesn't buy (oats, rice, chicken thighs, honey).

**New health plan seed.** The grocery list is Ahmed's own list in `seed/grocery-list.md`, grouped as Every week, Pantry and Sometimes. He buys mainly this and nothing extra, so the meals (still 5 a day, about 3,000 kcal, for bulking) and the cook steps are redrafted by Claude using only those ingredients. Ahmed reviews the draft before it is seeded, and after that he edits it in the app.

All of this goes in as a one-off seed SQL file in the gitignored `seed/` folder (private data). Fall courses and the 3 study entries stay behind.

## Switch-over and deleting the old app

1. Rename the old repo `never-zero` → `never-zero-old`, so the old app keeps working at `/never-zero-old/` during testing.
2. Create the new `never-zero` repo. The home-screen icon pointing at `/never-zero/` now opens the new app (paste the new key once per device).
3. When Ahmed says he's satisfied, and only then: export every tab of the old Sheet to CSV in `Downloads\Backups\Never Zero old\`, then delete the `never-zero-old` repo, the "Never Zero API" Apps Script project, the "Never Zero" Sheet and `School\College\never-zero`. Each deletion is confirmed with Ahmed right before it happens. `Never Zero icon.png` stays.

## Left to the builder

- Exact file split, function names, CSS.
- Table schema (a starting point is below).
- The web push library choice, or a hand-written version.
- The API shape (suggested: `GET /state`, `POST /ops` with a batch of validated ops, `POST /push/subscribe`).
- Icons for the tab bar (inline SVG).

Starting schema (adjust freely):

```
activities(id, type 'course'|'project'|'habit', name, code, color, tick_only, min_minutes, sort, archived)
class_times(id, activity_id, weekday 1-7, start 'HH:MM', end 'HH:MM')
class_skips(class_time_id, date)
deadlines(id, activity_id, title, due_at, kind 'due'|'exam', note, done, cal_event_id, cal_dirty)
breaks(id, start_date, end_date, label)
entries(id, date, activity_id|'free', minutes, note, at_ms)
ticks(key, date)                 -- prayer:fajr, habit:<id>, meal:<id>, workout, buy:<week>:<item>
weighins(date, kg)
meals(id, title, what, kcal, sort) · shop_items(id, store, title, qty, sort) · cook_sections(id, title, steps, sort)
settings(key, value)             -- base_min, workout_min, nudge_time, due_alert_time, term_start, term_end, start_kg, goal_kg, shop_day, health_from
push_subs(endpoint, p256dh, auth) · sent(key)
```
