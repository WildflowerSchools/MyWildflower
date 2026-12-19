# The staging copy

A second deployment of this repository, on a copy of the live data, for changes too large to hide behind a beta
switch (Admin > Beta access). It runs the same code as the live app with `MW_STAGING=1`, which:

- lets only staff sign in: MyWildflower administrators, `@wildflowerschools.org` addresses, and the addresses in
  `STAGING_ALLOWED_EMAILS`. Everyone else is refused, and no sign-in link is emailed to them;
- sends email only to the addresses in `STAGING_ALLOWED_EMAILS`, with `[STAGING]` before the subject. Mail to anyone
  else is dropped and logged;
- sends no writes to outside systems: any request other than GET or HEAD to a host outside its own short list (its
  database, its file storage, Google sign-in tokens, OpenAI) fails with "Not sent: this is the staging copy". So nothing
  is written to Field Guide, Google Drive, Resend or Bloomfire. Reading from them still works. To let one more host
  through for a test, add it to `STAGING_ALLOW_HOSTS`;
- keeps the background jobs off (Library refresh, Field Guide sync). `STAGING_JOBS=1` turns them on;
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

## Field Guide for staging: the Field Guide development workspace

Field Guide has no staging copy of its own. Its development workspace (the Replit App "Field Guide") stands in: its
database is a copy of Field Guide's live data with every outside connection switched off, it follows Field Guide's
`main` on its own, and it keeps two demo schools named exactly like staging's, "Cloudflower Montessori (demo)" (open, MN)
and "Sprout House (demo)" (in its Startup Journey), with the tester who runs the demo data as their teacher leader (Field Guide repo:
`scripts/dev-demo/`). Field Guide never calls MyWildflower, so only staging's settings change:

| Secret | Value |
| --- | --- |
| `FIELD_GUIDE_API_URL` | the workspace's development address, `https://<id>.replit.dev` (the workspace's `REPLIT_DEV_DOMAIN`) |
| `WFTLS_MYWILDFLOWER_API_TOKEN` | the value the Field Guide workspace has under that name |
| `STAGING_JOBS` | `1`: board changes, journey milestones and adopted plans are sent to Field Guide by background jobs |

`*.replit.dev` is already on staging's list of hosts it may write to. The development address answers only while the
Field Guide workspace is running, and only if its preview is public (in the workspace, turn off "Private preview"), so
open the Field Guide workspace before a test. Newly created demo schools and their boards use the two fixed
development IDs in Field Guide's `scripts/dev-demo/mywildflower-demo-schools.sql`. For existing demo schools,
check their directory links before testing. Keep the existing school records and analyses. Running **Demo data**
again replaces the demo schools and their work. Field Guide's development data resets on its next copy from live.

### Facilities checks

Use the development workspace with the shared search API and a tester who is an active Teacher Leader in both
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
2. Use **Start our search** on a disposable school. A second Teacher Leader must reach the same search.
   Add a space. Field Guide gets the listing and status. MyWildflower saves private estimates and references.
3. Change a listing in Field Guide. Refresh MyWildflower and check that the name changes without a second
   listing and that private notes follow the same space. Withdraw the listing, then add another with the
   same name. Confirm there are no notes on the new space. Restoring the original restores its notes.
4. Check that **Try in plan** leaves the location alone. Test the separate planned-site confirmation only on
   a disposable school. This creates a planned location and locks that selection for the current search.
5. Close the window in the development workspace. Old links must refuse edits. The next search must have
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
