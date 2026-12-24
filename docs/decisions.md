# Decisions

Full design: `docs/superpowers/specs/2026-12-19-never-zero-design.md`. Each line is a decision Ahmed made on 2026-12-19 unless it says "Claude's call".

## Scope

- Rebuild from scratch for the Winter 2027 semester. Why: the old app was tied to Fall finals and its plan could only be edited by Claude.
- Keep: study log with daily goals, Health. Drop: Progress tab, topics checklist, Gemini links. Why: not picked when asked what to keep.
- Add: prayer tracker, free-time budget, habits, projects, phone reminders, Google Calendar sync. Why: Ahmed's list.
- Everything is edited in the app, health plan included. Why: it has to run without Claude.

## Rules

- Course target is a 10-minute minimum per day. Class time counts as study. Why: Ahmed's answer.
- Class time is auto-counted from the weekly schedule unless marked skipped. Why: no taps needed. Cost: a forgotten skip counts a missed class.
- Free time: 2 h base a day. Study and projects earn 1:1, class 1:2, a workout a fixed 45 min, habits nothing. The week resets Monday, and leftovers and overage both carry within the week. Why: Ahmed's answers.
- Outside the term and in breaks, courses pause (no Today row, no nudge). Everything else runs daily.
- Habits: added by Ahmed, each timed (with a minimum) or a tick, and daily or N times a week.
- Consistency shows as 7 dots for the last 7 days, with no resetting streak counter. Why: Ahmed picked it after the GitHub research (Loop Habit Tracker, Nawaetu found resetting streaks make people quit).
- A start/stop timer for courses, projects and free time, saved on the server so it survives closing the app. Why: Ahmed picked it after the research (Super Productivity).
- Prayer times stay as calculated (within 1 minute of PrayerCal), with no per-prayer adjuster. Why: Ahmed said 1 minute is fine.
- Reminder wording encourages instead of shaming ("10 minutes still counts"). The free-time budget stays a single number, with no rewards shop. Claude's call, from the research.
- Prayer: five taps with today's times for Hamilton (Hanafi Asr), matching PrayerCal.
- Prayer method: NorthAmerica and MuslimWorldLeague both miss PrayerCal by 6 to 11 min on Fajr and Isha, so custom angles Fajr 17°, Isha 16.2° are used. Asr and Maghrib match; all five are within 1 min on 2026-12-20 and 2027-01-15. Claude's call.
- Reminders: still at zero at 8 pm, deadline the day before at 7 pm, all five prayer times, free time over budget.
- Calendar: app to calendar only, written directly through a Google service account (instant updates).

## Tech

- Front end: plain HTML/CSS/JS, no build, no libraries, on GitHub Pages at the same address as the old app. Why: easy to read, nothing goes out of date, home-screen icon keeps working.
- Server: Cloudflare Worker + D1 + a once-a-minute cron, deployed by a GitHub Action. Why: real web push, on-time alerts, one repo, free with no card. Rejected: Apps Script (ntfy notifications, manual redeploys), Supabase (pauses after 7 idle days), Firebase (card needed for scheduled jobs).
- Access: one shared private key, pasted once per device. A lost device means making a new key. Claude's call.
- Offline conflicts: entries have unique ids, ticks are set/unset, and the last write to reach the server wins. Claude's call.
- Backups: weekly automatic JSON export to the private repo `never-zero-backup`, plus a Download backup button. Why: one database with only 7 days of undo.
- Ahmed's iPhone is on iOS 17 or newer, so web push works.
- Updates: auto-reload into a new version on open.
- Tabs: Today · Health · Settings.
- Icon: keep the current one.
- Shared maths in one file (`rules.js`) used by both app and server. Claude's call: they can't disagree.
- Tests: `node --test` on the rules, run in CI before deploy. Claude's call.

## Data and switch-over

- Bring over the weight targets, shop day and weigh-ins only. The grocery list is Ahmed's own list (Dec 19, kept privately in `seed/grocery-list.md`). Meals and cook steps are redrafted to use only those ingredients, and Ahmed reviews them before seeding. Why: he doesn't buy extra items, and the old meals needed oats, rice and chicken thighs.
- Rename the old repo to `never-zero-old` while testing. Once Ahmed is satisfied, delete the old repo, the Apps Script project, the Sheet (after a CSV backup to `Downloads\Backups\Never Zero old\`) and `School\College\never-zero`. Each deletion is confirmed right before it happens.
- Dec 19: Ahmed approved the drafted meal plan (`seed/health-draft.md`) as is. The old Sheet holds no weigh-ins, so only the targets carry over (kept in the database, not here), with health from 2026-12-19 and shop day Saturday.

## Framework7 redesign (Dec 20)

- UI kit: Framework7 9.4.0, vendored in `web/vendor/framework7/`, kit's default iOS look. Why: Ahmed wanted the smooth, native-feeling motion that plain CSS lacked, with no build step and no CDN dependency.
- Built all at once behind a test link (`/next/`), then switched over in one go once Ahmed approves. Why: the live app keeps working while he tries the new one.
- Dec 24: Ahmed approved the switch. The old CSS file went entirely, because the new `app.css` has its own ring and dot styles. The three tab pages use a 36px bar instead of Framework7's 76px, since they have no back button.
- After an update, the service worker reloads any open page (`activate` in `web/sw.js`). Why: on a slow connection the first open can mix old and new files and stay blank.
- All times shown in 12-hour format (prayers, class times, reminders). Ahmed's request.
- Edits in Settings save as you type, and deleting shows an Undo toast, same as the live app. Claude's call, recorded in the SDD ledger with the other rulings.

