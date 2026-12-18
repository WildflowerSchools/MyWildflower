// Staff: only the school's own people see or change its staff, schedule, hiring and payroll; Field Guide staff are
// merged with the school's own rows; Hired adds a staff row once. Reuses support.test.ts's stub users and schools
// (tl1@school.org is at sup-a). Run: DATABASE_URL=... npx tsx server/platform/tests/staff.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";

const s = await import("../staff/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => { await q("DELETE FROM staff_members"); await q("DELETE FROM staff_candidates"); await q("DELETE FROM staff_settings"); });
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): s.Person => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), other = P("other@example.org");

let pat = "";
await check("staff: only the school's people; add, edit, mark former", async () => {
  await rejects(s.listStaff(other, "sup-a"), /people at this school/, 403);
  await rejects(s.addStaff(other, "sup-a", { name: "X" }), /people at this school/, 403);
  await rejects(s.addStaff(tl, "sup-a", {}), /name/, 400);
  await rejects(s.addStaff(tl, "sup-a", { name: "Pat", payrollLink: "javascript:alert(1)" }), /https/, 400);
  pat = (await s.addStaff(tl, "sup-a", { name: "Pat Lee", role: "Assistant", startOn: "2026-08-15", payrollLink: "https://payroll.example/emp/12" })).id;
  await s.addStaff(tl, "sup-a", { name: "Ann Old", status: "former", endOn: "2025-06-01" });
  const l = await s.listStaff(tl, "sup-a");
  assert.deepEqual(l.staff.map((x) => [x.name, x.status]), [["Pat Lee", "current"], ["Ann Old", "former"]]);
  const r = await s.saveStaff(tl, "sup-a", pat, { name: "Pat Lee", role: "Lead guide", startOn: "2026-08-15", hours: "40" });
  assert.equal(r.role, "Lead guide");
  await rejects(s.saveStaff(other, "sup-a", pat, { name: "Hack" }), /people at this school/, 403);
});

await check("Field Guide staff are merged with the school's rows", () => {
  const fgId = "11111111-1111-1111-1111-111111111111";
  const rows = [{ id: "a", fgPersonId: fgId, name: "Jo Q", role: null, status: "current", payrollLink: "https://x.example" },
    { id: "b", fgPersonId: null, name: "Al New", role: "Aide", status: "current" }];
  const m = s.mergeStaff([{ personId: fgId, name: "Jo Q", role: "Teacher leader" }, { personId: "22222222-2222-2222-2222-222222222222", name: "Bo R", role: null }], rows);
  assert.deepEqual(m.map((x) => [x.id, x.inFieldGuide, x.role]), [["b", false, "Aide"], ["fg:22222222-2222-2222-2222-222222222222", true, null], ["a", true, "Teacher leader"]]);
});

await check("an fg: person gets the school's own row on first save", async () => {
  const id = "fg:33333333-3333-3333-3333-333333333333";
  const a = await s.saveStaff(tl, "sup-a", id, { name: "Cy F", payrollLink: "emp-77" });
  const b = await s.saveStaff(tl, "sup-a", id, { name: "Cy F", payrollLink: "emp-78" });
  assert.equal(a.id, b.id);
  assert.equal(b.payrollLink, "emp-78");
  await rejects(s.removeStaff(tl, "sup-a", b.id), /Field Guide/, 404);
});

await check("schedule: cleaned, saved, and a person's shifts show on their page", async () => {
  await rejects(s.saveSchedule(other, "sup-a", { classrooms: ["Rose"], shifts: [] }), /people at this school/, 403);
  await rejects(s.saveSchedule(tl, "sup-a", { classrooms: ["Rose", "Rose"] }), /same name/, 400);
  await rejects(s.saveSchedule(tl, "sup-a", { classrooms: ["Rose"], shifts: [{ label: "AM", start: "7", end: "12:00" }] }), /time/, 400);
  const saved = await s.saveSchedule(tl, "sup-a", {
    classrooms: ["Rose"], shifts: [{ key: "am", label: "Morning", start: "07:30", end: "12:30" }],
    cells: { "Rose|am|mon": [pat, pat, "bad"], "Gone|am|mon": [pat], "Rose|am|sun": [pat] },
  });
  assert.deepEqual(saved.cells, { "Rose|am|mon": [pat] });
  const g = await s.getSchedule(tl, "sup-a");
  assert.deepEqual(g.classrooms, ["Rose"]);
  const one = await s.getStaff(tl, "sup-a", pat);
  assert.deepEqual(one.person.name, "Pat Lee");
  assert.deepEqual(one.shifts, [{ classroom: "Rose", shift: "Morning", day: "mon" }]);
});

await check("hiring: stages, references, and Hired adds them to staff once", async () => {
  await rejects(s.addCandidate(other, "sup-a", { name: "Q" }), /people at this school/, 403);
  await rejects(s.addCandidate(tl, "sup-a", {}), /name/, 400);
  const c = await s.addCandidate(tl, "sup-a", { name: "Rae Kim", role: "Assistant guide", email: "Rae@Example.test" });
  assert.equal(c.stage, "applied");
  assert.equal(c.email, "rae@example.test");
  await rejects(s.saveCandidate(tl, "sup-a", c.id, { stage: "nope" }), /Unknown/, 400);
  const r = await s.saveCandidate(tl, "sup-a", c.id, { stage: "references", refs: [{ name: "Former boss", phone: "555", done: true }, { name: "" }] });
  assert.equal(r.candidate.refs.length, 1);
  assert.equal(r.hired, null);
  const h = await s.saveCandidate(tl, "sup-a", c.id, { stage: "hired" });
  assert.equal((h.hired as any).name, "Rae Kim");
  await s.saveCandidate(tl, "sup-a", c.id, { stage: "offer" });
  const again = await s.saveCandidate(tl, "sup-a", c.id, { stage: "hired" });
  assert.equal(again.hired, null, "not added twice");
  const l = await s.listCandidates(tl, "sup-a");
  assert.equal(l.candidates.length, 1);
  await rejects(s.listCandidates(other, "sup-a"), /people at this school/, 403);
});

await check("payroll: a known system, or another with a name; address must be https", async () => {
  await rejects(s.savePayroll(tl, "sup-a", { system: "nope" }), /from the list/, 400);
  await rejects(s.savePayroll(tl, "sup-a", { system: "other" }), /called/, 400);
  await rejects(s.savePayroll(tl, "sup-a", { system: "gusto", url: "http://x" }), /https/, 400);
  await rejects(s.savePayroll(other, "sup-a", { system: "gusto" }), /people at this school/, 403);
  const a = await s.savePayroll(tl, "sup-a", { system: "gusto" });
  assert.deepEqual(a.payrollHome, { label: "Gusto", url: "https://app.gusto.com" });
  const b = await s.getSettings(tl, "sup-a");
  assert.equal(b.payroll?.system, "gusto");
  assert.equal(s.payrollHome({ system: "other", other: "Justworks", url: "https://secure.example" })?.label, "Justworks");
});


// ---------- with Field Guide (a stand-in): staff added here become Field Guide people with a school role ----------
const FG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const FGP = (k: number) => `dddddddd-dddd-4ddd-8ddd-00000000000${k}`;
const FGR = (k: number) => `eeeeeeee-eeee-4eee-8eee-00000000000${k}`;
await asSystem(async (q) => {
  await q("DELETE FROM staff_members");
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Staff FG board', 'Acorn', 'tl1@school.org', $1) RETURNING id", [FG]);
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active') ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'", [b.id]);
});
const { setFieldGuideFetch } = await import("../fieldguide");
const { menuFor } = await import("../menu/service");
const team: any[] = [{ roleId: FGR(1), personId: FGP(1), name: "Tess Leader", firstName: "Tess", lastName: "Leader", email: "tl1@school.org", phone: null, role: "TL", startedOn: "2023-01-01", endedOn: null, current: true }];
const fgCalls: Array<{ method: string; path: string; body: any; actingFor: string | null; key: string | null }> = [];
let fgMode: "ok" | "down" | "notTl" = "ok";
let nextP = 2;
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const u = new URL(url);
  const path = u.pathname.replace("/api/integrations/mywildflower/v1", "");
  const body = init?.body ? JSON.parse(init.body) : null;
  fgCalls.push({ method: init.method, path, body, actingFor: init.headers["x-acting-for"] ?? null, key: init.headers["idempotency-key"] ?? null });
  const json = (status: number, x: unknown) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
  if (fgMode === "down") return json(503, { error: "Field Guide is restarting", code: "unavailable" });
  if (init.method === "GET" && path === `/schools/${FG}/team`) return fgMode === "notTl" ? json(403, { error: "Only the school's teacher leaders", code: "forbidden" }) : json(200, { team });
  if (init.method === "GET" && path === `/schools/${FG}/staff`) return json(200, { staff: team.filter((t) => t.current).map((t) => ({ personId: t.personId, name: t.name, role: t.role })) });
  if (init.method === "POST" && path === `/schools/${FG}/team`) {
    const old = body.person?.email && team.find((t) => t.email === body.person.email);
    if (old && old.current) return json(200, { ...old, added: false });
    const k = nextP++;
    const row = { roleId: FGR(k), personId: old?.personId ?? FGP(k), name: `${body.person.firstName} ${body.person.lastName}`.trim(), firstName: body.person.firstName, lastName: body.person.lastName,
      email: body.person.email ?? null, phone: body.person.phone ?? null, role: body.role, startedOn: body.startedOn ?? null, endedOn: null, current: true };
    team.push(row);
    return json(200, { ...row, added: true });
  }
  if (init.method === "PATCH" && path.startsWith("/school-roles/")) {
    const r = team.find((t) => t.roleId === path.split("/")[2]);
    if (!r) return json(404, { error: "no such role", code: "not_found" });
    if (r.role === "TL") return json(403, { error: "teacher leader", code: "teacher_leader_role" });
    if (body.role) r.role = body.role;
    if (body.startedOn !== undefined) r.startedOn = body.startedOn;
    if (body.endedOn !== undefined) { r.endedOn = body.endedOn; r.current = body.endedOn === null; }
    return json(200, r);
  }
  if (init.method === "PATCH" && path.startsWith("/people/")) return json(200, { id: path.split("/")[2] });
  return json(404, { error: "no such route", code: "not_found" });
}) as any);
const fgSchoolKey = (await menuFor(tl.userId)).schools.find((x) => x.boardId)?.key;

await check("Field Guide: adding staff creates the person and their school role there", async () => {
  assert.equal(fgSchoolKey, "sup-a", "the stand-in board links sup-a to Field Guide");
  const a = await s.addStaff(tl, "sup-a", { name: "Mina Park", email: "mina@example.org", phone: "555-0101", startOn: "2026-08-20", category: "Fellow", hours: "30", role: "Assistant guide" });
  const post = fgCalls.find((c) => c.method === "POST")!;
  assert.deepEqual(post.body, { person: { firstName: "Mina", lastName: "Park", email: "mina@example.org", phone: "555-0101" }, role: "Fellow", startedOn: "2026-08-20" });
  assert.equal(post.actingFor, "tl1@school.org");
  assert.equal(post.key, `staff-member:${a.id}`);
  assert.equal(a.fgPersonId, FGP(2));
  assert.equal(a.fgRoleId, FGR(2));
  const l = await s.listStaff(tl, "sup-a");
  assert.deepEqual(l.fieldGuide, { connected: true, linked: true, error: false, full: true });
  const mina = l.staff.find((x) => x.name === "Mina Park")!;
  assert.equal(mina.inFieldGuide, true); assert.equal(mina.category, "Fellow"); assert.equal(mina.role, "Assistant guide"); assert.equal(mina.hours, "30");
  assert.ok(l.staff.some((x) => x.name === "Tess Leader" && x.teacherLeader));
  await rejects(s.addStaff(tl, "sup-a", { name: "X", category: "TL" }), /Classroom staff, Fellow or Other/, 400);
});

await check("Field Guide: someone who left is kept here only; an unsent row goes on a teacher leader's next visit", async () => {
  const old = await s.addStaff(tl, "sup-a", { name: "Ola Gone", status: "former", endOn: "2024-06-01" });
  assert.equal(old.fgPersonId, null);
  fgMode = "down";
  const later = await s.addStaff(tl, "sup-a", { name: "Lee Later" });
  assert.equal(later.fgPersonId, null);
  assert.match(later.fgError, /restarting/);
  // Opening a search or delegating work cannot send the waiting person to another system.
  const { getFacility, assignFacility } = await import("../staff/facility");
  const roles = await import("../staff/roles");
  const start = fgCalls.length;
  assert.equal((await getFacility(tl, "sup-a")).rosterUnavailable, true);
  fgMode = "ok";
  const created = await roles.addRoles(tl, "sup-a", { fromCatalog: ["Facility"], startup: true });
  const f = await getFacility(tl, "sup-a");
  const request = { roleId: f.roleId!, duty: "program" as const, personKey: "fg:" + FGP(1), expectedRevision: 0 };
  fgMode = "down";
  await rejects(assignFacility(tl, "sup-a", request), /confirm the current staff/, 503);
  fgMode = "ok";
  const work = await assignFacility(tl, "sup-a", request);
  assert.equal(work.items[0].assignee?.name, "Tess Leader");
  assert.ok(fgCalls.slice(start).every((call) => call.method === "GET"));
  if (created.added.length) await roles.removeRole(tl, "sup-a", f.roleId!);
  const l = await s.listStaff(tl, "sup-a");
  const lee = l.staff.find((x) => x.name === "Lee Later")!;
  assert.equal(lee.inFieldGuide, true);
  assert.equal(lee.fgError, null);
  assert.equal(l.staff.find((x) => x.name === "Ola Gone")!.inFieldGuide, false);
  assert.equal(fgCalls.filter((c) => c.method === "POST" && c.body.person.firstName === "Ola").length, 0, "no stint without its dates");
});

await check("Field Guide: changes go there; former ends the role; teacher leaders' roles are Wildflower's", async () => {
  const l = await s.listStaff(tl, "sup-a");
  const mina = l.staff.find((x) => x.name === "Mina Park")!;
  fgCalls.length = 0;
  await s.saveStaff(tl, "sup-a", mina.id, { name: "Mina Park", category: "Other", status: "former", endOn: "2026-12-01", hours: "30" });
  const patch = fgCalls.find((c) => c.path === `/school-roles/${FGR(2)}`)!;
  assert.deepEqual(patch.body, { role: "Other", endedOn: "2026-12-01" });
  assert.equal(fgCalls.filter((c) => c.path.startsWith("/people/")).length, 0, "same name: no correction sent");
  const after = (await s.listStaff(tl, "sup-a")).staff.find((x) => x.name === "Mina Park")!;
  assert.equal(after.status, "former"); assert.equal(after.endOn, "2026-12-01");
  await s.saveStaff(tl, "sup-a", after.id, { name: "Mina Park-Lee", status: "former", endOn: "2026-12-01" });
  assert.deepEqual(fgCalls.find((c) => c.path === `/people/${FGP(2)}`)!.body, { firstName: "Mina", lastName: "Park-Lee" });
  await rejects(s.saveStaff(tl, "sup-a", `fg:${FGP(1)}`, { name: "Tess Leader", status: "former" }), /Support@/, 403);
});

await check("Field Guide: Hired adds the person there too", async () => {
  const c = await s.addCandidate(tl, "sup-a", { name: "Hal Hire", email: "hal@example.org", role: "Assistant" });
  const h = await s.saveCandidate(tl, "sup-a", c.id, { stage: "hired" });
  assert.ok((h.hired as any).fgPersonId, "the hire is in Field Guide");
  assert.ok(team.some((t) => t.email === "hal@example.org" && t.role === "Classroom Staff"));
});

await check("Field Guide: someone who isn't a teacher leader sees names only and can't change Field Guide", async () => {
  fgMode = "notTl";
  const l = await s.listStaff(tl, "sup-a");
  assert.equal(l.fieldGuide.full, false);
  const lee = l.staff.find((x) => x.name === "Lee Later")!;
  await rejects(s.saveStaff(tl, "sup-a", lee.id, { name: "Lee Later", status: "former" }), /teacher leaders/, 403);
  fgMode = "ok";
});

console.log(`staff: ${n} passed`);
process.exit(0);
