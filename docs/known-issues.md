# Known issues and gotchas

- iPhone web push only works when the app is added to the home screen (iOS 16.4+), and permission must be asked from a button tap.
- Cloudflare free plan: 10 ms CPU per cron run and 100,000 requests a day. Fine for one person, but keep the cron light (no heavy loops).
- Home-screen apps on iPhone have their own storage, separate from Safari. Paste the key inside the home-screen app, not in Safari.
- A scheduled job isn't done until one run has fired on its own (rule from CLAUDE.md).
- Framework7 9 renamed list modifiers: use `list-strong`, `list-dividers`, `inset` and `media-list` (two-line rows). The v8 names `strong` and `dividers` silently give lists no card background.
- Framework7 reads `data-tab` as a CSS selector, so the tab links use `data-nz-tab`.
- Framework7 rebuilds a view's first page empty when you go back two levels. The fix is a `page:init` listener that re-renders it (`web/js/settings.js`); `stackPages` did not help.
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
- Two service workers on one site overlap: the main one (scope /never-zero/) also covers /never-zero/next/. `web/sw.js` skips next/ so the redirect there is reached; keep that. `web/next/sw.js` only retires the old preview worker.
- iPhone address bars show only the site name, so two pages of this site look the same there.
- Push sign-up must go through the main worker (`subscribePush` in web/js/api.js). A second worker means a second subscription, and every reminder arrives twice.
- Framework7's dark bar colour is half see-through, and its title bar fades out from the status bar down. With our short bar, `web/app.css` sets a solid colour and its own fade.
- Framework7 9 has no `tabbar-labels`; a tab bar with icons needs `tabbar-icons`.
- Raise `CACHE` in `web/sw.js` for any release that changes many files at once: that clears the old copies and reloads open pages, so old and new files can't mix.
- In WebKit tests, give each case its own browser. Cases sharing one browser upset each other's service workers and look stuck.
- Test in the iPhone's engine: Playwright's WebKit runs on this PC (devices['iPhone 15']). It has service workers, but does not draw the glass blur.
