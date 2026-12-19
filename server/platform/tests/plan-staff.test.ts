// The annual plan's staffing against Field Guide (a stand-in here; nothing leaves the machine): the state's rules,
// the school's people, checking the named people (and only people at the school), and a person's own qualifications.
// Run support, calendar and menu first in an isolated database.
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-staff.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import { blankInputs, cleanInputs } from "../plan/model";

const staff = await import("../plan/staff");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), other = P("other@example.org");
const FG_SCHOOL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ANA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", STRANGER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ME = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", QID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const boardId = await asSystem(async (q) => {
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [FG_SCHOOL]);
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Staffing test board', 'Acorn', 'tl1@school.org', $1) RETURNING id", [FG_SCHOOL]);
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active') ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'", [b.id]);
  return b.id;
});

process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
const sent: Array<{ url: string; method: string; body: any; actingFor: string | null }> = [];
setFieldGuideFetch((async (url: string, init: any) => {
  const path = url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "");
  const body = init?.body ? JSON.parse(init.body) : null;
  sent.push({ url: path, method: init?.method, body, actingFor: init?.headers?.["x-acting-for"] ?? null });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (path === "/staffing-rules/MN") return json({ state: "MN", entry: { title: "Minnesota", researchStatus: "verified", sourceUrl: "https://rules.example/9503" },
    ageGroups: [{ key: "infant", name: "Infants", fromMonths: 1.5, toMonths: 16 }, { key: "preschool", name: "Preschoolers", fromMonths: 33, toMonths: 66 }],
    ratios: [{ key: "infant", childrenPerAdult: 4, maxGroup: 8 }, { key: "preschool", childrenPerAdult: 10, maxGroup: 20 }, { key: "weird", childrenPerAdult: 3, maxGroup: null }],
    options: [{ role: "lead_teacher", words: "A CDA and 1,560 hours", requirements: [] }] });
  if (path === `/schools/${FG_SCHOOL}/staff`) return json({ staff: [{ personId: ANA, name: "Ana Teacher", role: "TL", startedOn: "2024-08-01" }] });
  if (path === "/staffing-check") return json({ state: "MN", on: "2026-12-13", rules: { id: "x" }, results: body.staff.map((s: any) => ({
    personId: s.personId, role: s.role, found: true, qualified: false, best: { words: "A CDA and 1,560 hours", missing: ["a CDA"] },
    expiring: [{ title: "Pediatric CPR", expiresOn: "2027-01-10", expired: false }], hasFirstAidCpr: true, noRules: false })) });
  if (path === "/people/lookup") return body.email === tl.email ? json({ id: ME, name: "TL One" }) : json({ error: "No one", code: "person_not_found" }, 404);
  if (path === `/people/${ME}/qualifications` && init?.method === "GET") return json({ personId: ME, hasBirthDate: false, montessori: [], qualifications: [] });
  if (path === `/people/${ME}/qualifications` && init?.method === "POST") return json({ created: true, qualification: { id: QID, ...body } });
  if (path === `/people/${ME}/qualifications/${QID}/archive`) return json({ archived: true });
  return json({ error: `unexpected ${path}`, code: "unexpected" }, 500);
}) as any);

await check("reads the state's rules, and turns them into the plan's ratios (unknown age groups left out)", async () => {
  const rules = await staff.stateRules("mn");
  assert.equal(rules.connected, true);
  assert.deepEqual(staff.ratiosFromRules(rules), [{ ageGroup: "infant", childrenPerAdult: 4, maxGroup: 8 }, { ageGroup: "preschool", childrenPerAdult: 10, maxGroup: 20 }]);
  const before = sent.length;
  await staff.stateRules("MN");
  assert.equal(sent.length, before, "the second read comes from the ten-minute copy");
  await rejects(staff.stateRules("Minnesota"), /Which state/, 400);
});

await check("lists the school's people from Field Guide, and only for people who can see the school", async () => {
  const r = await staff.schoolPeople(tl.userId, "sup-a");
  assert.deepEqual(r, { connected: true, linked: true, people: [{ personId: ANA, name: "Ana Teacher", role: "TL" }] });
  await rejects(staff.schoolPeople(other.userId, "sup-a"), /your own school/, 403);
});

await check("keeps a position's person and licensing role, and checks only people Field Guide has at the school", async () => {
  const inputs = cleanInputs({ ...blankInputs(), state: "MN", staffing: { positions: [
    { role: "Guide", count: 1, fte: 1, salary: 50000, room: "", start: "08:00", end: "16:00", licensedRole: "lead_teacher", personId: ANA, personName: "Ana Teacher" },
    { role: "Guide", count: 1, fte: 1, salary: 50000, room: "", start: "08:00", end: "16:00", licensedRole: "lead_teacher", personId: STRANGER, personName: "Somebody" },
    { role: "Cook", count: 1, fte: 1, salary: 30000, room: "", start: "08:00", end: "16:00", licensedRole: "chef", personId: "not-an-id" },
  ], payrollTaxPct: 8, benefitsPerFte: 0 } });
  assert.equal(inputs.staffing.positions[2].licensedRole, "");
  assert.equal(inputs.staffing.positions[2].personId, "");
  const r = await staff.checkStaff(tl.userId, "sup-a", inputs);
  const asked = sent.filter((x) => x.url === "/staffing-check").at(-1)!;
  assert.deepEqual(asked.body.staff, [{ personId: ANA, role: "lead_teacher" }], "the stranger is not sent to Field Guide");
  assert.equal(r.people.length, 2);
  assert.equal(r.people[0].qualified, false);
  assert.deepEqual(r.people[0].missing, ["a CDA"]);
  assert.equal(r.people[0].expiring[0].title, "Pediatric CPR");
  assert.equal(r.people[1].qualified, null);
  assert.match(r.people[1].note!, /doesn't list this person/);
});

await check("a person reads and reports their own qualifications, and Field Guide is told who made the change", async () => {
  assert.deepEqual(await staff.myQualifications(tl), { connected: true, found: true, hasBirthDate: false, montessori: [], qualifications: [] });
  assert.equal((await staff.myQualifications(other)).found, false);
  const added: any = await staff.addMyQualification(tl, { requestKey: "mw-qual-test-1", kind: "cda", title: "CDA" });
  assert.equal(added.qualification.id, QID);
  assert.equal(sent.at(-1)!.actingFor, tl.email);
  assert.deepEqual(await staff.archiveMyQualification(tl, QID), { archived: true });
  await rejects(staff.archiveMyQualification(tl, "nope"), /No such qualification/, 404);
  await rejects(staff.addMyQualification(other, { requestKey: "mw-qual-test-2", kind: "cda", title: "CDA" }), /doesn't have a record/, 404);
});

await check("without Field Guide, nothing breaks: the plan just says it isn't connected", async () => {
  delete process.env.FIELD_GUIDE_API_URL;
  assert.equal((await staff.stateRules("MN")).connected, false);
  assert.equal((await staff.checkStaff(tl.userId, "sup-a", blankInputs())).connected, false);
  assert.equal((await staff.myQualifications(tl)).connected, false);
  process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
});

await asSystem((q) => q("DELETE FROM board_boards WHERE id = $1", [boardId]));
setFieldGuideFetch(null);
console.log(`${n} checks passed`);
process.exit(0);
