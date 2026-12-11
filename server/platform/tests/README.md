These run against a real Postgres (not the app's database), as a non-superuser that owns the database,
like Neon's owner role. Seed a `users` table with tl1@school.org, tl2@other.org and
staff.member@wildflowerschools.org, plus matching `platform_identities` rows (Amy's with hosted_domain
wildflowerschools.org), then: `DATABASE_URL=... npx tsx server/platform/tests/service.test.ts` and
`connector.test.ts`.
