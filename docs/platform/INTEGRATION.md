# Integrating the platform base and the Facilities Toolkit

This branch (`claude/facilities-platform`) adds the base that WildflowerOS modules sit on, with the Facilities Toolkit as the first module. It is written to drop into the existing Replit app without changing what is already there. Work in the development copy. Do not publish.

## What the branch adds

| Path | What it is |
|---|---|
| `shared/facilities/model.ts`, `calc.ts`, `content.ts`, `changes.ts` | The toolkit: data shape, Amy Gips's formulas (tested against her sheet, `calc.test.ts`), her text, and the rules for changing a project. Used by the server **and** the browser. |
| `server/platform/sql/001_platform.sql` | Tables, Postgres row-level security and triggers. Idempotent; applied at startup. Adds tables only. |
| `server/platform/db.ts` | `asUser(userId, fn)`: every per-person query runs as the restricted `wf_app` role, so Postgres enforces who sees what. |
| `server/platform/auth.ts` | Google sign-in for any Google account. Replaces `server/replitAuth.ts` with the same exports and the same `req.user` shape (`dbUserId`, `claims.email`). |
| `server/platform/facilities/service.ts`, `routes.ts` | The toolkit's operations, and REST routes under `/api/facilities`. |
| `server/platform/mcp/*` | The Claude connector: OAuth at the root, consent pages at `/oauth`, MCP at `/mcp`. Its tools call the same service. |
| `server/platform/index.ts` | `setupPlatform(app)`: migrate, mount the connector and routes. |
| `client/src/facilities/*` | The web app: sign-in page, project list, all 11 toolkit steps, sharing, history. |
| `skills/facilities-toolkit/SKILL.md` | The Claude skill for working through the toolkit. |

## Steps

1. **Bring in the files without touching anything else.** The Replit's `origin` token has expired, so fetch the public repo by URL:
   ```
   git fetch https://github.com/matthewlkramer/wildflowerOS.git claude/facilities-platform
   git checkout FETCH_HEAD -- shared/facilities server/platform client/src/facilities skills docs/platform
   ```
   Never reset or merge the stale GitHub `main` into this app.

2. **Dependencies.**
   ```
   npm install zod@^3.25.76
   npm install @modelcontextprotocol/sdk@1.32.2 google-auth-library@^10.4.0 express-rate-limit@^8
   npm dedupe && npm ls zod
   ```
   `npm ls zod` must show a single 3.25.x. If the SDK gets its own zod 4, `tsc` slows to minutes on `server/platform/mcp/tools.ts`.

3. **Keep drizzle away from the platform tables.** In `drizzle.config.ts` add `schemaFilter: ["public"]` and `tablesFilter: ["!facilities_*", "!platform_*"]` (other modules keep their own Postgres schemas, such as `mywildflower`). Without it, `npm run db:push` would offer to drop them. Never run `db:push` with `--force`. The platform tables, policies and `wf_*` functions live in their own Postgres schema, `platform`, because Replit's publish step diffs only `public` and cannot carry the `wf_app` role or custom functions to production. `migratePlatform()` creates them at startup in each database (and moves any copies an older build left in `public`).

4. **Swap sign-in.** Everywhere the server imports `./replitAuth` (start with `server/routes.ts`), import from `./platform/auth` instead. The exports are the same: `setupAuth`, `isAuthenticated`, `getSession`. Leave `server/replitAuth.ts` in place, unused, for now.
   Check `storage.upsertUser` and `storage.updateUser` in `server/storage.ts`: `upsertGoogleUser` calls `upsertUser({ email, firstName, lastName, profileImageUrl })` with no `id`, expecting the database default to make one. If `upsertUser` requires an id, give it `crypto.randomUUID()` there.

5. **Mount the platform** in `registerRoutes`, right after `await setupAuth(app)`:
   ```ts
   import { setupPlatform } from "./platform";
   await setupPlatform(app);
   ```
   It must run before Vite's catch-all and before `serveStatic`. `migratePlatform()` stops startup if the database role cannot be created; that is deliberate.

   **Database changes before a publish.** The platform's SQL files (`server/platform/sql`) are tracked one by one in `platform.platform_sql_files`; a file runs only when it is new or its text changed. Before publishing code that adds or changes a SQL file, run them on purpose from the workspace shell, so the new server starts with nothing to do:
   ```bash
   DATABASE_URL="$PROD_DATABASE_URL" npm run db:platform -- --check   # lists what is waiting, changes nothing
   DATABASE_URL="$PROD_DATABASE_URL" npm run db:platform              # runs them, one file per transaction
   ```
   A start still runs whatever is waiting, as a fallback. Set the Secret `PLATFORM_SQL_AT_START=check` to turn that off: the start then refuses (facilities and the connector answer 503) and logs which files are waiting until the command above has run.

6. **Front end routes** in `client/src/App.tsx` (the app is published at mywildflower.replit.app):
   - `/`: the WildflowerOS splash page (`Landing`) for everyone; signed in, it links to the Dashboard. `/fullapp` shows the same page, for old links.
   - `/facilities`: signed out, `SignInPage` from `client/src/facilities/pages.tsx`; signed in, `ProjectsPage`. `/facilities/:id`: `ProjectPage`; signed out it shows `SignInPage`, which returns to the page after sign-in.
   - The Dashboard is at `/dashboard`; in-app "home" links point there.
   - Keep `/accept-invitation` public and keep every other existing route as it is.
   The facilities pages use plain Tailwind and need nothing from shadcn. They run in light mode; don't apply the app's mobile dark-mode toggle to `/facilities` or `/oauth`.

7. **Secrets and sign-in.** One sign-in for the whole app: the email sign-in (MyWildflower's password or emailed link) checks the person, then calls `signIn(req, { provider: "email", subject, email, emailVerified: true, givenName, familyName })` from `server/platform/auth.ts`, which creates the shared session every module reads. Set `EMAIL_LOGIN_PATH` (for example `/login`) once that page exists; `/api/login` and the facilities sign-in page then send people there. Google sign-in stays off unless `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. Development: `DEV_LOGIN_ENABLED=1` turns on a test sign-in by email (refused in production). Both: `APP_BASE_URL` (the dev URL in development, `https://mywildflower.replit.app` in production). `SESSION_SECRET` is already set.

## Rules for any change after this

- **No toolkit numbers in components.** Every number and result comes from `computeAll` in `shared/facilities/calc.ts`. If something is wrong, fix `calc.ts` and its test, not the screen.
- **No permission checks in app code as the only guard.** Who can see and change a project is decided by Postgres (`001_platform.sql`). Add new access rules there.
  One exception for now: MyWildflower's school data (directory schools, school relationships, partner invitations, checklists and the startup journey) is checked by a single server function, `server/mywildflower/api/access.ts` ("may act for this school"). Every route that reads or changes that data calls it. The plan is to back it with Postgres row security like the modules here; until then, a new MyWildflower route must call it too.
- **One definition of Wildflower staff.** Staff are the people on Field Guide's staff list (an active row in its central service table), copied into `platform.program_staff` at startup and every hour by `server/platform/staff.ts`. `wf_is_staff()`, `wf_is_program_staff()` (`038_staff_list.sql`), the Library's Staff tab, the Claude connector and MyWildflower's school check all read that list. Neither an email domain nor a Google hosted domain makes anyone staff. A failed or empty answer from Field Guide keeps the current list.
- **One path for changes.** The browser, the REST routes and Claude's tools all change a project with `applyChanges` and `service.updateProject`.
- **Claude may change things only after a yes; email goes through preview and send.** Every connector tool that emails other people (inviting a school or a board member, sharing a letter of intent) uses `previewThenSend` in `server/platform/confirm.ts`: called without a `confirmation_key` it sends nothing and answers exactly who gets what, with a key good for 10 minutes and bound to the person, the record, its current version and a hash of the preview (`039_connector_confirmations.sql`); called with the key it is refused if the key is missing, expired, used, someone else's, or the record or preview changed. The web app's own buttons don't use keys.
- **The board decides in the app.** Approving minutes, adopting a resolution, casting votes and recording motions and outcomes are refused unless the action comes from the web app (`notThroughClaude` in `server/platform/board/service.ts`). No connector tool does them.
- **Staff and administrator tools.** The Library's `staff_*` tools appear on the app's connector only for people on the staff list (above), and each call checks again; the org-wide `wisdom-curation` skill covers that work (questions queue, gaps, reviews, stewards, contributions, moving a resource), so there is no separate skill here. The `mywildflower_admin_*` tools (beta features, inviting a school, starting a checklist, the directory sync) refuse anyone who is not a MyWildflower administrator (`users.is_admin`). Checklist and journey definitions are changed only in the web app.
- **Stage gates.** Finishing a Startup Journey milestone that gates a stage (`server/mywildflower/api/workflow/stage-gates.ts`, matched by title) queues `POST /schools/:id/stage` to Field Guide in `platform.journey_stage_outbox` (`040_journey_stage_outbox.sql`) with a request key per milestone; `server/platform/journey/stage.ts` sends it, retries with backoff, and records Field Guide's answer, including `moved: false` with what is missing. A failure never blocks completing the step.
- **New modules** add their own `server/platform/<module>/` (service, routes), tools in `server/platform/mcp/tools.ts`, tables and policies in a new numbered SQL file, and a skill under `skills/`.

## How to check it

- `npx tsx shared/facilities/calc.test.ts` prints `ALL CHECKS PASS`.
- Sign in with the dev sign-in as `a@school-one.org`, make a project with "Try it with sample data", change a number and reload: it is kept. Space 1's screen result is "Visit".
- Sign in as `b@school-two.org`: the project is not listed, and `/api/facilities/projects/<id>` answers 404.
- Back as the first person, share the project with `b@school-two.org` as editor: the second person can now edit but cannot share with Wildflower.
- `/fullapp` shows the old splash page. `/mcp` answers 401 with a `WWW-Authenticate` header naming `/.well-known/oauth-protected-resource/mcp`.
