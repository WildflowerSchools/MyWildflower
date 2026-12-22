# The staging copy

A second deployment of this repository, on a copy of the live data, for changes too large to hide behind a beta
switch (Admin > Beta access). It runs the same code as the live app with `MW_STAGING=1`, which:

- lets only staff sign in: MyWildflower administrators, `@wildflowerschools.org` addresses, and the addresses in
  `STAGING_ALLOWED_EMAILS`. Everyone else is refused, and no sign-in link is emailed to them;
- sends email only to the addresses in `STAGING_ALLOWED_EMAILS`, with `[STAGING]` before the subject. Mail to anyone
  else is dropped and logged;
- limits outside writes to a short list of destinations and blocks all calls to live Field Guide
- leaves scheduled writes and Library refresh off unless `STAGING_JOBS=1`. Staff refresh and user actions
  can still trigger requests
- shows a "STAGING COPY" banner at the bottom of every page.

Without `MW_STAGING`, none of this does anything: the live app is unchanged. The code is in `server/staging.ts`.

## Settings: Secrets only

The repository's `.replit` file holds the **live** app's settings (Replit stores Shared, Development and Production
configuration there), and a staging Repl gets that file with every pull. So in the staging Repl:

- put every staging setting under **Secrets**, never under Shared / Development / Production configuration, because a
  `git pull` or `git reset` replaces those with the live app's;
- staging's own address and bucket use their own names (`STAGING_APP_BASE_URL`, `STAGING_STORAGE_BUCKET_ID`). In
  staging mode the app ignores the live `APP_BASE_URL` and `MW_STORAGE_BUCKET_ID` that come with `.replit`.

| Secret | Value |
| --- | --- |
| `MW_STAGING` | `1` |
| `STAGING_ALLOWED_EMAILS` | testers' addresses, comma separated (non-staff testers, and where test email may go) |
| `STAGING_APP_BASE_URL` | `https://mywildflower-staging.replit.app` (the staging app's address; the site build refuses without it) |
| `STAGING_STORAGE_BUCKET_ID` | optional: the id of a new App Storage bucket for staging. Without it, uploads are off in staging |
| `SESSION_SECRET` | a **new** random value of 32+ characters, never the live one |
| `MW_LIBRARY` | `1` |
| `OPENAI_API_KEY`, `SENDGRID_API_KEY` | the same as live |
| `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHARED_DRIVE_ID`, `GOOGLE_IMPERSONATE_EMAIL` | the same as live (staging only reads Drive) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | the same as live (old pictures, read only) |

Leave out the Bloomfire keys, `MW_DEV_ADMIN_PASSWORD` and any `TEST_LOGIN_*`. Never point staging at the live Field
Guide (`wftls.replit.app`); for Field Guide, see the next section. `EMAIL_LOGIN_PATH` and `MW_MAIL_FROM` come with `.replit` and are right as they are.

## Field Guide for staging

Use a separate Field Guide Repl running the staging API with its own database and synthetic records. The API
can run at a dedicated deployment address or a reachable development address. Only the deployment stays
available when the workspace sleeps. Set up the Field Guide side first. No production data, credentials or
connections are needed on that Repl. Do not copy either database or run **Demo data** to switch connections.
That would replace existing work.

### Before connecting MyWildflower

1. Keep `STAGING_JOBS` off. Check pending rows in `board_fg_outbox`, `journey_stage_outbox`,
   `journey_fact_writes`, `plan_fact_writes` and `directory_fg_writes`. Also check unlinked current staff.
   Opening a page or making an edit can trigger a send even with scheduled jobs off. Resolve old destinations
   and any records outside the test fixtures before configuring the new connection. Preserve existing work.
2. Verify the two school IDs below against the local directory, boards and planning links. Check existing
   Facilities window and candidate references separately. The new database has no history from the previous
   workspace. Never match records by name or move an analysis to a new listing.
3. Use the single synthetic teacher leader `teacher@example.org` for both schools. Confirm the staging tester's
   authorized identity maps to that fixture before testing actions. The connection check alone grants no roles.
   Do not send invitations or email to the fixture.
4. Check the Field Guide staff roster. MyWildflower reads `/staff` at startup and hourly even with jobs off.
   Empty or unusable results leave existing access in place. A usable nonempty result replaces the entire
   `program_staff` list, so review its contents in advance. The two school roles do not require Foundation staff access.

| Synthetic school | Field Guide school and board ID |
| --- | --- |
| Cloudflower Montessori (demo) | `d3e30000-0000-4000-8000-0000000000c1` |
| Sprout House (demo) | `d3e30000-0000-4000-8000-0000000000c2` |

### MyWildflower staging Secrets

Set the following together on the staging Repl. Remove the old `WFTLS_MYWILDFLOWER_API_TOKEN` there.
No `STAGING_ALLOW_HOSTS` exception is needed.

| Secret | Value |
| --- | --- |
| `FIELD_GUIDE_API_URL` | Exact HTTPS origin ending in `.replit.app` or `.replit.dev` with no custom port, path, query or credentials |
| `FIELD_GUIDE_REPLIT_ACCESS_TOKEN` | For the private deployment only. In Field Guide Staging open Publishing → Adjust settings → Security → External access tokens. Create a Production token for the published staging URL. Copy token only into this MyWF staging secret. Rotate before expiry. |
| `FIELD_GUIDE_STAGING_ID` | The dedicated Field Guide database UUID from its `FG_STAGING_ID` |
| `FIELD_GUIDE_STAGING_TESTER_EMAIL` | Optional. One current demo teacher leader already in `STAGING_ALLOWED_EMAILS`. Only the two fixtures' Facilities, planning facts and school stage requests use the fictional teacher as actor. Check both assignments first. Leave unset for direct identity tests. |
| `FG_STAGING_MYWILDFLOWER_API_TOKEN` | A new random secret shared only with this test API, at least 32 printable ASCII characters without spaces |
| `STAGING_JOBS` | Leave unset or set to `0` through verification |

With the external token configured, the only allowed origin is `https://field-guide-staging.replit.app`.
Replit receives the external token in Authorization. The staging API checks its independent bearer in
X-Field-Guide-Staging-Authorization. Never log either header or put tokens into URLs.

The client checks `GET /api/integrations/mywildflower/v1/staging` with the staging bearer before each
request. Verify the result has `environment=staging`, the expected `instanceId`, `ready=true` and the
expected deployment commit in `revision`. The client checks revision format. Compare the actual commit
to the intended release separately. Data requests carry `x-field-guide-staging-id`. Redirects, HTML,
incomplete settings and a mismatched database stop the request. The public health page alone cannot verify
the connection.

After publishing, check the new MyWF runtime logs. “Field Guide verified. Empty demo roster”
means both the identity check and the staff read succeeded and current access was preserved.
The client retries the read-only identity check once on a timeout, interrupted connection or
HTTP 502–504. It never replays the operation. A redirect suggests checking the Replit access
token. For 401 or 403 check both tokens and the instance ID. For an identity mismatch, stop
and verify the database before sending any school data. Never paste credentials into logs.

Check both demo schools, their roles, Planning facts and Facilities before enabling any scheduled writes.
Review all pending changes again first. `STAGING_JOBS=1` also enables unrelated jobs, including Library refresh.
To pause every Field Guide call, unset `FIELD_GUIDE_API_URL` and restart the staging deployment.

The previous development connection still works with both new Secrets absent, the development
`WFTLS_MYWILDFLOWER_API_TOKEN` and its HTTPS `.replit.dev` origin. This mode also supports local tests
on loopback. Never use a live token. Run the offline guard tests with
`node --import tsx server/platform/tests/fieldguide-staging.test.ts` and
`node --import tsx server/platform/tests/staging.test.ts`.

### Copying the library to Field Guide Staging

`npx tsx scripts/transfer-staging-library.ts` shows how many library rows would be copied, and changes nothing. With
`--install` it sends them to Field Guide Staging. It only reads this database, and runs only in the staging workspace.
It takes published resources, where they sit on the map and the kinds of material. It leaves out people, drafts,
questions, searches, ratings, version history, settings and who edited what. The other side takes one copy: the same copy
again changes nothing, and a different one is refused.

### Facilities checks

Use the verified test copy with the shared search API and a tester who is an active Teacher Leader in both
apps. Check the exact school link, including the unique `mywildflower.schools.fg_school_id`. A board link alone
does not grant access. Staging refuses even reads from the public Field Guide host for this feature.

Apply Facilities migrations 056–058 in order through the usual platform migration process. The staging
flag, exact staging origin and copy marker must be in place. No new settings are required.

- 056 requires a verified Field Guide search for every new analysis.
- 057 retires the old staging examples, empty roster and unused name field. A changed inventory stops
  the cleanup. Check the records before proceeding. Never reset the database to fix an inventory mismatch.
- 058 fills missing directory links for the two existing demo fixtures only. Verify each active school
  has the expected Field Guide demo ID and the same Teacher Leader can open **Our search**. A conflicting
  school, assigned ID or missing demo board leaves the link unchanged. Inspect those cases individually.
  Keep the existing plans, school records and role assignments.

Before any live release, review older workbooks separately. Never publish a practice property or match
an address by name. No production transfer or cleanup is part of this staging change.

1. Open **Facilities** in each demo. With no open search, cancel the lease prompt and verify that neither
   database gained a search. A failed connection must never create a local search.
2. Use **Start our search** on a disposable fixture. If testing a second Teacher Leader, first set up a second
   synthetic identity with a current role in both apps. Both must reach the same search.
   Add a space. Field Guide gets the listing and status. MyWildflower saves private estimates and references.
3. Change a listing through the test API. Refresh MyWildflower and check that the name changes without a second
   listing and that private notes follow the same space. Withdraw the listing, then add another with the
   same name. Confirm there are no notes on the new space. Restoring the original restores its notes.
4. Check that **Try in plan** leaves the location alone. Test the separate planned-site confirmation only on
   a disposable school. This creates a planned location and locks that selection for the current search.
5. With a test fixture whose search window has closed, old links must refuse edits. The next search must have
   a separate analysis. Confirm the old costs can still be removed from the working plan.

## One-time setup (in Replit)

1. **Create the Repl** from `WildflowerSchools/MyWildflower` (done: `MyWildflower Staging`).
2. **Bring it up to date with GitHub**: in the Shell, `git fetch origin main && git reset --hard origin/main`.
3. **Add the Secrets** above.
4. **Copy the live data into staging's development database**: in the Shell, `node scripts/staging-copy.mjs --dev`.
   It asks for the live app's production database address (see below) and only reads from it.
5. **Republish** the staging app. Replit creates the production database from the development data the first time
   (if it asks, turn on "Create production database" and "Set up your production database with your current
   development data"). Autoscale is enough.
6. **Sign in** at the staging address with your own MyWildflower account. Your live password works, because the copy
   carries it; live sign-ins do not.

## Copying the live data in again

Same as steps 4 and 5: `node scripts/staging-copy.mjs --dev`, then republish with "Set up your production database with
your current development data" on (it replaces staging's production data). Or, once staging has a production
database, copy straight into it: `node scripts/staging-copy.mjs` and paste that database's address when asked.

The live app's production database address: in the **live** Repl, Publishing > Adjust settings > Secrets > `DATABASE_URL`
(or the Database pane's production connection details). Copy it, do not change anything there.

The script refuses to run without `MW_STAGING=1`, when the two are the same database, when the source is itself a
staging copy, and when the target holds accounts but was not made by this script (the live database pasted in the
wrong box). It asks you to type the target's host before changing anything. Sign-in sessions, Claude connector tokens
and grants, board sign-in links and unused emailed sign-in links are not copied.

Files: pictures and documents uploaded on the live app since the move to Replit are in the live app's storage bucket,
so staging shows them as missing. Older pictures (on S3) show.

## The `staging` branch

Big changes are merged into the `staging` branch, not into `main`. The staging Repl runs `staging`, and the live app
keeps running `main`. Nothing reaches the live app until `staging` is merged into `main`.

## Trying a change on staging

1. The change is a pull request into `staging`. Several can be open at once, each from its own branch.
2. To try one before it is merged, in the staging Repl: `git fetch origin <branch> && git checkout -B <branch> FETCH_HEAD`,
   `npm run build`, publish. Checking out a branch replaces `.replit` with the repository's, which is fine: staging's
   settings are Secrets.
3. Test at the staging address. Database changes run against the copy; if one goes wrong, copy the live data in again.
4. When it is right, merge the pull request into `staging` with a merge commit (pull requests stacked on it stay
   clean). Then put the staging Repl back on `staging` (`git fetch origin staging && git checkout -B staging
   origin/staging`), `npm run build`, and publish.
5. To release to the live app, merge `staging` into `main` in a pull request, then pull and publish the live app as
   usual. Settings the live app needs for the release go in that pull request's description.

Staging never writes back to the live database. Anything typed into staging stays there and is lost at the next copy.

## Cost

An Autoscale deployment costs little while nobody uses it, plus the staging database's compute and storage. Unpublish
the staging app between rounds of testing to stop both.
