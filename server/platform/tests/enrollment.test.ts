// Enrollment for schools without Transparent Classroom: only the school's own people see its families,
// stages and forms, the public application (honeypot, closed, program check, equity questions only when
// asked and not a charter) and the notify email carrying no family details. Reuses support.test.ts's stub
// MyWildflower users and schools (tl1@school.org is at sup-a). Run: DATABASE_URL=... npx tsx server/platform/tests/enrollment.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setMailer, type Mail } from "../mail";

const sent: Mail[] = [];
setMailer(async (m) => { sent.push(m); });
const s = await import("../enrollment/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => { await q("DELETE FROM enrollment_children"); await q("DELETE FROM enrollment_settings"); });
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): s.Person => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), other = P("other@example.org");

let slug = "";
await check("settings: only the school's people; a public link is made once", async () => {
  await rejects(s.saveSettings(other, "sup-a", { schoolName: "Acorn" }), /people at this school/, 403);
  const a = await s.saveSettings(tl, "sup-a", { schoolName: "Wildflower Acorn Montessori", accepting: true, programs: ["Primary", "Toddler"], sessions: ["2027-28"], notifyEmail: "Hello@Acorn.test" });
  assert.match(a.slug, /^acorn-montessori-[0-9a-f]{6}$/);
  assert.equal(a.notifyEmail, "hello@acorn.test");
  const b = await s.saveSettings(tl, "sup-a", { schoolName: "Renamed", accepting: true, programs: ["Primary", "Toddler"], sessions: ["2027-28"], notifyEmail: "hello@acorn.test", charter: true });
  assert.equal(b.slug, a.slug, "renaming keeps the link");
  slug = a.slug;
});

let childId = "";
await check("an inquiry, then accepted: forms appear and every step is on the timeline", async () => {
  await rejects(s.addChild(other, "sup-a", { childName: "X" }), /people at this school/, 403);
  await rejects(s.addChild(tl, "sup-a", {}), /child's name/, 400);
  childId = (await s.addChild(tl, "sup-a", { childName: "Ada", guardian1: { name: "Pat", email: "pat@fam.test" }, program: "Primary" })).id;
  let c = await s.getChild(tl, childId);
  assert.equal(c.child.stage, "inquiry");
  assert.equal(c.forms.length, 0);
  await s.updateChild(tl, childId, { stage: "visit", visitOn: "2027-01-15" });
  await s.updateChild(tl, childId, { stage: "accepted" });
  await s.setForm(tl, childId, "enrollment_agreement", "received");
  await rejects(s.setForm(tl, childId, "nope", "received"), /Unknown form/, 400);
  await s.addNote(tl, childId, { note: "Loved the visit" });
  c = await s.getChild(tl, childId);
  assert.equal(c.child.stage, "accepted");
  assert.equal(c.child.visitOn, "2027-01-15");
  assert.equal(c.forms.length, 7);
  assert.equal(c.forms[0].formKey, "enrollment_agreement");
  assert.equal(c.forms[0].status, "received");
  assert.deepEqual(c.events.map((e: any) => e.kind).reverse(), ["created", "stage", "stage", "form", "note"]);
  const board = await s.getBoard(tl, "sup-a");
  assert.equal(board.children.length, 1);
  assert.equal(board.children[0].formsDone, 1);
  assert.equal(board.children[0].formsTotal, 7);
});

await check("someone at another school, or none, can't see or change a family", async () => {
  await rejects(s.getBoard(other, "sup-a"), /people at this school/, 403);
  await rejects(s.getChild(other, childId), /Not found/, 404);
  await rejects(s.updateChild(other, childId, { stage: "enrolled" }), /Not found/, 404);
  await rejects(s.setForm(other, childId, "media_release", "received"), /Not found/, 404);
  assert.equal((await s.getChild(tl, childId)).child.stage, "accepted");
});

await check("the public application: honeypot, program check, charter skips equity, email has no family details", async () => {
  const pub = await s.publicSchool(slug);
  assert.equal(pub.schoolName, "Renamed");
  assert.equal((pub as any).notifyEmail, undefined, "the public page doesn't show the school's email");
  await rejects(s.publicSchool("no-such-school"), /doesn't exist/, 404);
  sent.length = 0;
  await s.apply(slug, { website: "spam", childName: "Bot" }, "https://app.test");
  await rejects(s.apply(slug, { childName: "Bo", guardian1: { name: "Sam" } }, "https://app.test"), /email address is needed/, 400);
  await rejects(s.apply(slug, { childName: "Bo", program: "Elementary", guardian1: { name: "Sam", email: "sam@fam.test" } }, "https://app.test"), /school's programs/, 400);
  await s.apply(slug, { childName: "Bo", program: "Toddler", homeLanguage: "Spanish", raceEthnicity: ["White", "made up"], guardian1: { name: "Sam", email: "sam@fam.test" } }, "https://app.test");
  const board = await s.getBoard(tl, "sup-a");
  assert.equal(board.children.length, 2, "the honeypot one was not kept");
  const bo = board.children.find((c: any) => c.childName === "Bo")!;
  assert.equal(bo.stage, "applied");
  assert.equal(bo.cameFrom, "application");
  const full = await s.getChild(tl, bo.id);
  assert.equal(full.child.homeLanguage, "Spanish");
  assert.deepEqual(full.child.raceEthnicity, [], "a charter school doesn't ask");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "hello@acorn.test");
  assert.ok(!/Bo|Sam|sam@fam/.test(sent[0].subject + sent[0].text + sent[0].html), "no family details in the email");
  assert.ok(sent[0].text.includes(`/school/sup-a/enrollment/${bo.id}`));
});

await check("equity questions kept when asked and not a charter; closed schools refuse", async () => {
  await s.saveSettings(tl, "sup-a", { accepting: true, programs: [], sessions: [], askEquity: true, charter: false });
  await s.apply(slug, { childName: "Cy", raceEthnicity: ["White", "made up"], guardian1: { name: "Lee", email: "lee@fam.test" } }, "https://app.test");
  const cy = (await s.getBoard(tl, "sup-a")).children.find((c: any) => c.childName === "Cy")!;
  assert.deepEqual((await s.getChild(tl, cy.id)).child.raceEthnicity, ["White"]);
  await s.saveSettings(tl, "sup-a", { accepting: false });
  await rejects(s.apply(slug, { childName: "Di", guardian1: { name: "Lee", email: "lee@fam.test" } }, "https://app.test"), /isn't taking applications/, 409);
});

await check("admissions system: a choice, Transparent Classroom closes the page, after-submit page is https only", async () => {
  await rejects(s.saveSettings(tl, "sup-a", { admissions: "carrier pigeon" }), /Transparent Classroom/, 400);
  await rejects(s.saveSettings(tl, "sup-a", { admissions: "mywildflower", afterSubmitUrl: "javascript:alert(1)" }), /https/, 400);
  const tc = await s.saveSettings(tl, "sup-a", { admissions: "transparent_classroom", accepting: true });
  assert.equal(tc.admissions, "transparent_classroom"); assert.equal(tc.accepting, false);
  const mw = await s.saveSettings(tl, "sup-a", { admissions: "mywildflower", accepting: true, afterSubmitUrl: "https://acorn.test/thanks" });
  assert.equal(mw.accepting, true); assert.equal(mw.afterSubmitUrl, "https://acorn.test/thanks");
  assert.equal((await s.publicSchool(mw.slug)).afterSubmitUrl, "https://acorn.test/thanks");
  const oth = await s.saveSettings(tl, "sup-a", { admissions: "other", admissionsOther: "Paper forms" });
  assert.equal(oth.admissionsOther, "Paper forms");
});

await check("re-enrollment likelihood and stage weights: allowed values only, people at the school only", async () => {
  const id = (await s.addChild(tl, "sup-a", { childName: "Returning Ruth", stage: "enrolled", reenrollPct: 75 })).id;
  let b = await s.getBoard(tl, "sup-a");
  assert.equal(b.children.find((c: any) => c.id === id)!.reenrollPct, 75);
  await s.updateChild(tl, id, { reenrollPct: 25 });
  await rejects(s.updateChild(tl, id, { reenrollPct: 30 }), /0%, 25%/, 400);
  await s.updateChild(tl, id, { reenrollPct: null });
  b = await s.getBoard(tl, "sup-a");
  assert.equal(b.children.find((c: any) => c.id === id)!.reenrollPct, null);
  const w = await s.saveWeights(tl, "sup-a", { inquiry: 5, applied: "60" });
  assert.deepEqual(w.stageWeights, { inquiry: 5, visit: 25, applied: 60, accepted: 80, waitlist: 20 });
  await rejects(s.saveWeights(tl, "sup-a", { visit: 120 }), /0 to 100/, 400);
  await rejects(s.saveWeights(other, "sup-a", { visit: 10 }), /people at this school/, 403);
});

await check("tuition per child per year, the billing plan and form documents: checked, school's people only", async () => {
  const t = await import("../enrollment/tuition");
  await rejects(t.saveTuition(tl, childId, { schoolYear: "2027", level: "full" }), /school year/, 400);
  await rejects(t.saveTuition(tl, childId, { schoolYear: "2027-28", level: "custom" }), /yearly amount/, 400);
  await rejects(t.saveTuition(other, childId, { schoolYear: "2027-28", level: "full" }), /isn't here/, 404);
  await t.saveTuition(tl, childId, { schoolYear: "2027-28", rate: "Primary · Full day, 5 days", level: "moderate", annual: 9800 });
  const again = await t.saveTuition(tl, childId, { schoolYear: "2027-28", rate: "Primary · Full day, 5 days", level: "custom", annual: "7500.5" });
  assert.equal(again.annual, 7500.5);
  const list = await t.listTuition(tl, "sup-a", "2027-28");
  assert.equal(list.tuition.length, 1);
  assert.equal((await t.listTuition(tl, "sup-a", "2026-27")).tuition.length, 0);
  await rejects(t.listTuition(other, "sup-a", "2027-28"), /people at this school/, 403);

  const b = await t.saveBilling(tl, "sup-a", { schoolYear: "2027-28", installments: 10, firstDue: "2027-08-01", dueDay: 1, deposit: 500, lateFee: 25, siblingPct: 10 });
  assert.equal(b.billing["2027-28"].installments, 10);
  await t.saveBilling(tl, "sup-a", { schoolYear: "2028-29", installments: 12 });
  const b2 = await t.saveBilling(tl, "sup-a", { schoolYear: "2027-28", installments: 2 });
  assert.deepEqual(Object.keys(b2.billing).sort(), ["2027-28", "2028-29"], "each year kept");
  await rejects(t.saveBilling(tl, "sup-a", { schoolYear: "2027-28", installments: 7 }), /1, 2, 10 or 12/, 400);
  await rejects(t.saveBilling(other, "sup-a", { schoolYear: "2027-28" }), /people at this school/, 403);

  const f = await t.saveFormDocs(tl, "sup-a", { media_release: { used: false }, nope: { used: true } });
  assert.deepEqual(f.formDocs, { media_release: { used: false, docId: null } });
  await rejects(t.saveFormDocs(tl, "sup-a", { enrollment_agreement: { docId: "00000000-0000-0000-0000-000000000000" } }), /school's documents/, 400);
});

await check("enrollment snapshots: today's numbers saved, last week's returned, school's people only", async () => {
  const sn = await import("../enrollment/snapshots");
  await asSystem((q) => q("DELETE FROM enrollment_snapshots"));
  await rejects(sn.saveSnapshot(other, "sup-a", { yearLabel: "2027-28", numbers: {} }), /people at this school/, 403);
  await rejects(sn.saveSnapshot(tl, "sup-a", { yearLabel: "next year", numbers: {} }), /school year/, 400);
  await rejects(sn.saveSnapshot(tl, "sup-a", { yearLabel: "2027-28", numbers: { inquiry: -1 } }), /number/, 400);
  let r = await sn.saveSnapshot(tl, "sup-a", { yearLabel: "2027-28", numbers: { inquiry: 4, total: 21.25, junk: 9 } });
  assert.deepEqual(r.numbers, { inquiry: 4, total: 21.25 });
  assert.equal(r.previous, null);
  await asSystem((q) => q(`INSERT INTO enrollment_snapshots (school_key, year_label, taken_on, numbers) VALUES
    ('sup-a', '2027-28', current_date - 9, '{"inquiry": 2}'), ('sup-a', '2027-28', current_date - 3, '{"inquiry": 3}'), ('sup-a', '2026-27', current_date - 8, '{"inquiry": 7}')`));
  r = await sn.saveSnapshot(tl, "sup-a", { yearLabel: "2027-28", numbers: { inquiry: 5 } });
  assert.deepEqual((r.previous as any).numbers, { inquiry: 2 }, "the latest from a week or more ago, same year");
  const rows = await asSystem((q) => q("SELECT count(*)::int AS n FROM enrollment_snapshots WHERE taken_on = current_date"));
  assert.equal(rows[0].n, 1, "one row a day");
});

console.log(`${n} passed`);
process.exit(0);
