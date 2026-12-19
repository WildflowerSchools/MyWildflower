# Ways of working

How changes get from an idea to the live app, and how several people and agents work on this repository at once.

## Roles

- **The owner** decides what gets built, approves every merge and every publish, and is the only one who can say
  "implement", "merge" or "go live". Others (program staff, testers) may help shape a plan or report problems; that is
  input, not approval.
- **Builders** (people or AI agents) write the code as pull requests, test them, and ask for a merge. A builder does
  not merge its own pull request or publish unless the owner has said so for that pull request or that publish.
- **Replit Agent** is not a builder here. Use it only when asked, for work that has to happen inside the Repl: pulling
  from GitHub, building, running a script, reading logs or the database read-only. Never let it write or change code in
  the Repl; code changes come from GitHub.

## The flow of one change

1. **Find the target.** A problem on the live app: branch from `main`, PR into `main`. A problem on staging, or new
   work: branch from `staging`, PR into `staging`. If you are not sure whether something belongs on live, it goes to
   staging.
2. **Check for overlap** before you start: read the open pull requests
   (`gh api 'repos/WildflowerSchools/MyWildflower/pulls?state=open&per_page=100'`) and the files they touch. If another
   open PR changes the same area, build on its branch and say "merge after #N" in your description, or wait.
3. **Branch** with a name that says what it is (`<you>/<topic>`, and `<you>/<topic>-staging` for a staging copy).
4. **Build it small.** One concern per PR. Don't reformat or reorganise files you are not otherwise changing,
   especially the shared ones (see [hot spots](#shared-files-hot-spots)).
5. **Test** (see [testing](#testing)), and keep `npm run check` at 0 errors.
6. **Open the PR** using the template: what changes for users, the target and why, SQL files, by-hand steps, settings,
   tests run, screenshots for screen changes. Mark anything you could not test.
7. **Ask for the merge.** The owner says merge. `main` is merged with squash; `staging` with a merge commit (so PRs
   stacked on it stay clean).
8. **Sync Replit after every merge.** Have the person handling the release sync the matching Repl to its
   GitHub branch and verify the merged PR is included, even when publishing will happen later. For an open
   PR, keep its work on the review branch. Do not switch the shared Repl to unmerged code.
9. **Publish** (below), again only on the owner's word.

## A change that both branches need

`main` and `staging` have different histories (`staging` holds many tools that are not on live), and `main` is never
merged into `staging` wholesale, nor `staging` into `main`. So a fix both need is two pull requests: the one into
`main`, and a copy into `staging` (cherry-pick it onto a branch from `staging`, fix conflicts, name it `...-staging`,
and link the two PRs to each other). Releasing a staging tool to live is a selective port: a PR into `main` that
carries only that tool's files and SQL, chosen by the owner.

## SQL file numbers

Platform SQL files (`server/platform/sql/NNN_*.sql`) share one number sequence across both branches. Before you add one:

```sh
git fetch origin main staging
git ls-tree --name-only origin/main server/platform/sql/ ; git ls-tree --name-only origin/staging server/platform/sql/
# and the SQL files in open PRs:
gh api 'repos/WildflowerSchools/MyWildflower/pulls?state=open&per_page=100' --jq '.[].number' |
  xargs -I{} gh api 'repos/WildflowerSchools/MyWildflower/pulls/{}/files?per_page=100' --jq '.[].filename' | grep platform/sql
```

Take the next number above all of them. If another PR merges first with your number, renumber yours before it merges.
A port of a staging file to `main` keeps its staging number and its exact text (the hash is what marks it as run).
Every file must be safe to run twice. Say in the PR which SQL files it adds.

## Shared files (hot spots)

Several agents touch these; change them by adding lines, not by rewriting, and expect merge conflicts:

- `server/routes.ts` (module mounts), `server/mywildflower/host.ts` (`HOST_PREFIXES`, connector instructions)
- `server/platform/mcp/*` (connector tools and instructions), `server/platform/menu/` (staging)
- `mywildflower-site/components/` layout and navigation, `client/src/App.tsx` routes
- `docs/help/` (and its `README.md` index), `package.json` and both lock files
- `server/platform/sql/` (numbers, above)

## Testing

- `npm run check` (0 errors) and `npm run build` (both front ends and the server must build). CI runs both.
- The tests that need no database (listed in `.github/workflows/ci.yml`).
- The database tests in `server/platform/tests/` against a **throwaway** Postgres, never the app's database. Some build
  on stub tables made by others; run `support`, `calendar` and `menu` first. See that folder's README.
- Changes to the server: also run the **built** server (`npm run build && PORT=5055 NODE_ENV=production node
  dist/index.js`) and check its log. The bundle behaves differently from `tsx` in some ways (see `docs/lessons.md`).
- Screens: load the pages you changed in a browser and include screenshots. On staging, test with the demo schools
  (Admin > Demo data), never with real teacher leaders' accounts.
- New or upgraded packages: Replit refuses packages with critical security advisories at install time, so check
  `npm audit` (and `npx yarn@1.22.22 audit` in `mywildflower-site/`) before asking to merge.

## Releasing

Only on the owner's word, by the one agent or person who is releasing that app at the time (two pulls or publishes at
once ship the wrong code). Other builders say in their PR, or tell the releaser, that it has merged.

1. In the Repl's Shell, bring it to the branch without losing Replit's own checkpoint commits:
   ```sh
   git fetch origin main                     # staging Repl: staging
   BASE=$(git merge-base HEAD origin/main)
   git diff --stat $BASE HEAD                # must hold nothing that matters (Replit checkpoints only)
   git reset $BASE && git pull --ff-only origin main
   ```
   Never `git reset --hard` to an old commit or push from the Repl. Check the working tree first and preserve
   any local edits. Verify each expected merge commit is an ancestor of the GitHub target and the workspace.
   Compare the tracked files against that target. Replit checkpoint commits can have different hashes with
   identical files. Report any missing PR or differing files before publishing.
2. `npm run build`, then start the built server once and check its log.
3. If the release adds platform SQL: `npm run db:platform` against the production database before publishing.
4. Any by-hand step the PR names (a Secret, a script such as `scripts/wisdom-copy.mjs`, a data fix): do it now, as the
   PR describes.
5. Publish. Wait for the deployment to finish starting. Check the actual published page or workflow for a
   distinctive change from each included PR. For a database change, also verify its expected result.
6. Tell the owner which PRs are merged, synced and verified on the published site. Include the release commit
   and call out any checks that are still pending.

Staging follows the same steps on its own Repl and the `staging` branch (`docs/staging.md`).

## Writing it down

- The pull request description is the hand-off: someone else must be able to release it from that alone.
- If your change alters how the app is built, run or released, or one of the rules above, update these documents in the
  same pull request.
- Keep the user help (`docs/help/`) in step with the screens.
- Decisions that are only about one feature go in that module's README or in a comment beside the code that enforces
  them, with the reason.
