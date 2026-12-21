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

