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

console.log(`staff: ${n} passed`);
process.exit(0);
