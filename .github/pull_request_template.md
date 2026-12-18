## What changes

<!-- What a teacher leader or staff member will notice. Plain words. Screenshots for screen changes. -->

## Target

- [ ] `main` (the live app): a live problem, or a tool the owner chose to release
- [ ] `staging`: new work, or a staging problem
- Copy on the other branch: <!-- link the matching PR, or say why none is needed -->
- Merge after: <!-- #N if this builds on another open PR -->

## Release needs

- SQL files added: <!-- e.g. server/platform/sql/049_example.sql, or "none" -->
- By-hand steps (scripts to run, data fixes): <!-- or "none" -->
- Settings or Secrets to add: <!-- names only, never values; or "none" -->
- Changes data people already have: <!-- yes/no, and how -->
- Behind a beta switch: <!-- switch name, or "no" -->

## Tested

- [ ] `npm run check` (0 errors)
- [ ] `npm run build`
- [ ] Database tests run: <!-- which, against a throwaway Postgres -->
- [ ] Built server started and its log checked (server changes)
- [ ] Pages checked in a browser (screen changes)
- [ ] Help articles in `docs/help/` updated (screen changes)

Not tested, and why: <!-- -->
