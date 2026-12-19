// The network directory from Field Guide (a stand-in Field Guide here; nothing leaves the machine): linking directory
// people and schools by Airtable id and email, copying Field Guide's facts onto them (dry run first, then for real, then
// only what changed), leaving rows with edits on their way alone, and sending directory edits to Field Guide.
// Seeds its own stub mywildflower.people and mywildflower.schools if the test database has none.
// Run: DATABASE_URL=... npx tsx server/platform/tests/directory.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await asSystem(async (q) => {
  await q("CREATE SCHEMA IF NOT EXISTS mywildflower");
  await q(`CREATE TABLE IF NOT EXISTS mywildflower.people (id serial PRIMARY KEY, email text, first_name text, middle_name text, last_name text,
    preferred_name text, phone text, airtable_id text, deleted_at timestamptz, updated_at timestamptz)`);
  await q(`CREATE TABLE IF NOT EXISTS mywildflower.schools (id serial PRIMARY KEY, name text, short_name text, website text, phone text, email text,
    facebook text, instagram text, about text, about_es text, opened_on date, closed_on date, num_classrooms integer, status text,
    affiliated boolean DEFAULT true, airtable_id text, deleted_at timestamptz, updated_at timestamptz)`);
  await q(`ALTER TABLE mywildflower.people ADD COLUMN IF NOT EXISTS pronouns text, ADD COLUMN IF NOT EXISTS pronouns_other text`);
});
await migratePlatform();
const d = await import("../directory/sync");

const P1 = "11111111-1111-4111-8111-111111111111", P2 = "22222222-2222-4222-8222-222222222222", P3 = "33333333-3333-4333-8333-333333333333";
const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", S2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const S3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", S4 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const P4 = "44444444-4444-4444-8444-444444444444", P5 = "55555555-5555-4555-8555-555555555555";
const ids: Record<string, number> = {};
await asSystem(async (q) => {
  await q("DELETE FROM directory_fg_writes"); await q("DELETE FROM directory_sync_state");
  await q("DELETE FROM mywildflower.people WHERE email LIKE '%@dir.test'"); await q("DELETE FROM mywildflower.schools WHERE name LIKE 'Dir %'");
  for (const [k, sql, args] of [
    ["ana", "INSERT INTO mywildflower.people(email, first_name, last_name, airtable_id, pronouns) VALUES('ana@dir.test', 'Ana', 'Old', 'recANA', 'she/her') RETURNING id", []],
    ["ben", "INSERT INTO mywildflower.people(email, first_name, last_name, pronouns) VALUES('Ben@dir.test', 'Ben', 'B', 'he/him') RETURNING id", []],
    ["cy", "INSERT INTO mywildflower.people(email, first_name, last_name) VALUES('cy@dir.test', 'Cy', 'C') RETURNING id", []],
    ["dee", "INSERT INTO mywildflower.people(email, first_name, last_name) VALUES('dee.old@dir.test', 'Dee', 'D') RETURNING id", []],
    ["zed", "INSERT INTO mywildflower.people(email, first_name, last_name) VALUES('zed@dir.test', 'Zed', 'Z') RETURNING id", []],
    ["eve", "INSERT INTO mywildflower.people(email, first_name, last_name) VALUES('eve.home@dir.test', 'Évé', 'Eden') RETURNING id", []],
    ["ana2", "INSERT INTO mywildflower.people(email, first_name, last_name, airtable_id) VALUES('ana.two@dir.test', 'Ana', 'Old', 'recANA') RETURNING id", []],
    ["s1", "INSERT INTO mywildflower.schools(name, status, airtable_id) VALUES('Dir Old Name', 'Emerging', 'recS1') RETURNING id", []],
    ["s2", "INSERT INTO mywildflower.schools(name, status, airtable_id) VALUES('Dir Left', 'Open', 'recS2') RETURNING id", []],
    ["s3", "INSERT INTO mywildflower.schools(name, status) VALUES('Dir Exact  Name', 'Emerging') RETURNING id", []],
    ["s4", "INSERT INTO mywildflower.schools(name, status) VALUES('Dir Prefix', 'Emerging') RETURNING id", []],
  ] as Array<[string, string, unknown[]]>) ids[k] = (await q<{ id: number }>(sql, args))[0]!.id;
});

const T0 = "2026-12-14T10:00:00.000Z", T1 = "2026-12-14T11:00:00.000Z";
const person = (id: string, legacy: string | null, email: string | null, extra: object = {}) => ({ id, legacyAirtableId: legacy, firstName: "First",
  middleName: null, lastName: "Last", preferredName: null, email, phone: null, archived: false, changedAt: T0, ...extra });
const fgPeople = [person(P1, "recANA", "ana.new@dir.test", { firstName: "Ana", lastName: "New", phone: "555-0101", pronouns: ["they/them"] }), person(P2, null, "ben@dir.test", { firstName: "Ben", lastName: "B" }),
  person(P3, null, "cy@dir.test", { firstName: "Cy", lastName: "C", pronouns: ["she/her"] }), person(P5, null, null, { firstName: "Eve", lastName: "Eden" })];
const school = (id: string, legacy: string, extra: object) => ({ id, legacyAirtableId: legacy, name: null, shortName: null, status: "emerging", overallStatus: null,
  participation: null, website: null, phone: null, email: null, facebook: null, instagram: null, about: null, aboutSpanish: null, openedOn: null,
  closedOn: null, classroomCount: null, archived: false, changedAt: T0, ...extra });
const fgSchools = [school(S1, "recS1", { name: "Dir New", shortName: "Dir New", longName: "Dir New Name", status: "open", openedOn: "2025-08-15", website: "https://s1.test" }),
  school(S2, "recS2", { name: "Dir Left", status: "disaffiliated", participation: "former" }),
  school(S3, null as any, { name: "Dir Exact", longName: "Dir Éxact Name" }), school(S4, null as any, { name: "Dir Prefix Montessori", shortName: "Dir Prefix Mont" })];
// Field Guide's match: Airtable id, else any one person's email (Dee's MyWildflower email is not her primary one there)
const fgEmails: Record<string, string> = { "ana.new@dir.test": P1, "ben@dir.test": P2, "cy@dir.test": P3, "dee.old@dir.test": P4 };

const calls: Array<{ method: string; path: string; body: any; actingFor: string | null }> = [];
let refuse = false;
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const u = new URL(url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "https://x"));
  const body = init?.body ? JSON.parse(init.body) : null;
  calls.push({ method: init?.method, path: u.pathname + u.search, body, actingFor: init?.headers?.["x-acting-for"] ?? null });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  const since = u.searchParams.get("changedSince");
  const byIds = u.searchParams.get("ids")?.split(",");
  const fresh = <T extends { id: string; changedAt: string }>(list: T[]) => (byIds ? list.filter((r) => byIds.includes(r.id)) : since ? list.filter((r) => r.changedAt > since) : list);
  if (u.pathname === "/directory/people") return json({ people: fresh(fgPeople), next: null });
  if (u.pathname === "/directory/schools") return json({ schools: fresh(fgSchools), next: null });
  if (u.pathname === "/directory/match") return json({ schools: [], people: body.people.map((p: any) => {
    const legacy = fgPeople.find((f) => p.legacyAirtableId && f.legacyAirtableId === p.legacyAirtableId);
    if (legacy) return { ref: p.ref, id: legacy.id, how: "airtable_id" };
    const id = p.email ? fgEmails[p.email.toLowerCase()] : undefined;
    return { ref: p.ref, id: id ?? null, how: id ? "email" : "none" };
  }) });
  if (u.pathname === "/people/lookup") return body.email === "nobody@dir.test" ? json({ error: "none", code: "person_not_found" }, 404) : json({ id: P1 });
  if (u.pathname === `/people/${P1}/own-profile`) {
    if (init?.headers?.["x-acting-for"] !== "ana@dir.test") return json({ error: "not yours", code: "not_own_record" }, 403);
    return json(init?.method === "PATCH" ? { id: P1, changed: Object.keys(body) } : { id: P1, homeAddress: "1 Main St", demographics: [{ key: "lgbtqia", label: "LGBTQIA", multiple: false, options: ["Yes", "No"], value: null }] });
  }
  if (refuse) return json({ error: "no", code: "not_at_school" }, 403);
  if (u.pathname.startsWith("/directory/schools/")) return json({ id: S1, changed: Object.keys(body) });
  if (u.pathname.startsWith("/people/")) return json(body.phone !== undefined
    ? { id: P1, nameCorrection: null, contactChange: { reviewItemId: "r2", status: "sent_for_review" } }
    : { id: P1, nameCorrection: { reviewItemId: "r1", status: "sent_for_review" }, contactChange: null });
  return json({ error: "unexpected", code: "unexpected" }, 500);
}) as any);

const row = (table: string, id: number) => asSystem(async (q) => (await q(`SELECT * FROM mywildflower.${table} WHERE id = $1`, [id]))[0]!);

await check("maps Field Guide's statuses to MyWildflower's words", () => {
  assert.equal(d.mwSchoolStatus({ status: "closing" }), "Open");
  assert.equal(d.mwSchoolStatus({ status: "permanently_closed" }), "Closed");
  assert.equal(d.mwSchoolStatus({ status: "disaffiliated" }), "Disaffiliated");
  assert.equal(d.mwSchoolStatus({ status: "something new" }), null);
});

await check("staging sends lookup bodies only to its own Field Guide", async () => {
  const { writeAllowed } = await import("../../staging");
  const stg = { MW_STAGING: "1", FIELD_GUIDE_API_URL: "https://fixture.replit.dev" } as NodeJS.ProcessEnv;
  for (const path of ["directory/match", "people/lookup"]) {
    assert.equal(writeAllowed("https://wftls.replit.app/api/integrations/mywildflower/v1/" + path, "POST", stg), false);
    assert.equal(writeAllowed("https://fixture.replit.dev/api/integrations/mywildflower/v1/" + path, "POST", stg), true);
  }
  assert.equal(writeAllowed("https://wftls.replit.app/api/integrations/mywildflower/v1/directory/schools/x", "PATCH", stg), false);
  assert.equal(writeAllowed("https://wftls.replit.app/api/integrations/mywildflower/v1/people/x", "POST", stg), false);
});

await check("a dry run of linking counts and changes nothing", async () => {
  const r = await d.linkDirectory({ dryRun: true });
  assert.ok(r.dryRun);
  assert.ok(r.people.byAirtableId >= 1 && r.people.byEmail >= 3, JSON.stringify(r));
  assert.ok(r.people.unmatchedList.some((p) => p.id === ids.zed && p.name === "Zed Z"));
  // a school with no Airtable id links by its exact name (case, accents, spaces aside); one that only starts the same way is proposed
  assert.equal(r.schools.byName, 1);
  assert.deepEqual(r.schools.proposals.filter((x) => x.id === ids.s4).map((x) => x.fgId), [S4]);
  // a person Field Guide can't place by id or email is proposed by the same name; a second row for one person is a duplicate
  assert.deepEqual(r.people.proposals.filter((x) => x.id === ids.eve).map((x) => x.fgId), [P5]);
  assert.deepEqual(r.people.duplicates.filter((x) => x.id === ids.ana2).map((x) => x.sameAsMyWildflowerId), [ids.ana]);
  assert.equal((await row("people", ids.ana!)).fg_person_id, null);
});

await check("links by Airtable id, then by an email held by one person (any case)", async () => {
  await d.linkDirectory({ dryRun: false });
  assert.equal((await row("people", ids.ana!)).fg_person_id, P1);
  assert.equal((await row("people", ids.ben!)).fg_person_id, P2);
  assert.equal((await row("schools", ids.s1!)).fg_school_id, S1);
  assert.equal((await row("people", ids.dee!)).fg_person_id, P4); // by a Field Guide email that isn't the primary one
  assert.equal((await row("schools", ids.s3!)).fg_school_id, S3);
  assert.equal((await row("schools", ids.s4!)).fg_school_id, null); // only proposed
  assert.equal((await row("people", ids.eve!)).fg_person_id, null); // only proposed
  assert.equal((await row("people", ids.ana2!)).fg_person_id, null); // a duplicate stays unlinked
  const chosen = await d.linkDirectory({ dryRun: false, schoolLinks: { [String(ids.s4)]: S4, "999999": S1 }, personLinks: { [String(ids.eve)]: P5 } });
  assert.equal(chosen.schools.byChoice, 1);
  assert.equal(chosen.people.byChoice, 1);
  assert.equal((await row("people", ids.eve!)).fg_person_id, P5);
  assert.equal((await row("schools", ids.s4!)).fg_school_id, S4);
  const again = await d.linkDirectory({ dryRun: false });
  assert.equal(again.people.byAirtableId + again.people.byEmail + again.schools.byName + again.schools.byChoice + again.people.byChoice, 0);
});

await check("a dry run of the copy counts the changes and writes nothing", async () => {
  const r = await d.refreshDirectory({ dryRun: true });
  assert.ok(r.fieldsChanged["people.last_name"]! >= 1 && r.fieldsChanged["schools.status"]! >= 2, JSON.stringify(r.fieldsChanged));
  assert.equal((await row("schools", ids.s1!)).name, "Dir Old Name");
  // pronouns are not copied: the run lists where the two disagree (Ana) and counts MyWildflower-only ones (Ben)
  assert.deepEqual(r.pronouns.conflicts.map((c) => [c.name, c.myWildflower, c.fieldGuide]), [["Ana Old", "she/her", "they/them"]]);
  assert.equal(r.pronouns.onlyInMyWildflower, 1);
});

await check("copies Field Guide's facts, leaves email alone, and marks a school that left", async () => {
  await d.refreshDirectory({ dryRun: false });
  const ana = await row("people", ids.ana!);
  assert.equal(ana.last_name, "New"); assert.equal(ana.phone, "555-0101"); assert.equal(ana.email, "ana@dir.test");
  const s1 = await row("schools", ids.s1!);
  assert.equal(s1.name, "Dir New Name"); assert.equal(s1.short_name, "Dir New"); assert.equal(s1.status, "Open"); assert.equal(s1.website, "https://s1.test");
  assert.equal(s1.opened_on.toISOString().slice(0, 10), "2025-08-15");
  const s2 = await row("schools", ids.s2!);
  assert.equal(s2.status, "Disaffiliated"); assert.equal(s2.affiliated, false);
});

await check("the next run asks only for what changed since, and copies it", async () => {
  calls.length = 0;
  fgSchools[0] = { ...fgSchools[0]!, website: "https://s1-new.test", changedAt: T1 };
  const r = await d.refreshDirectory({ dryRun: false });
  assert.ok(calls.some((c) => c.path.includes(`changedSince=${encodeURIComponent(T0)}`)), JSON.stringify(calls.map((c) => c.path)));
  assert.equal(r.schools.fromFieldGuide, 1);
  assert.equal((await row("schools", ids.s1!)).website, "https://s1-new.test");
});

await check("a school edit goes to Field Guide with who made it", async () => {
  calls.length = 0;
  const before = await row("schools", ids.s1!);
  await asSystem((q) => q(`UPDATE mywildflower.schools SET about = 'We are a school', name = 'Renamed here' WHERE id = $1`, [ids.s1]));
  await d.directoryEdited({ table: "schools", before, after: await row("schools", ids.s1!), actingFor: "TL@dir.test" });
  await new Promise((r) => setTimeout(r, 200));
  const patch = calls.find((c) => c.method === "PATCH");
  assert.deepEqual(patch, { method: "PATCH", path: `/directory/schools/${S1}`, body: { about: "We are a school" }, actingFor: "tl@dir.test" });
});

await check("a name edit goes to staff review, and the copy leaves that person alone meanwhile", async () => {
  calls.length = 0;
  const before = await row("people", ids.ana!);
  await asSystem((q) => q(`UPDATE mywildflower.people SET first_name = 'Anna' WHERE id = $1`, [ids.ana]));
  await d.directoryEdited({ table: "people", before, after: await row("people", ids.ana!), actingFor: "ana@dir.test" });
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(calls.find((c) => c.method === "PATCH")?.body, { firstName: "Anna" });
  const [w] = await asSystem((q) => q(`SELECT in_review_at FROM directory_fg_writes WHERE kind = 'person_profile'`));
  assert.ok(w.in_review_at);
  const r = await d.refreshDirectory({ dryRun: false, full: true });
  assert.ok(r.people.heldForReview >= 1);
  assert.equal((await row("people", ids.ana!)).first_name, "Anna");
});

await check("a refused edit is marked failed, and a waiting school edit holds the school", async () => {
  refuse = true;
  const before = await row("schools", ids.s1!);
  await asSystem((q) => q(`UPDATE mywildflower.schools SET instagram = '@s1' WHERE id = $1`, [ids.s1]));
  await d.directoryEdited({ table: "schools", before, after: await row("schools", ids.s1!), actingFor: "someone@dir.test" });
  await new Promise((r) => setTimeout(r, 200));
  const [w] = await asSystem((q) => q(`SELECT failed_at, last_error FROM directory_fg_writes WHERE changes ? 'instagram'`));
  assert.ok(w.failed_at && /no/.test(w.last_error));
  refuse = false;
  await asSystem((q) => q(`INSERT INTO directory_fg_writes(kind, fg_id, changes, acting_for) VALUES('school', $1, '{"phone":"1"}', 'x@dir.test')`, [S1]));
  const r = await d.refreshDirectory({ dryRun: true, full: true });
  assert.equal(r.schools.heldForEdits, 1);
});

await check("a school left alone for a waiting edit is read again once the edit is sent, however old its change", async () => {
  const T2 = "2026-12-14T12:00:00.000Z";
  fgSchools[0] = { ...fgSchools[0]!, website: "https://s1-later.test", changedAt: T2 };
  const held = await d.refreshDirectory({ dryRun: false });
  assert.equal(held.schools.heldForEdits, 1);
  assert.equal((await row("schools", ids.s1!)).website, "https://s1-new.test");          // not copied while the edit waits
  assert.equal(await d.sendDirectoryEdits(), 1);
  calls.length = 0;
  const after = await d.refreshDirectory({ dryRun: false });
  assert.ok(calls.some((c) => c.path.includes(`ids=${S1}`)), JSON.stringify(calls.map((c) => c.path)));
  assert.equal(after.schools.heldForEdits, 0);
  assert.equal((await row("schools", ids.s1!)).website, "https://s1-later.test");
  calls.length = 0;
  await d.refreshDirectory({ dryRun: false });
  assert.ok(!calls.some((c) => c.path.startsWith("/directory/schools") && c.path.includes("ids=")), "no school is read again once none is held");
  assert.ok(calls.some((c) => c.path.startsWith("/directory/people") && c.path.includes(`ids=${P1}`)), "Ana, still in review, is read again each run");
});

await check("an edit Field Guide never takes is retried slowly, then marked failed, and stops holding its school", async () => {
  refuse = false;
  await asSystem(async (q) => {
    await q(`INSERT INTO directory_fg_writes(kind, fg_id, changes, acting_for, attempts, last_error) VALUES('school', $1, '{"phone":"2"}', 'x@dir.test', 50, 'timed out')`, [S2]);
  });
  calls.length = 0;
  assert.equal(await d.sendDirectoryEdits(), 0);                                           // tried within the hour: left for later
  assert.equal(calls.filter((c) => c.method === "PATCH").length, 0);
  assert.equal((await d.refreshDirectory({ dryRun: true, full: true })).schools.heldForEdits, 1);
  await asSystem((q) => q(`UPDATE directory_fg_writes SET created_at = now() - interval '8 days', updated_at = now() - interval '2 hours' WHERE changes->>'phone' = '2'`));
  await d.sendDirectoryEdits();
  const [w] = await asSystem((q) => q(`SELECT failed_at, last_error FROM directory_fg_writes WHERE changes->>'phone' = '2'`));
  assert.ok(w.failed_at); assert.match(w.last_error, /7 days.*timed out/);
  assert.equal((await d.refreshDirectory({ dryRun: true, full: true })).schools.heldForEdits, 0);
});

await check("a person's edit Field Guide saved straight away holds nothing", async () => {
  await asSystem((q) => q(`INSERT INTO directory_fg_writes(kind, fg_id, changes, acting_for, attempts, written_at) VALUES('person_profile', $1, '{"phone":"3"}', 'ben@dir.test', 1, now())`, [P2]));
  assert.equal((await d.refreshDirectory({ dryRun: true, full: true })).people.heldForReview, 1);   // Ana's name, still in review
});

await check("your own profile comes from Field Guide, only for you", async () => {
  const own = await import("../directory/own");
  const mine = await own.ownProfile("ana@dir.test");
  assert.equal(mine.found, true); assert.equal((mine as any).homeAddress, "1 Main St");
  assert.deepEqual(await own.ownProfile("nobody@dir.test"), { connected: true, found: false });
  await assert.rejects(own.ownProfile("ben@dir.test"), (e: any) => e.status === 403);
  await own.saveOwnProfile("ana@dir.test", { answers: { lgbtqia: { values: ["No"] } }, homeAddress: "2 Elm St" });
  assert.deepEqual(calls.filter((c) => c.method === "PATCH" && c.path.endsWith("/own-profile")).at(-1)?.body, { answers: { lgbtqia: { values: ["No"] } }, homeAddress: "2 Elm St" });
  await assert.rejects(own.saveOwnProfile("ana@dir.test", { answers: { lgbtqia: "No" } }), (e: any) => e.status === 400);
});

console.log(`${n} directory checks passed`);
process.exit(0);
