# Known issues and gotchas

- iPhone web push only works when the app is added to the home screen (iOS 16.4+), and permission must be asked from a button tap.
- Cloudflare free plan: 10 ms CPU per cron run and 100,000 requests a day. Fine for one person, but keep the cron light (no heavy loops).
- Home-screen apps on iPhone have their own storage, separate from Safari. Paste the key inside the home-screen app, not in Safari.
- A scheduled job isn't done until one run has fired on its own (rule from CLAUDE.md).
- Framework7 9 renamed list modifiers: use `list-strong`, `list-dividers`, `inset` and `media-list` (two-line rows). The v8 names `strong` and `dividers` silently give lists no card background.
- Framework7 reads `data-tab` as a CSS selector, so the tab links use `data-nz-tab`.
- Framework7 rebuilds a view's first page empty when you go back two levels. The fix is a `page:init` listener that re-renders it (`web/next/js/settings.js`); `stackPages` did not help.
- Framework7's toast rule is `.ios .toast.toast-bottom`; an override needs at least that specificity.
- Reduced motion: set durations to 0.01ms, not 0, so Framework7 still gets its transition-end events.
- Prayer times can differ from PrayerCal by 1 to 2 minutes (different rounding). Fine for reminders.
- After reinstalling the Home Screen app on iPhone, turn notifications on again from Settings > Reminders; the old subscription dies with the old install.
- Calendar sync uses the Google Cloud project "Default Gemini Project".
- A GitHub Pages deploy that fails once can be fixed by re-running the workflow; it doesn't need a new commit.
- Testing limits: Claude's built-in browser can't register service workers, and the Chrome extension can't switch Chrome offline. The offline check has to be done on the phone.

- Framework7 9 has no `--f7-list-item-subtitle-text-color` or `--f7-list-border-color`. Use `--f7-list-item-text-text-color` for grey secondary text; a fallback of `inherit` turns it white.
- Framework7 9's tab bar needs a `.toolbar-pane` inside `.toolbar-inner`, or the frosted bar and its sliding highlight never draw.
- Framework7 has its own `.chip`, and media lists stack `.item-inner` vertically; give row layouts their own class (`nz-row`, `item-title-row`).
- Two service workers on one site: the live one (scope /never-zero/) also covers /never-zero/next/. Until the preview's own worker exists, the live one answered the preview link and, on a slow load, served the old app (seen on iPhone, Dec 24). web/sw.js now skips next/; keep that in the switch-over's new worker.
