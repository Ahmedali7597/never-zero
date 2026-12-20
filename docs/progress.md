# Progress

## 2026-12-19

- Read the old app, its Sheet and its Apps Script. Grilled Ahmed on scope, rules, stack, design and switch-over.
- Design doc written: `docs/superpowers/specs/2026-12-19-never-zero-design.md`. Waiting for Ahmed's approval.

## Build order

1. Repo skeleton, `rules.js` with tests (class auto-count, free-time balance, week edges).
2. Worker + D1 schema, `GET /state`, `POST /ops`, key check, CORS. Deploy by GitHub Action.
3. Front end shell: tab bar, large titles, sync and offline outbox, key setup, auto-update.
4. Today tab: summary card, prayer, courses with class time, projects, habits, deadlines, log sheet.
5. Settings: courses, class times, deadlines, term and breaks, habits, projects, free time, health editor.
6. Health tab, plus the seed import from the old Sheet.
7. Web push: subscribe, cron reminders, dedupe, cleanup.
8. Google Calendar sync with retry (needs Ahmed's one-time Google Cloud setup).
9. Rename old repo, publish new one, test on iPhone and PC. Wait for one cron reminder to fire on its own.
10. After Ahmed is satisfied: back up and delete the old app (each step confirmed).

## Open questions

- Prayer calculation method: check against PrayerCal when building step 4.
- Winter 2027 courses, class times and term dates: wait until Ahmed registers in January 2027 (one last course if he passes semester 6, or repeated courses if not). Decide then: he enters them, or Claude fills them from the School calendar and Canvas. Until then the app runs with no term, so courses don't nudge.
