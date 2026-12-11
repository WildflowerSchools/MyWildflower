These run against a real Postgres (not the app's database), as a non-superuser that owns the database,
like Neon's owner role. Seed a `users` table with tl1@school.org, tl2@other.org and
staff.member@wildflowerschools.org, plus matching `platform_identities` rows (the staff member's with hosted_domain
wildflowerschools.org), then: `DATABASE_URL=... npx tsx server/platform/tests/service.test.ts` and
`connector.test.ts`.

`testlogin.test.ts`, `retry.test.ts` and `modules.test.ts` run the same way. They cover the temporary
test sign-in (off whenever real sign-in is configured), the startup retry when the database is not
reachable yet, and connector tools added by other modules.

`features.test.ts` covers the beta switches (Admin > Beta access): adding and removing testers, on for
everyone, and the 404 a switched-off route gives. It seeds its own throwaway schema.
