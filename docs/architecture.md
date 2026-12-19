# Architecture

One Node.js process (Express) serves everything: three front ends, three groups of server code, and the Claude
connector, on one Postgres database. It is published on Replit as a Reserved VM (`.replit`: `npm run build`, then
`npm run start`, which runs the bundled server `dist/index.js`). In development Replit runs `npm run dev` (the sources
through `tsx`, with Vite).

## Who answers which address

`staging` holds many modules that `main` does not (planning, finance, families and enrollment, staff, filings,
worksheets, the menu, and more). This document describes both; where a file exists only on staging, it says so.

| Path | Served by | Code |
| --- | --- | --- |
| `/` and every path not listed below | the MyWildflower website (Next.js, pages router) | `mywildflower-site/` |
| `/mw/...` | the MyWildflower API (JSON:API, ported from the old Rails app) | `server/mywildflower/api/` |
| `/library-api/...` | the knowledge library ("Wisdom", shown as Library in older text) | `server/wisdom/` (only when `MW_LIBRARY=1`) |
| `/facilities`, `/board` | the platform web app (React + Vite + wouter) | `client/src/facilities`, `client/src/board` |
| `/api/...` | platform routes: facilities, board, feedback, roadmap, and on staging plan, finance, staff, enrollment and the rest | `server/platform/<module>/` |
| `/mcp`, `/oauth`, `/.well-known` | the Claude connector (MCP over HTTP, with OAuth) | `server/platform/mcp/` |
| `/fullapp/...` | an older prototype (families, classrooms, billing) on `shared/schema.ts` | `client/src/pages`, `server/routes/` |

`server/mywildflower/host.ts` (`mountMyWildflower`) mounts the API, starts the Next site inside the same process and
hands it every path that is not one of the host's prefixes (`HOST_PREFIXES` in that file). If you add a top-level path
served by Express, add it there too, or the Next site will answer it.

The `/fullapp` prototype is not part of what teacher leaders use. Leave it alone unless asked; new school-operations
features are built as platform modules instead.

## Start-up

`server/index.ts` opens the port first and answers with a "MyWildflower is starting" page (200 on `/` for the health
check, 503 elsewhere) until everything is ready, then:

1. waits for the database to answer (`databaseAwake`),
2. `registerRoutes` (`server/routes.ts`): sign-in, MyWildflower (API + site), then each platform module's `mountX(app)`,
3. Vite (development) or static files (production),
4. `server/after-start.ts`: slow work that must not hold up start-up (loading the Library's search index).

A full start after a publish takes roughly 30 to 60 seconds. `server/staging-env.ts` must stay the first import; with
`MW_STAGING=1` it and `server/staging.ts` turn the same code into the staging copy (see `docs/staging.md`).

## Sign-in and access

- One sign-in for the whole app (`server/platform/auth.ts`): MyWildflower's email + password or emailed link, which
  opens the shared session; Google sign-in is optional. The Next site and the platform screens share that session.
- **Wildflower staff** are the people on Field Guide's staff list, copied into `platform.program_staff`
  (`server/platform/staffList.ts` on staging, `server/platform/staff.ts` on `main`). **MyWildflower administrators** are a role in the MyWildflower user tables.
- **Platform modules** keep their access rules in Postgres. `server/platform/db.ts`: `asUser(userId, fn)` runs a
  transaction as the restricted `wf_app` role with `app.user_id` set, and row-level security decides what that person
  sees. `asSystem` is for jobs and migrations only. The start fails closed if `wf_app` is missing.
- **The MyWildflower API** checks access in code (`server/mywildflower/api/access.ts`): who may act for a school, whose
  records a person may change.
- **Beta switches**: `platform.feature_flags` and `feature_flag_members` (Admin > Beta access). `requireFeature()`
  guards routes; a switched-off route answers 404.

## The database

One Postgres database per deployment (Replit's), split by schema:

| Schema | Holds | Changed by |
| --- | --- | --- |
| `mywildflower` | users, people, schools, workflows (startup journey, open school checklist), restored from the old Rails database | the API code; structure changes only with care, because it mirrors the old system |
| `platform` | everything built since: facilities, board, plan, finance, staff, enrollment, feedback, roadmap, feature switches, Field Guide links and outboxes | numbered files in `server/platform/sql/` |
| `wisdom` | the knowledge library: items, placements, embeddings, questions, contributions | `server/wisdom/db/migrations/` (run at start when `MW_LIBRARY=1`) |
| `public` | the `/fullapp` prototype's tables (`shared/schema.ts`, Drizzle) | not in active use |

### Platform SQL files

- Named `NNN_short_name.sql`, run in name order. Each runs once, in its own transaction, and is recorded with a hash of
  its text in `platform.platform_sql_files`. **Changing a file that already ran makes it run again**, so every file must
  be safe to run twice, and you should add a new file rather than edit an old one.
- At release they are applied with `npm run db:platform` before publishing (`server/platform/migrate-cli.ts`); a start
  also applies anything still waiting, unless `PLATFORM_SQL_AT_START=check`.
- **Numbers are shared by `main` and `staging`.** `main` holds a subset of staging's files with the same numbers. Take
  the next number above the highest on either branch **and** in any open pull request (see
  [ways of working](ways-of-working.md#sql-file-numbers)).

## Field Guide

Field Guide is a separate Replit app and repository: the system of record for people, schools, school staff roles,
board service, school facts (filings, licensing, enrollment plans), state rules and service providers.

- `server/platform/fieldguide.ts` is the one client for its API. Live uses `FIELD_GUIDE_API_URL` and
  `WFTLS_MYWILDFLOWER_API_TOKEN`. Pass `actingFor` (the person's email) on writes so Field Guide records who
  changed what, and an `idempotencyKey` on anything that may be retried.
- MyWildflower keeps Field Guide's ids beside its own rows. The network directory and school records are read from Field
  Guide and synced (`server/platform/directory/`); changes that must reach Field Guide go through outbox tables and
  background jobs, so a Field Guide outage delays a write instead of losing it.
- Facilities reads the school's current search directly. Only Field Guide stores the search, listing, status and
  selected location. If Field Guide is unavailable, there is no local fallback or queued creation. The existing
  `facilities_projects` table holds one analysis per Field Guide window. It stores the school and window IDs
  and maps comparison slots to candidate IDs. A new candidate reserves a slot on first access. Slots stay
  bound across withdrawal and restoration so a reused name cannot move a negotiation or visit note.
  The API looks up current names and addresses at read time. `storedAnalysis` removes listing fields,
  school facts, role assignments and Planning projections before saving. An imported listing URL is used
  for that lookup only. Documents and private notes can contain addresses as text. They never populate
  the search. Planning stores costs and references and generates the space label when reading them.
  Access follows current school roles and explicit support sharing. Creating an analysis gives no
  continuing access after a teacher leaves. The old email roster is retired.
- Field Guide never calls MyWildflower. When a feature needs a new Field Guide endpoint or collection, that is a PR in
  the Field Guide repository first, merged and published before the MyWildflower PR that uses it.
- MyWildflower staging can use a dedicated Field Guide API with synthetic records. The URL, staging credential
  and database instance ID are checked together. Before each request the client verifies the authenticated
  `/staging` response. The API checks the same ID again on the data request. The deployment has no staff web
  interface. The previous development workspace remains available only without the new staging settings.
  Live Field Guide is blocked, including lookups and reads. See [staging setup](staging.md#field-guide-for-staging).

## Other outside systems

| System | Used for | Where |
| --- | --- | --- |
| SendGrid | all email (`MW_MAIL_FROM`); each email is logged with its delivery status from SendGrid's signed Event Webhook (`POST /api/sendgrid/events`, key in `SENDGRID_EVENT_WEBHOOK_KEY`) | `server/platform/mail.ts`, `server/mywildflower/api/mail.ts`, `server/platform/emaillog/` |
| Replit App Storage, S3 (old files, read only) | uploads, pictures | `server/mywildflower/api/routes/files.ts` |
| OpenAI | Library search embeddings and answers | `server/wisdom/` |
| Google Drive | Library documents; school documents on staging | `server/wisdom/`, `server/platform/docs/` |
| QuickBooks Online, Stripe, Gusto | a school's own finance data, read with the school's own sign-in | `server/platform/finance/` (staging) |
| Transparent Classroom | a school's families and children | `server/platform/tc/` (staging) |

Secrets live in Replit (Secrets, or Shared / Development / Production configuration in `.replit`), never in the repo.

## The Claude connector

`/mcp` is one MCP server for the whole app. Each module adds its tools with `registerConnectorModule`
(`server/platform/mcp/modules.ts`): tools are named with the module's prefix (`facilities_`, `board_`,
`mywildflower_`, `feedback_`, `roadmap_`, `staff_` for Library curation), run as the signed-in person, and must apply the
same access rules as the web routes. Tools that email people or write elsewhere use a preview first and a
`confirmation_key` second (`server/platform/confirm.ts`).

How-to help about the app itself lives in `docs/help/*.md`; the `mywildflower_app_help` tool answers from those files
(`server/mywildflower/help.ts`). When you add or change a screen, update the matching help article. `skills/` holds
Claude skills for teacher leaders that sit on top of the connector.

## Where a new feature goes

- A new school-operations tool: a platform module, `server/platform/<module>/` with `index.ts` exporting
  `mountX(app)` (called from `server/routes.ts`), `service.ts` for the rules (used by both routes and connector tools),
  routes, its own SQL file, a test in `server/platform/tests/`, screens in the Next site under
  `mywildflower-site/pages/school/[schoolId]/...` (or `client/src/<module>` for a stand-alone tool), a help article,
  and connector tools.
- A change to the startup journey, checklist, directory or profiles: `server/mywildflower/api/` and the Next site.
- Anything about people, schools or school facts: read and write Field Guide; store only links and working state here.

## Other documents

- `docs/staging.md`: the staging copy.
- `server/platform/tests/README.md`: the database tests and the order they run in.
- `server/mywildflower/INTEGRATION.md`, `docs/platform/INTEGRATION.md`: how the pieces were first brought into this app
  (history; the steps there are done).
- `docs/wildflower-spec.md`, `docs/spec-decisions.md`: an earlier product spec and decisions on it. Useful background
  for the `/fullapp` data model; not the current plan.
