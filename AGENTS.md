# Working on MyWildflower: start here

This file is for anyone, person or AI agent, who changes this repository. Read it before your first change. It points to
the longer documents:

- [docs/architecture.md](docs/architecture.md): what runs where, the parts of the code, the data homes.
- [docs/ways-of-working.md](docs/ways-of-working.md): branches, pull requests, releases, and how several agents work
  side by side without stepping on each other.
- [docs/lessons.md](docs/lessons.md): things that went wrong once and how to avoid them.
- [docs/staging.md](docs/staging.md): the staging copy and its settings.
- [server/platform/tests/README.md](server/platform/tests/README.md): the tests and how to run them.

## What this app is

MyWildflower is the web app (and Claude connector) that teacher leaders of Wildflower schools use to start and run
their schools, and that Wildflower Foundation staff use to support them. Wildflower schools are small, teacher-led
Montessori schools; there is no central school administration, so the app has to carry a lot of know-how.

It runs on Replit:

| | Address | Branch | Who uses it |
| --- | --- | --- | --- |
| Live | `mywildflower.replit.app` | `main` | teacher leaders and Foundation staff, every day |
| Staging | `mywildflower-staging.replit.app` | `staging` | staff testers only, on a copy of the live data |

It replaced an older Rails / Next.js system that ran on Render, Heroku and Vercel. Moving everything onto this one
Replit app, so it is easier to maintain, is a top priority.

## Objectives

1. **The live app keeps doing what the old system did**: the network directory, the startup journey, the open school
   checklist, profiles, the school team, sign-in and invitations. Live teacher leaders depend on it, so stability beats
   new features on `main`.
2. **New tools reach live only in narrow, switched-off form.** On live today: the knowledge library ("Wisdom"), the
   facilities toolkit, the board tool, and the directory and school records read from Field Guide. New tools are hidden
   behind beta switches (Admin > Beta access) until the owner turns them on for people.
3. **Most new work goes to staging first**: planning and budgets, finance connections, families and enrollment,
   filings, staff and roles, month-end and the rest of the "operating years" tools. Nothing moves from `staging` to
   `main` without the owner choosing it; much of staging is not ready for live, so never promote all of `staging`.
4. **Field Guide is the database for people and schools.** Field Guide (`wftls.replit.app`, a separate app and repo)
   is Wildflower's system of record for people, schools, school staff roles, board service and school facts.
   MyWildflower reads and writes them through Field Guide's API and keeps Field Guide's ids beside its own rows. Do not
   build a second copy of that data here, and do not add new school status options (leaving the network is a
   membership matter in Field Guide).
5. **Integrate, don't replace.** Schools keep QuickBooks Online, Transparent Classroom and Stripe; the app connects to
   them.
6. **Claude-native.** Everything a teacher leader can do in the app should be doable through the Claude connector
   (`/mcp`), with the same access rules, and the app's own know-how lives in `docs/help/` and `skills/`.

## Rules that are never broken

1. **Every change is a pull request.** Never push to `main` or `staging`, and never edit the Replit app's files
   directly; Replit pulls from GitHub.
2. **Only the owner says merge or publish.** Open the PR, test it, and ask. Approval for one PR or one publish is not a
   standing approval for the next.
3. **Pick the target branch by where the problem is.** A problem on the live app is fixed by a PR to `main`; a problem
   on staging, or new work, by a PR to `staging`. When a fix is needed on both, open two PRs (see
   [ways of working](docs/ways-of-working.md#a-change-that-both-branches-need)): `main` is never merged into `staging`
   wholesale.
4. **Say what a release needs before asking to publish**: any new SQL file, any by-hand step (a script to run, a
   setting or Secret to add), and whether it changes data people already have. The PR template asks for this.
5. **This repository is public.** No secrets, tokens, database addresses, personal email addresses or private details
   about people or schools in code, commits, PRs, comments or test data. Test fixtures use made-up people and
   `example.org` or role addresses. Don't name internal chat channels or who asked for a change.
6. **Database changes are additive and safe to run twice.** Platform SQL files run at start-up and must be idempotent
   (`CREATE ... IF NOT EXISTS`, guarded `ALTER`s). Never drop or rewrite live data in a migration without the owner's
   explicit OK. Never run `npm run db:push` (drizzle-kit push) against the live or staging database.
7. **Access rules live in the database and the services, not the screens.** Per-person queries go through
   `asUser()` (row-level security as the restricted `wf_app` role); every connector tool applies the same checks as
   the web route it mirrors.
8. **Anything that emails people or writes to another system asks first.** In the app this is the two-step
   preview-then-confirm pattern; in your own work it means you never send email, post to chat, or write to Field Guide,
   QuickBooks or another outside system on the owner's behalf without their go.

## Quick reference

```sh
npm ci                      # install (Node 20); the Next site installs itself with yarn 1 during the build
npm run check               # TypeScript, must be 0 errors
npm run build               # Vite client + server bundle (dist/index.js) + Next site; CI runs this
npx tsx server/tests/no-duplicates.test.ts   # one of the tests that need no database (see .github/workflows/ci.yml)
DATABASE_URL=postgres://... npx tsx server/platform/tests/<name>.test.ts   # database tests, throwaway Postgres only
npm run db:platform         # apply waiting platform SQL files to the database in DATABASE_URL (release step)
```

CI (`.github/workflows/ci.yml`) runs the type check, the no-database tests and the full build on every PR into `main`
or `staging`. Database tests are run by hand; say in the PR which ones you ran.

Users report problems with the in-app **App feedback** button. Those reports land in the app's feedback queue
(Admin > Feedback, and the `feedback_*` connector tools), which is the first place to look for what is broken.
