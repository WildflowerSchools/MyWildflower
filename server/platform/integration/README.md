# School access in the combined staging rehearsal

Run the leadership test only in the disposable combined database. It uses fictional identities and fixtures, creates both role and vote records, and rolls back. After the two migration sets and before other fixtures, use the loopback database specified at the top of the test and run `node --import tsx server/platform/integration/leadership.test.mjs` with the rehearsal search path of `platform,public`. The test supplies the legacy API search path for the relevant requests.

The application checks for staging and the Field Guide school_access schema. The standalone deployments retain their current authorization. A combined install needs the consent functions and leadership.sql in the same database, and the legacy service needs the explicitly restricted execution privileges for its database role. Missing functions in combined staging must produce an error. Never give a browser or shared integration token the ability to supply an account or a person. For school access, the API uses the signed-in account and its person ID together. Only proposed assignee checks may use a null account.

| Relationship | Review linked Startup Journey and checklist | Act on these workflows |
| --- | --- | --- |
| Current TL or chair with current delegation | Yes | Yes |
| Active startup team member or emerging TL with verified links | Yes | Yes |
| Removed TL with stale local tags or startup team membership | No | No |
| School-approved guide with current school-wide assignment | Yes | No |
| Finance-only support, unapproved or revoked support, staff or admin status alone | No | No |

An independent valid appointment or consent grant is evaluated separately. Rescission or expiry ends chair authority. An approved guide can read through the web and managed connector. The same check applies to workflow lists and direct workflow links. The application checks edits and step assignments separately.

## Before wider use

* Reconcile school and verified person links. Unmatched accounts and workflows with no school or conflicting schools remain unavailable in this rehearsal. Provide a separate path for startup teams before school creation.
* Run the rehearsal with the intended restricted service role. The fixture uses a dedicated read-only legacy role with execute grants on the two journey functions and wf_app for board activity. It checks that the legacy role cannot read the consent ledger and that wf_app cannot call the legacy role function.
* Check file downloads, old directory and dashboard lookups, administrator-only endpoints, background jobs and identity changes independently. These tests cover the shared school check, journey reads, workflow edits, assignee eligibility, connector lists and direct workflow lookups.
* Confirm school bylaws before using the majority threshold. Keep the combined SQL outside automatic standalone migrations.
