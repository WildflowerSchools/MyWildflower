// Transparent Classroom: linking (a school's own token, kept encrypted; Wildflower's account, administrators only),
// the sync into the enrollment records (current and incoming children, parents, applications, an accepted application
// becoming the child's row, a child who left), TC-owned fields refused in MyWildflower, and academics read from TC.
// A stand-in TC answers (no network). Runs after support.test.ts (its stub users and schools: tl1@school.org is at
// sup-a, tl2@other.org is an administrator). Run: DATABASE_URL=... npx tsx server/platform/tests/tc.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setTcFetch } from "../tc/client";

process.env.SESSION_SECRET ||= "test-session-secret-0123456789";
process.env.TC_API_TOKEN = "network-token-123456";
const s = await import("../tc/service");
const e = await import("../enrollment/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (x: any) { assert.match(x.message, re); if (status) assert.equal(x.status, status); return; } assert.fail("expected rejection " + re); };

// ---- the stand-in TC ----
const calls: { url: string; headers: Record<string, string> }[] = [];
const tc = {
  schools: [{ id: 11, name: "Acorn Montessori" }, { id: 12, name: "Birch" }],
  classrooms: [{ id: 1, name: "Sunflower", level: "3-6", lesson_set_id: 9 }, { id: 2, name: "Nest", level: "1.5-3", lesson_set_id: 9 }],
  sessions: [{ id: 100, name: "2026-27", start_date: "2026-08-25", current: true }, { id: 101, name: "2027-28", start_date: "2027-08-24", current: false }],
  children: {
    100: [{ id: 501, first_name: "Ada", last_name: "Lovelace", birth_date: "2022-03-04", gender: "F", parent_ids: [701, 702], classroom_ids: [1] },
          { id: 502, first_name: "Ben", last_name: "Ng", birth_date: "2024-11-02", parent_ids: [703], classroom_ids: [2] }],
    101: [{ id: 501, first_name: "Ada", last_name: "Lovelace", birth_date: "2022-03-04", parent_ids: [701, 702], classroom_ids: [1] }],
  } as Record<number, any[]>,
  inClassroom: {} as Record<number, any[]>,
  parents: [{ id: 701, first_name: "Pat", last_name: "Lovelace", email: "Pat@Fam.test" }, { id: 702, first_name: "Sam", last_name: "Lovelace", email: "sam@fam.test" },
            { id: 703, first_name: "Jo", last_name: "Ng", email: "jo@ng.test" }],
  apps: [{ id: 801, state: "submitted", first_name: "Cy", last_name: "Park" }, { id: 802, state: "offered", first_name: "Di", last_name: "Ross" }] as any[],
  appFields: {
    801: { "child_name.first": "Cy", "child_name.last": "Park", child_birth_date: "2023-05-06", program: "Primary", "mother_name.first": "Mo", "mother_name.last": "Park", mother_email: "mo@park.test", session_id: 101 },
    802: { "Child Name": { first: "Di", last: "Ross" }, "Child Birth Date": "1/1/2023", "Parent1 Name": { first: "Dee", last: "Ross" }, "Parent1 Email": "dr@ross.test", Session: 101 },
  } as Record<number, any>,
};
setTcFetch(async (url, init) => {
  calls.push({ url, headers: init.headers });
  const u = new URL(url), path = u.pathname.replace(/^\/api\/v1\//, "");
  const ok = (body: any) => ({ ok: true, status: 200, json: async () => body, text: async () => "" });
  if (path === "authenticate.json") {
    const [em, pw] = Buffer.from(String(init.headers.Authorization ?? "").replace(/^Basic /, ""), "base64").toString("utf8").split(":");
    return em === "admin@acorn.test" && pw === "right-password" ? ok({ id: 1, email: em, api_token: "school-token-abcdef", school_id: 11 })
      : { ok: false, status: 401, json: async () => ({}), text: async () => "no" };
  }
  const token = init.headers["X-TransparentClassroomToken"];
  if (token === "bad-token-0000000") return { ok: false, status: 401, json: async () => ({}), text: async () => "no" };
  if (path === "schools.json") return ok(token === "school-token-abcdef" ? [tc.schools[0]] : tc.schools);
  if (path === "classrooms.json") return ok(tc.classrooms);
  if (path === "sessions.json") return ok(tc.sessions);
  if (path === "children.json") return ok(Number(u.searchParams.get("page")) > 1 ? [] : u.searchParams.get("classroom_id")
    ? tc.inClassroom[Number(u.searchParams.get("classroom_id"))] ?? [] : tc.children[Number(u.searchParams.get("session_id"))] ?? []);
  if (path === "users.json") return ok(Number(u.searchParams.get("page")) > 1 ? [] : tc.parents);
  if (path === "online_applications.json") return ok(tc.apps);
  const app = /^online_applications\/(\d+)\.json$/.exec(path);
  if (app) { const a = tc.apps.find((x) => x.id === Number(app[1])); return ok({ id: a.id, state: a.state, fields: tc.appFields[a.id] }); }
  if (path === "children/501.json") return ok({ id: 501, classroom_ids: [1], first_day: "2025-09-02" });
  if (path === "activity.json") return ok([{ id: 1, date: "2026-12-01", html: "<p>Ada built the <b>pink tower</b>.</p>" }]);
  if (path === "levels/by_date.json") return ok([{ date: "2026-11-20", child_id: 501, lesson_id: 33, proficiency: 2 }]);
  if (path === "conference_reports.json") return ok([{ id: 5, name: "Fall conference", child_id: 501, data: [{ title: "Strengths", data: "Kind &amp; curious", created_at: "2026-11-01T10:00:00Z" }] }]);
  if (path === "lesson_sets/9.json") return ok({ id: 9, name: "Primary", children: [{ id: 3, name: "Sensorial", children: [{ id: 33, name: "Pink tower", lesson_type: "lesson" }] }] });
  return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
});

await migratePlatform();
await asSystem(async (q) => { await q("DELETE FROM enrollment_children"); await q("DELETE FROM enrollment_settings"); await q("DELETE FROM tc_links"); });
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), admin = P("tl2@other.org"), other = P("other@example.org");
const today = new Date("2026-12-14T12:00:00Z");

await check("helpers: class ages, school years, application states", () => {
  assert.equal(s.levelRange("3-6"), "3 to 6 years");
  assert.equal(s.levelRange("1.5-3"), "18 months to 3 years");
  assert.equal(s.levelRange("0-1.5"), "0 to 18 months");
  assert.equal(s.yearLabel("2026-08-25"), "2026-27");
  assert.equal(s.yearLabel("2027-01-05"), "2026-27");
  assert.deepEqual(["Submitted", "In Waitlist", "offered", "Accepted", "rejected", "withdrawn"].map(s.stageFor), ["applied", "waitlist", "accepted", "enrolled", "declined", "withdrawn"]);
  assert.equal(s.plainText("<p>a &amp; b</p><p>c</p>"), "a & b\nc");
  assert.equal(s.dateOnly("5/1/2012"), "2012-05-01");
  assert.equal(s.dateOnly("2012-05-01T00:00:00Z"), "2012-05-01");
  assert.deepEqual(["M", "f", "Female", "", "Nonbinary"].map(s.genderOf), ["Male", "Female", "Female", null, "Nonbinary"]);
  assert.deepEqual(["KrarbGwQbCXJCElBbGPPXnD vGqHpRRagGxvGacIfwotCOyX", "Ada Lovelace", "Maria MacGillivray-Featherstonehaugh", "Christopherson"].map(s.looksScrambled), [true, false, false, false]);
});

await check("linking: the school's people with their own token; the token is kept encrypted and never shown", async () => {
  await rejects(s.status(other, "sup-a"), /people at this school/, 403);
  assert.equal((await s.status(tl, "sup-a")).connected, false);
  await rejects(s.connectOwn(tl, "sup-a", { token: "x" }), /paste your school.s API token/, 400);
  await rejects(s.connectOwn(tl, "sup-a", { token: "bad-token-0000000" }), /refused/, 502);
  const st = await s.connectOwn(tl, "sup-a", { token: "school-token-abcdef" });
  assert.equal(st.connected, true);
  assert.equal(st.how, "school_token");
  assert.equal(st.tcSchoolName, "Acorn Montessori");
  assert.ok(!JSON.stringify(st).includes("school-token"));
  const row = (await asSystem((q) => q("SELECT token_enc FROM tc_links WHERE school_key = 'sup-a'")))[0];
  assert.match(row.token_enc, /^v1\./);
  assert.ok(!row.token_enc.includes("school-token"));
  await asSystem(async (q) => { await q("SET LOCAL ROLE wf_app"); await rejects(q("SELECT * FROM tc_links"), /permission denied/); });
});

await check("uses TC is its own answer; signing in to TC keeps only the token; no unlinks", async () => {
  await rejects(s.setUses(other, "sup-a", { usesTc: true }), /people at this school/, 403);
  await rejects(s.setUses(tl, "sup-a", { usesTc: "yes" }), /yes or no/, 400);
  await s.disconnect(tl, "sup-a");
  assert.equal((await s.setUses(tl, "sup-a", { usesTc: true })).usesTc, true);
  const settings = (await e.getBoard(tl, "sup-a")).settings;
  assert.equal(settings.usesTc, true);
  assert.equal(settings.admissions, null, "using TC says nothing about admissions");
  await rejects(s.connectOwn(tl, "sup-a", { email: "admin@acorn.test", password: "wrong" }), /didn't accept/, 400);
  const st = await s.connectOwn(tl, "sup-a", { email: "admin@acorn.test", password: "right-password" });
  assert.equal(st.connected, true);
  assert.equal(st.tcSchoolName, "Acorn Montessori");
  assert.ok(!JSON.stringify(st).includes("school-token") && !JSON.stringify(st).includes("right-password"));
  const row = (await asSystem((q) => q("SELECT * FROM tc_links WHERE school_key = 'sup-a'")))[0];
  assert.ok(!JSON.stringify(row).includes("right-password"));
  for (let i = 0; i < 3; i++) await s.connectOwn(tl, "sup-a", { email: "admin@acorn.test", password: "wrong" }).catch(() => {});
  await rejects(s.connectOwn(tl, "sup-a", { email: "admin@acorn.test", password: "right-password" }), /Too many/, 429);
  const no = await s.setUses(tl, "sup-a", { usesTc: false });
  assert.equal(no.usesTc, false);
  assert.equal(no.connected, false);
  await s.connectOwn(tl, "sup-a", { token: "school-token-abcdef" });
  assert.equal((await s.status(tl, "sup-a")).usesTc, true, "connecting says yes");
});

await check("Wildflower's account: administrators only, and only a school in the network", async () => {
  await rejects(s.adminOverview(tl), /administrators/, 403);
  const o = await s.adminOverview(admin);
  assert.equal(o.tcSchools.length, 2);
  assert.ok(o.schools.some((x: any) => x.schoolKey === "sup-a" && x.ownToken));
  await rejects(s.adminLink(tl, "sup-b", { tcSchoolId: 12 }), /administrators/, 403);
  await rejects(s.adminLink(admin, "sup-b", { tcSchoolId: 99 }), /Choose one/, 400);
  await s.adminLink(admin, "sup-b", { tcSchoolId: 12 });
  const l = (await asSystem((q) => q("SELECT tc_school_id, token_enc FROM tc_links WHERE school_key = 'sup-b'")))[0];
  assert.equal(Number(l.tc_school_id), 12);
  assert.equal(l.token_enc, null);
  await s.disconnect(admin, "sup-b");
});

await check("sync: current and incoming children, parents, applications; nobody else's school", async () => {
  await rejects(s.sync(other, "sup-a"), /people at this school/, 403);
  calls.length = 0;
  const r = await s.sync(tl, "sup-a", today);
  assert.ok(calls.every((c) => c.headers["X-TransparentClassroomToken"] === "school-token-abcdef" && !c.headers["X-TransparentClassroomSchoolId"]));
  assert.deepEqual(r.counts, { students: 2, incoming: 0, applications: 2, added: 4, leftTc: 0, leftHeld: 0, removed: 0 });
  const b = await e.getBoard(tl, "sup-a");
  const by = (name: string) => b.children.find((c: any) => c.childName === name);
  assert.equal(by("Ada Lovelace").stage, "enrolled");
  assert.equal(by("Ada Lovelace").session, "2026-27");
  assert.equal(by("Ada Lovelace").program, "Sunflower: 3 to 6 years");
  assert.equal(by("Ada Lovelace").guardianEmail, "pat@fam.test");
  assert.equal(by("Ada Lovelace").guardian2Name, "Sam Lovelace");
  assert.equal(by("Ada Lovelace").fromTc, true);
  assert.equal(by("Ben Ng").program, "Nest: 18 months to 3 years");
  assert.equal(by("Cy Park").stage, "applied");
  assert.equal(by("Cy Park").session, "2027-28");
  assert.equal(by("Cy Park").guardianName, "Mo Park");
  assert.equal(by("Di Ross").stage, "accepted");
  assert.equal((await s.status(tl, "sup-a")).counts.students, 2);
});

await check("TC owns its children's details; the school's own notes and re-enrollment stay", async () => {
  const ada = (await e.getBoard(tl, "sup-a")).children.find((c: any) => c.childName === "Ada Lovelace");
  await rejects(e.updateChild(tl, ada.id, { stage: "withdrawn" }), /Transparent Classroom/, 409);
  await rejects(e.updateChild(tl, ada.id, { childName: "Ada L" }), /Transparent Classroom/, 409);
  await e.updateChild(tl, ada.id, { reenrollPct: 75, notes: "Loves the garden" });
  await s.sync(tl, "sup-a", today);
  const again = await e.getChild(tl, ada.id);
  assert.equal(again.child.reenrollPct, 75);
  assert.equal(again.child.notes, "Loves the garden");
  assert.equal((await e.getBoard(tl, "sup-a")).children.length, 4, "a second sync adds nobody twice");
});

await check("an accepted application becomes the child's row; a child who left this year's class is withdrawn", async () => {
  const di = (await e.getBoard(tl, "sup-a")).children.find((c: any) => c.childName === "Di Ross");
  tc.apps[1].state = "Accepted";
  tc.children[101].push({ id: 503, first_name: "Di", last_name: "Ross", birth_date: "2023-01-01", parent_ids: [], classroom_ids: [1] });
  tc.children[100] = tc.children[100].filter((c) => c.id !== 502);
  const r = await s.sync(tl, "sup-a", today);
  assert.equal(r.counts.leftTc, 1);
  const b = await e.getBoard(tl, "sup-a");
  assert.equal(b.children.length, 4);
  const di2 = b.children.find((c: any) => c.childName === "Di Ross");
  assert.equal(di2.id, di.id, "the same row, now the child's");
  assert.equal(di2.stage, "enrolled");
  assert.equal(di2.session, "2027-28");
  assert.equal(b.children.find((c: any) => c.childName === "Ben Ng").stage, "withdrawn");
  const t = await e.getChild(tl, di.id);
  assert.ok(t.events.some((x: any) => x.byEmail === "Transparent Classroom" && /Enrolled/.test(x.detail)));
});

await check("academics: read from TC for the school's people only, as plain text", async () => {
  const ada = (await e.getBoard(tl, "sup-a")).children.find((c: any) => c.childName === "Ada Lovelace");
  await rejects(s.academics(other, ada.id), /Not found/, 404);
  const a: any = await s.academics(tl, ada.id, today);
  assert.equal(a.observations[0].text, "Ada built the pink tower.");
  assert.deepEqual(a.lessons[0], { date: "2026-11-20", lesson: "Pink tower", level: 2 });
  assert.equal(a.conferences[0].sections[0].text, "Kind & curious");
  const own = await e.addChild(tl, "sup-a", { childName: "Not in TC" });
  assert.deepEqual(await s.academics(tl, own.id), { inTc: false });
});

await check("one row per child across a family's applications; sessions by name; an accepted child in a classroom only", async () => {
  // Two applications for one child (one per program), and rows an earlier sync made for each.
  const eve = (id: number, program: string) => ({ "Child Name": { first: "Eve", last: "Stone" }, "Child Birth Date": "3/3/2023", "Child Gender": "F", Program: program, Session: "2027-28" });
  tc.apps.push({ id: 804, state: "submitted" }, { id: 805, state: "submitted" }, { id: 806, state: "Accepted" });
  tc.appFields[804] = eve(804, "Primary half day");
  tc.appFields[805] = eve(805, "Primary full day");
  tc.appFields[806] = { "Child Name": { first: "Fin", last: "Lake" }, "Child Birth Date": "2/2/2022", Session: "2026-27" };
  tc.inClassroom[1] = [{ id: 506, first_name: "Fin", last_name: "Lake", birth_date: "2022-02-02", parent_ids: [703] }];
  await asSystem(async (q) => {
    for (const id of [804, 805]) await q(`INSERT INTO enrollment_children (school_key, stage, came_from, tc_application_id, child_name, birthday)
      VALUES ('sup-a', 'applied', 'transparent_classroom', $1, 'Eve Stone', '2023-03-03')`, [id]);
  });
  const r = await s.sync(tl, "sup-a", today);
  assert.equal(r.counts.removed, 1);
  const b = await e.getBoard(tl, "sup-a");
  const eves = b.children.filter((c: any) => c.childName === "Eve Stone");
  assert.equal(eves.length, 1, "one row for Eve");
  assert.equal(eves[0].program, "Primary full day");
  assert.equal(eves[0].session, "2027-28");
  assert.equal((await e.getChild(tl, eves[0].id)).child.childGender, "Female");
  const fin = b.children.find((c: any) => c.childName === "Fin Lake");
  assert.equal(fin.stage, "enrolled");
  assert.equal(fin.session, "2026-27");
  assert.equal(fin.guardianName, "Jo Ng");
  await s.sync(tl, "sup-a", today);
  assert.equal((await e.getBoard(tl, "sup-a")).children.filter((c: any) => ["Eve Stone", "Fin Lake"].includes(c.childName)).length, 2, "a second sync adds nobody");
});

await check("TC's own test records (scrambled names) aren't copied, and earlier copies go", async () => {
  tc.apps.push({ id: 807, state: "submitted" });
  tc.appFields[807] = { "Child Name": { first: "KrarbGwQbCXJCElBbGPPXnD", last: "vGqHpRRagGxvGacIfwotCOyX" }, "Child Birth Date": "5/31/1970" };
  await asSystem((q) => q(`INSERT INTO enrollment_children (school_key, stage, came_from, tc_application_id, child_name)
    VALUES ('sup-a', 'applied', 'transparent_classroom', 807, 'KrarbGwQbCXJCElBbGPPXnD vGqHpRRagGxvGacIfwotCOyX')`));
  const r = await s.sync(tl, "sup-a", today);
  assert.equal(r.counts.removed, 1);
  assert.ok(!(await e.getBoard(tl, "sup-a")).children.some((c: any) => s.looksScrambled(c.childName)));
});

await check("a child TC still sends is never withdrawn, and most of a class leaving at once is held for a person to look at", async () => {
  const stageOf = async (name: string) => (await e.getBoard(tl, "sup-a")).children.find((c: any) => c.childName === name)?.stage;
  const ada = tc.children[100].find((c: any) => c.first_name === "Ada");
  ada.first_name = ""; ada.last_name = "";
  let r = await s.sync(tl, "sup-a", today);
  assert.equal(r.counts.leftTc, 0, "a child TC sent without a name hasn't left");
  assert.equal(await stageOf("Ada Lovelace"), "enrolled");
  ada.first_name = "Ada"; ada.last_name = "Lovelace";
  const extra = [601, 602, 603, 604].map((id, i) => ({ id, first_name: ["Eve", "Flo", "Gus", "Hal"][i], last_name: "Stone", birth_date: "2022-03-0" + (i + 1), parent_ids: [], classroom_ids: [1] }));
  tc.children[100].push(...extra);
  await s.sync(tl, "sup-a", today);
  const full = tc.children[100];
  tc.children[100] = full.filter((c: any) => c.id < 600);
  r = await s.sync(tl, "sup-a", today);
  assert.equal(r.counts.leftTc, 0);
  assert.ok(r.counts.leftHeld >= 4, "nobody is withdrawn when most of the class is missing");
  assert.equal(await stageOf("Ada Lovelace"), "enrolled");
  assert.equal(await stageOf("Eve Stone"), "enrolled");
  tc.children[100] = full.filter((c: any) => c.id !== 601);
  r = await s.sync(tl, "sup-a", today);
  assert.equal(r.counts.leftTc, 1); assert.equal(r.counts.leftHeld, 0);
  assert.equal(await stageOf("Eve Stone"), "withdrawn");
});

await check("a TC error is kept on the link and shown; unlinking keeps the children", async () => {
  await asSystem((q) => q("UPDATE tc_links SET token_enc = 'v1.bad.bad.bad' WHERE school_key = 'sup-a'"));
  await rejects(s.sync(tl, "sup-a", today), /Paste it again/, 409);
  assert.match((await s.status(tl, "sup-a")).syncError, /Paste it again/);
  await s.disconnect(tl, "sup-a");
  assert.equal((await s.status(tl, "sup-a")).connected, false);
  assert.equal((await e.getBoard(tl, "sup-a")).children.length, 11);
});

console.log(`\n${n} passed`);
process.exit(0);
