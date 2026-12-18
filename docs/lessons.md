# Lessons learned

Things that broke once, and what to do instead. Add to this list when you learn something the hard way.

## Build and start-up

- **Development and production run different code.** Development runs the sources with `tsx`; production runs the
  esbuild bundle `dist/index.js`. A module that checks "am I being run directly?" (`import.meta.url` against
  `process.argv[1]`) is *always* true inside the bundle: a seed script once ran on every start, before the migrations,
  and closed the pool. Put command-line entry points in their own `*-cli.ts` files that nothing imports, and test server
  changes with the built server.
- **The bundle carries no non-code files.** `.sql`, `.md` and `.json` files read at run time must be found beside the
  source too (see how `server/platform/db.ts` finds `sql/`, and `server/mywildflower/help.ts` finds `docs/help/`).
- **Keep slow work off the start path.** The server opens its port first and shows a "starting" page; everything slow
  that people don't need at once (search index, warm-ups) goes in `server/after-start.ts`. Before this, publishes timed
  out on the host's health check.
- **Migrations used to run as one big transaction**, so one new file re-ran everything under locks and timed out
  publishes. Now each file runs alone with a lock timeout. Don't go back to bundling them, and don't edit a file that has
  already run (it will run again).
- `server/emailService.ts` throws when it is imported without `SENDGRID_API_KEY`. Don't unset that key to avoid sending
  mail in a test; capture mail instead (the tests do).

## Replit

- **Configuration scopes matter.** A value under Development configuration never reaches the published app; use Shared
  or a Secret. On the staging Repl, use Secrets only: every pull replaces `.replit` with the live app's settings.
- **Don't pull while a publish is building, and don't publish before a pull finishes.** Either ships the wrong code.
- **Replit makes its own checkpoint commits** in the Repl, so a plain `git pull --ff-only` can fail. Use the release
  recipe in `docs/ways-of-working.md` and never `git reset --hard` to an old commit.
- **Replit's package firewall** refuses packages with critical advisories at install time (it once refused a Vite
  release). Check advisories before asking to merge a dependency change.
- The Next site's `API_URL` is fixed at build time and must be absolute (some pages fetch on the server).
  `scripts/site-api-url.mjs` works it out; staging needs `STAGING_APP_BASE_URL`.
- The Next site installs with yarn 1 (`npx yarn@1.22.22`), not npm (peer dependency conflicts).

## Data and outside systems

- **A sync must not move its checkpoint past records it failed to apply**, and a record that keeps failing must not
  block everything behind it forever. (The directory sync with Field Guide had both problems.)
- **Writes to Field Guide go through an outbox** with retries and an idempotency key. Field Guide can be asleep or
  busy; a direct write from a request loses the change when it is.
- **Saving after a long pause can overwrite someone else's edit.** Use the record's version (as the facilities toolkit
  does) and refuse a stale save with a clear message, rather than last-write-wins.
- **Email providers reject odd recipient lists**: invitations once failed because the same address was in both cc and
  bcc. Check the provider's response and show a failure, instead of marking something "sent" before it is.
- **Never test with real people's accounts**, even on a development copy: one test run reset real people's development
  passwords. Use made-up `example.org` accounts and the staging demo schools.
- Staging writes nothing to outside systems and emails only its allowlist (`server/staging.ts`). If a staging test
  needs one more host, add it to `STAGING_ALLOW_HOSTS` for that test; never point staging at live Field Guide.

## Working across both branches

- A fix merged to `main` is **not** on `staging` until someone copies it. Staging once lacked two live fixes to
  invitations for days, and a review of staging reported them as missing features. When you fix live, open the staging
  copy at the same time.
- Promoting "all of staging" to live is never the plan. Ports to live are chosen tool by tool.
