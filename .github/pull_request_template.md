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

## Access, data and recovery

For each affected area, include the evidence or explain why it does not apply. Keep real records and credentials out of the PR.

- [ ] Test server-side permissions using fictional records. Verify school membership, cross-school denial, network membership and public versus private Library content.
- [ ] For each new integration, record its owner, purpose, minimum scopes, data categories, retention, revocation steps and review date in the private inventory.
- [ ] For AI features, verify the approved provider and training settings. Minimize prompt data. Test that results and logs exclude unauthorized records, secrets and sensitive fields. Treat retrieved content as untrusted.
- [ ] For persistent changes, identify the backup, latest successful restore check, rollback procedure and any records requiring manual reconciliation.
- [ ] Record independent review for sensitive changes and any remaining release steps. A passing build alone does not authorize deployment.
