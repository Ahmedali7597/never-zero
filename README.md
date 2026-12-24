# Never Zero

A personal study and habit tracker for one person, installed as an iPhone home-screen app. It logs study time against a 10-minute daily minimum, works out how much free time is left this week, tracks the five daily prayers, habits and a health plan, and sends reminders.

## How it's built

- `web/`: the app. Plain HTML, CSS and JavaScript modules with no build step, hosted on GitHub Pages. The iPhone look comes from Framework7, saved in `web/vendor/framework7/`. `web/next/` only redirects the old preview address.
- `worker/`: a Cloudflare Worker with a D1 (SQLite) database. It stores everything, sends reminders from a once-a-minute cron, syncs deadlines to Google Calendar and takes the weekly backup.
- `web/js/rules.js` (the time maths) and `web/js/ops.js` (the change format) are shared by the app and the Worker.
- `test/`: unit tests for the shared modules and the prayer times.

Every push to `main` runs the tests, then deploys the app to Pages and the Worker to Cloudflare (`.github/workflows/deploy.yml`).

## Run it locally

```
npm install
npm test
cd worker && npx wrangler d1 migrations apply DB --local && npx wrangler dev --port 8787
```

Serve `web/` on port 8080 (for example `npx http-server web -p 8080 -c-1`). In the browser console, point the app at the local Worker with `localStorage.nz2_api = 'http://localhost:8787'`, then enter the key from `worker/.dev.vars`.

## Where the secrets live

Nothing private is in this repo.

- `APP_KEY` (the app's key): a Worker secret, set with `npx wrangler secret put APP_KEY`.
- `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`: GitHub Actions secrets used by the deploy.
- The health plan, weigh-ins and seed scripts: the gitignored `seed/` folder and the database.
