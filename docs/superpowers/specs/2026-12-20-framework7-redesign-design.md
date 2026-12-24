# Never Zero: Framework7 redesign

Date: 2026-12-20. Status: approved by Ahmed 2026-12-20.

## Why

The app works, but it feels like a web page: tabs and Settings pages swap instantly, rows and buttons don't react to a press, and rings, dots and totals jump to new values. Ahmed wants it to look and move like an iPhone app. He chose to rebuild the screens on an iOS UI kit rather than hand-tune CSS.

## Goals

- Tab switches, Settings pages that slide in and out (with swipe-back from the left edge), sheets, swipe-to-delete, toggles and press feedback all behave like iOS.
- Rings, dots and totals animate to their new values after a log.
- Everything the app does today still works the same way: same three tabs, same data, same sync, offline outbox, reminders, calendar and backup.

## Non-goals

- No change to the Worker, the database, sync, reminders, calendar sync or backup.
- No new features. Screens show the same information as today.

## Anti-goals (a failure even if it works)

- The app breaks offline, or shows a blank screen on a bad connection.
- The live app breaks or looks half old, half new while the rebuild is in progress.
- A build step appears (npm build, bundler) or the app loads code from another website at run time.
- Animations ignore "Reduce Motion" on the iPhone.

## Approaches considered

| Approach | Trade-off | Picked |
|---|---|---|
| Built-in browser motion (View Transitions, CSS springs) | No dependency, but hand-tuned and less iOS-exact | No |
| Motion library on the current screens | Physics springs, but screens stay hand-built | No |
| Framework7 (iOS theme) | iOS controls and transitions out of the box; one JS + one CSS file; rewrite of every screen | **Yes** |
| Ionic (web components) | Very polished iOS mode, but no-framework use loads many files and is less documented | No |

## Decisions (Ahmed's)

- **Kit:** Framework7, iOS theme. Latest version at build time (9.4.0 on 2026-12-20), MIT licence.
- **Loading:** one pinned copy saved in the repo under `web/vendor/framework7/` (the bundle JS and CSS only). The service worker caches it. Updating is a deliberate commit.
- **Look:** Framework7's default iOS look decides colours, spacing and list styles. The app's own pieces (course rings, 7-day dots, prayer row, summary card) sit on top and follow the kit's colours.
- **Rollout:** build all three tabs on the kit at a preview address, test on the iPhone and PC, then switch the real app over in one go after Ahmed approves. The current app keeps working until then.
- **Times:** 12-hour everywhere on screen (`clock12` in `web/js/rules.js`).

## Design, my calls (Ahmed can overrule)

- **Preview address:** the new front end lives in `web/next/` and is served at `https://ahmedali7597.github.io/never-zero/next/`. It has its own service worker scoped to `/never-zero/next/` and its own cache name, so it can't disturb the live app. It shares the live app's storage (same site), so the key and data are already there: no key to paste.
- **Shared code:** `web/next/` imports the existing pure modules (`rules.js`, `ops.js`) and the sync layer (`api.js`) from `web/js/` instead of copying them, so there is one source for data and maths. Only the screen code is new.
- **Navigation:** one Framework7 View per tab (Today, Health, Settings), so each tab keeps its own page stack like iOS. Settings sub-pages (Courses, Habits, Term and so on) are routed pages with slide transitions and swipe-back.
- **Sheets:** the log sheet and edit forms become Framework7 sheet modals with swipe-to-close. Undo toasts become Framework7 toasts.
- **Lists:** Framework7 list views. Swipe-to-delete uses its swipeout. Toggles use its toggle.
- **Progress animation:** rings and dots animate with CSS transitions on their stroke/fill when values change. Numbers count up only when "Reduce Motion" is off.
- **Inputs:** keep native date and time inputs (the iPhone shows its own wheel pickers, which follow the phone's 12/24-hour setting). Selects and text fields use 16 px text so iOS doesn't zoom.
- **Reduce Motion:** follow the phone's setting; with it on, page and sheet transitions become fades or instant.
- **Switch-over:** when Ahmed approves the preview, the contents of `web/next/` move to `web/`, the old screen files are deleted, and the live service worker's cache name is bumped so phones update on next open.

## Checks

- `npm test` still passes (pure modules unchanged).
- On a phone-sized viewport (375 px) in the in-app browser, against the local Worker with the test key: every screen renders, the log sheet logs an entry, a Settings page slides in and swipes back, swipe-to-delete with undo works, and offline reload still shows the app.
- On Ahmed's iPhone, at the preview address: he uses it for a day before switch-over.

## Left to the builder

- Exact Framework7 file names in the package and how to load the ES module build without a bundler.
- Whether routed pages use Framework7 router components or plain page HTML rendered by the existing render functions.
- Splitting screen code into files (keep each small).

## Open questions (decide before switch-over)

- Decided 2026-12-24: the old CSS file goes entirely; the new one has its own ring and dot styles.
