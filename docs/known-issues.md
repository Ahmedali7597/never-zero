# Known issues and gotchas

- iPhone web push only works when the app is added to the home screen (iOS 16.4+), and permission must be asked from a button tap.
- Cloudflare free plan: 10 ms CPU per cron run and 100,000 requests a day. Fine for one person, but keep the cron light (no heavy loops).
- Home-screen apps on iPhone have their own storage, separate from Safari. Paste the key inside the home-screen app, not in Safari.
- A scheduled job isn't done until one run has fired on its own (rule from CLAUDE.md).
