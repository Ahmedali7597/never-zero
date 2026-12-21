# Progress

## 2026-12-19

- Read the old app, its Sheet and its Apps Script. Grilled Ahmed on scope, rules, stack, design and switch-over.
- Design doc written: `docs/superpowers/specs/2026-12-19-never-zero-design.md`. Waiting for Ahmed's approval.

## 2026-12-20

- Steps 1 to 9 of the build order are done and live at https://ahmedali7597.github.io/never-zero/ (Worker at never-zero.nz-ahmed.workers.dev). Calendar sync, push reminders and the weekly GitHub backup are set up and were checked live.
- Waiting on two scheduled runs to fire on their own: the first Sunday backup (Dec 27, 03:00 Toronto) and one 8 pm nudge.
- Framework7 redesign (spec `docs/superpowers/specs/2026-12-20-framework7-redesign-design.md`, plan `docs/superpowers/plans/2026-12-20-framework7-redesign.md`): Tasks 1 to 6 done, final review done and its fixes pushed. The preview runs at `/never-zero/next/` beside the live app, with its own service worker and caches (`nz2-next-*`).
- Switch-over (plan Task 7): step 1 done (a72de50, the preview no longer imports the old screen files). Steps 2 to 6 wait for Ahmed's OK after he tries the preview on his iPhone, including an airplane-mode open.
- Still open from Ahmed: whether to redesign the Health plan editor (one long page of about 108 fields) into rows that open an edit sheet, before the switch-over.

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
