# Bringing MyWildflower into the WildflowerOS Repl

For the Replit Agent run that integrates it. Nothing here changes `/facilities`, `/fullapp`,
`/api`, `/mcp`, `/oauth` or `/.well-known`. Do not publish; the owner publishes.

## What goes where

| From | To in the Repl |
| --- | --- |
| `ts-api/src/**` (wildflower-platform, branch `claude/ts-api-rebuild`) | `server/mywildflower/api/**` |
| `ts-api/host/wildfloweros/mywildflower.ts` | `server/mywildflower/host.ts` |
| wildflower-journey-ui, branch `claude/replit-site` (whole repo, without `cypress/`, `stories/`, `docs/`) | `mywildflower-site/**` |

## Steps

1. Packages at the root: `npm i pg bcryptjs jsonwebtoken qs @aws-sdk/client-s3 @replit/object-storage sharp`
   and `npm i -D @types/pg @types/jsonwebtoken @types/qs`. Keep the existing `overrides`.
2. Site packages, in their own folder so the two React setups stay apart:
   `cd mywildflower-site && yarn install --frozen-lockfile`.
   Add to the root `package.json` scripts:
   - `"postinstall": "cd mywildflower-site && yarn install --frozen-lockfile --production=false"`
   - `"build:site": "cd mywildflower-site && API_URL=${APP_BASE_URL:-https://mywildflower.replit.app}/mw APP_ENV=replit npx next build"`
   - `"build"`: append ` && npm run build:site`.
   In the dev workspace, build the site once with the workspace address instead:
   `cd mywildflower-site && API_URL=https://$REPLIT_DEV_DOMAIN/mw APP_ENV=replit npx next build`.
   (The API address is fixed into the site when it is built, because some pages fetch on the server.)
3. In `server/routes.ts`, right after `await setupAuth(app)`:
   `await (await import("./mywildflower/host")).mountMyWildflower(app);`
   It must come before the Vite / static catch-all. If the schema `mywildflower` is missing from
   the database (production today), it logs one line and mounts nothing.
4. `tsconfig.json`: add `mywildflower-site` and `server/mywildflower/api` to `exclude` (the API is
   written against Express 5 types; it runs on the Repl's Express 4).
5. Create an App Storage bucket for the Repl and set `MW_STORAGE_BUCKET_ID` to its id (without it
   the storage client is never created and uploads are off). New uploads are written under
   `mywildflower/`. Check `@replit/object-storage`'s current `downloadAsBytes` / `uploadFromBytes`
   result shapes against `replitStorage()` in `host.ts` and adjust that function only.
6. Secrets and settings (values are entered by the owner, never printed):
   `EMAIL_LOGIN_PATH=/login`, `APP_BASE_URL` (the public address, no trailing slash). Already there:
   `DATABASE_URL`, `SESSION_SECRET`, `SENDGRID_API_KEY`, `AWS_ACCESS_KEY_ID`,
   `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET`, `AWS_REGION`. Optional: `MW_MAIL_FROM`,
   `MW_SCHOOL_YEAR_START` (e.g. `2026`).

## Checks (report counts and status codes only, never names or emails)

- App starts; log shows `[mw] MyWildflower mounted`.
- `GET /mw/v1/people` without a token answers 401; `GET /login` answers 200 with the MyWildflower
  sign-in page; `GET /facilities` still answers as before; `GET /es/login` answers 200.
- If the pool fails with "unsupported startup parameter: options" (a pooled database address),
  stop and report it; do not work around it.
- `/api/auth/config` reports `emailLogin: "/login"`.

## Known limits

- The host's global `express.json()` (100 kB) runs before the API's own parser. MyWildflower's
  requests are far smaller.
- Emails use SendGrid with the sender in `MW_MAIL_FROM` (default `admin@wildflowerschools.org`),
  which must be a verified sender in the SendGrid account.

## Who may act for a school

`api/access.ts` holds one check, used by every route that changes a school, its school relationships or partner
invitations, by every step action (complete, uncomplete, reorder, choose an option, assign, unassign, add a step) and by
every read of a checklist or startup journey (and by the connector's lookups). A person may act for a school when they
are a current Teacher Leader or Emerging Teacher Leader there, an active member of its startup team or that team's ops
guide or regional growth lead, a MyWildflower administrator, or Wildflower staff. Anyone else gets 403 with
`{ "error": ... }`. A person given a step must also be someone who may act for that school.

For now this is a single server check, not Postgres row security as in `server/platform`; that is the plan for later.

Wildflower staff come from the host (`isStaff` in the options): the host checks the address against the staff list
that `server/platform/staffList.ts` copies from Field Guide (`GET /api/integrations/mywildflower/v1/staff`) at startup and
every hour. Only an administrator may change a person's address to one on that list.

## Milestones that wait on earlier ones

Completing a step, or choosing an option on a decision step, is refused with 409 while the step's milestone waits on
earlier milestones that are not finished. The answer names them (`waiting_on`). This is the same data the "up next"
status comes from. Taking a completion back is not affected, and steps completed before this rule stay as they are.

## Changes through the Claude connector

The connector's MyWildflower tools (`host.ts`, `registerConnectorTools`) can change things as the signed-in person. Each
calls the same function as the REST route, so the rules above apply unchanged:

- step changes (complete, uncomplete, choose an option, assign, unassign) and adding a team's own step go through
  `api/workflow/service.ts` (`runStepAction`, `addStep`), which `routes/workflow.ts` also uses. Completing a step that is
  already done, or choosing the option already chosen, changes nothing; choosing a different option once a decision is
  made is refused with 409 (the site does not offer it either).
- a person's own profile and a school's profile go through `api/directory.ts` (`updatePersonAs`, `updateSchoolAs`),
  which `routes/writes.ts` also uses; the school's public contact details (website, phone, email, Facebook, Instagram,
  Spanish About text) can now be set there too, and go on to Field Guide like the rest.
- `mywildflower_next_steps` (`api/connector-actions.ts`) lists only milestones for which `waitingOn` (the check that
  refuses completion) is empty.
- demographics and home address (`platform/directory/own.ts`), qualifications (`platform/directory/qualifications.ts`)
  and the school's staff team (`platform/directory/team.ts`) are kept in Field Guide; the REST routes for the first two
  are under `/api/directory/`. Field Guide checks again who may change them.
