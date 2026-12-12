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

## One-time setup (in Replit)

1. **Create the Repl.** Replit > Create App > Import from GitHub > `WildflowerSchools/MyWildflower`.
   Name it `MyWildflower Staging`.
2. **Secrets and configuration.** Under Secrets / Configurations:

   | Name | Value | Scope |
   | --- | --- | --- |
   | `MW_STAGING` | `1` | Shared |
   | `STAGING_ALLOWED_EMAILS` | testers' addresses, comma separated (non-staff testers, and where test email may go) | Shared |
   | `SESSION_SECRET` | a **new** random value of 32+ characters. Never the live one: then no live sign-in works here | Secret |
   | `APP_BASE_URL` | `https://<staging app name>.replit.app` | Production |
   | `EMAIL_LOGIN_PATH` | `/login` | Shared |
   | `MW_LIBRARY` | `1` | Shared |
   | `OPENAI_API_KEY`, `SENDGRID_API_KEY`, `MW_MAIL_FROM` | the same as live | Secret / Shared |
   | `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHARED_DRIVE_ID`, `GOOGLE_IMPERSONATE_EMAIL` | the same as live (reads only) | as live |
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | the same as live (old pictures, read only) | Secret |
   | `MW_STORAGE_BUCKET_ID` | the id of a **new** App Storage bucket, `MyWildflower Staging` | Shared |

   Leave out `FIELD_GUIDE_API_URL` and `WFTLS_MYWILDFLOWER_API_TOKEN` (staging would only read Field Guide anyway; add
   them when a change needs Field Guide reads), the Bloomfire keys, `MW_DEV_ADMIN_PASSWORD` and any `TEST_LOGIN_*`.
3. **Publish once** (Autoscale is enough). The first start creates the empty tables.
4. **Copy the live data in**: see below.
5. **Sign in** at the staging address with your own MyWildflower account. Your live password works, because the copy
   carries it; live sign-ins do not.

## Copying the live data in

In the staging Repl's Shell:

```
node scripts/staging-copy.mjs          # into the staging app's production database
node scripts/staging-copy.mjs --dev    # into the staging Repl's development database
```

It asks for two connection strings (hidden as you type): the **live** app's production database (from the live
Repl's Database pane; only read) and the **staging** app's production database (from this Repl's Database pane;
replaced). Then it asks you to type the staging database's host to confirm. Afterwards restart or republish the
staging app.

It refuses to run without `MW_STAGING=1`, when the two are the same database, when the source is itself a staging
copy, and when the target holds accounts but was not made by this script (the live database pasted in the wrong
box). Sign-in sessions, Claude connector tokens and grants, board sign-in links and unused emailed sign-in links are
not copied. Run it again whenever staging should catch up with live; it replaces everything in staging.

Files: pictures and documents uploaded on the live app since the move to Replit are in the live app's storage bucket,
so staging shows them as missing. Older pictures (on S3) show.

## Trying a change on staging

1. The change is a pull request, as always. Do not merge it yet.
2. In the staging Repl: `git fetch origin <branch> && git checkout -B <branch> FETCH_HEAD`, `npm run build`, publish.
3. Test at the staging address. Database changes run against the copy; if one goes wrong, copy the live data in again.
4. When it is right: merge the pull request, pull and publish the live app as usual, then put staging back on
   `main` (`git checkout main && git pull --ff-only origin main`).

Staging never writes back to the live database. Anything typed into staging stays there and is lost at the next copy.

## Cost

An Autoscale deployment costs little while nobody uses it, plus the staging database's compute and storage. Unpublish
the staging app between rounds of testing to stop both.
