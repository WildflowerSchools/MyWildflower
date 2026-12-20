// Budgets: the planning exercises, versions (drafts are scenarios), comparing them, sending a complete plan and preserving historical
// tuition decisions as a resolution, the board's vote coming back as approval (and replacing
// the year's earlier approved budget), approval recorded by hand, revisions, and what Enrollment reads.
// Reuses support, calendar and menu tests’ stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/budget.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asSystem, asUser, migratePlatform } from "../db";
import { visionResult } from "../plan/vision";
import { compute, coverage, fromExercises, blankInputs, cleanInputs, staffingNeeds } from "../plan/model";

const s = await import("../plan/service");
const board = await import("../board/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), staff = P("staff.member@wildflowerschools.org"), other = P("other@example.org");
const boardId = await asSystem(async (q) => {
  await q("DELETE FROM plan_versions WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM plan_exercises WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Budget test board', 'Acorn', 'tl1@school.org', gen_random_uuid()) RETURNING id");
  // A school's board is the board with its Field Guide id, so the stub school carries that id.
  await q("ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS fg_school_id uuid");
  await q("ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS deleted_at timestamptz");
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [b.id]);
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active') ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'", [b.id]);
  return b.id;
});
const actor = { userId: tl.userId, email: tl.email, source: "web" as const };

await check("the model works out lines, totals and warnings", () => {
  const i = blankInputs();
  i.enrollment.programs = [{ name: "Primary", seats: 20, students: 22 }];
  i.tuition.rates = [{ program: "Primary", option: "Full day", annual: 12000 }];
  i.tuition.mix = { full: 50, moderate: 30, reduced: 20 }; i.tuition.moderateDiscount = 25; i.tuition.reducedDiscount = 50;
  i.staffing.positions = cleanInputs({ staffing: { positions: [{ role: "Teacher leader", count: 2, fte: 1, salary: 50000 }, { role: "Assistant", count: 1, fte: 0.5, salary: 0 }] } }).staffing.positions;
  i.staffing.payrollTaxPct = 10; i.staffing.benefitsPerFte = 1000;
  i.facilities.rentMonthly = 3000;
  const c = compute(cleanInputs(i));
  assert.equal(c.income[0].amount, 264000);
  assert.equal(c.income[1].amount, -264000 * 0.175);
  assert.equal(c.expenses.find((l) => l.name === "Salaries")!.amount, 100000);
  assert.equal(c.expenses.find((l) => l.name === "Payroll taxes and benefits")!.amount, 12500);
  assert.equal(c.expenses.find((l) => l.name === "Rent")!.amount, 36000);
  assert.equal(c.net, c.totalIncome - c.totalExpenses);
  assert.ok(c.warnings.some((w) => /seats/.test(w)) && c.warnings.some((w) => /salary/.test(w)));
  const clean = cleanInputs({ enrollment: { programs: [{ name: "x", seats: -5, students: "12" }] }, junk: 1 });
  assert.deepEqual(clean.enrollment.programs[0], { name: "x", seats: 0, students: 12, ageGroup: "preschool", rooms: 1 });
  assert.equal(clean.schedule.blocks.length, 5, "a plan without a schedule gets the usual day");
  assert.equal((clean as any).junk, undefined);
});

await check("ratios: each part of the day is checked against the rule, room by room, with floaters filling gaps", () => {
  const i = cleanInputs({
    enrollment: { programs: [{ name: "Primary", seats: 24, students: 24, ageGroup: "preschool", rooms: 1 }, { name: "Toddlers", seats: 10, students: 10, ageGroup: "toddler", rooms: 1 }] },
    schedule: { blocks: [{ name: "Before care", start: "7:30", end: "8:30", attendance: 25 }, { name: "Day", start: "08:30", end: "15:00", attendance: 100 }] },
    ratios: [{ ageGroup: "preschool", childrenPerAdult: 10, maxGroup: 20 }],
    staffing: { positions: [
      { role: "Guide", count: 2, room: "Primary", start: "08:00", end: "16:00" },
      { role: "Toddler guide", count: 1, room: "Toddlers", start: "08:30", end: "15:00" },
      { role: "Floater", count: 1, room: "", start: "07:30", end: "15:00" },
    ] },
  });
  let c = coverage(i);
  assert.deepEqual(c.missingRules, ["toddler"]);
  const day = c.rows.find((r) => r.block === "Day" && r.program === "Primary")!;
  assert.equal(day.need, 3); assert.equal(day.have, 2); assert.equal(day.groupOk, false, "24 in one room is over a group of 20");
  const before = c.rows.find((r) => r.block === "Before care" && r.program === "Primary")!;
  assert.equal(before.children, 6); assert.equal(before.need, 1); assert.equal(before.have, 0);
  assert.equal(c.hoursOpen, 7.5);
  i.ratios.push({ ageGroup: "toddler", childrenPerAdult: 7, maxGroup: 14 });
  i.enrollment.programs[0].rooms = 2;
  c = coverage(i);
  // Primary in two rooms of 12: 2 adults each = 4; it has 2 and the floater makes 3. Toddlers need 2, have 1.
  const b = c.blocks.find((x) => x.block === "Day")!;
  assert.equal(b.short, 3); assert.equal(b.floaters, 1); assert.equal(b.ok, false);
  const early = c.blocks.find((x) => x.block === "Before care")!;
  assert.equal(c.rows.find((r) => r.block === "Before care" && r.program === "Primary")!.rooms, 1, "six children use one room");
  assert.equal(early.short, 2); assert.equal(early.ok, false, "one floater can't cover two rooms");
  assert.match(staffingNeeds(i)[0], /Primary needs 1 from 07:30 to 08:30, 4 from 08:30 to 15:00/);
  assert.ok(compute(i).warnings.some((w) => /enough adults/.test(w)));
});

await check("exercises: only the school teacher leaders; answers kept to known questions; a first draft from them", async () => {
  await rejects(s.getExercises(other.userId, "sup-a"), /own school/, 403);
  const r = await s.saveExercises(tl, "sup-a", { schoolName: "Acorn", answers: { kind: "Independent", capacity: 24, firstYear: 2026, enrollmentByYear: [12, 18, 24], tuitionFull: 15000, tuitionModerate: 11250, tuitionReduced: 7500, mixFull: 60, mixModerate: 25, mixReduced: 15, salaryTL1: 52000, sqftIndoor: 35, rentPerSqft: 24, nonsense: "x" } });
  assert.equal(r.answers.capacity, 24);
  assert.equal((r.answers as any).nonsense, undefined);
  assert.equal(r.indoorSquareFeet, 1050);
  assert.equal(r.preview.students, 12);
  await rejects(s.getExercises(staff.userId, "sup-a"), /own school/, 403);
  const i = fromExercises(r.answers, 1);
  assert.equal(i.enrollment.programs[0].students, 18);
  assert.equal(i.tuition.moderateDiscount, 25);
  assert.equal(i.facilities.rentMonthly, 2100);
  const j = fromExercises({ ...r.answers, dayHours: "8:30 to 3:00", afterCare: "Yes, until 5:30, about a third", ratios: "1:10" }, 0);
  assert.deepEqual(j.schedule.blocks.map((b) => `${b.start}-${b.end}`), ["08:30-11:00", "11:00-15:00", "15:00-17:30"]);
  assert.equal(j.ratios[0].childrenPerAdult, 10);
});

let first: any, scenario: any;
await check("versions: from the exercises, blank, or a copy; others can't see or make them", async () => {
  first = await s.createVersion(tl, { schoolKey: "sup-a", schoolName: "Acorn", fiscalYear: 2027, from: "exercises" });
  assert.equal(first.status, "draft");
  assert.equal(first.inputs.enrollment.programs[0].students, 18, "2027 is the second year after opening in 2026");
  scenario = await s.createVersion(tl, { from: first.id, name: "Slower growth" });
  assert.equal(scenario.copiedFrom, first.id);
  assert.equal(scenario.fiscalYear, 2027);
  await rejects(s.createVersion(other, { schoolKey: "sup-a", from: "blank" }), /own school/, 403);
  await rejects(s.getVersion(other.userId, first.id), /No such/, 404);
  const list = await s.listVersions(tl.userId, "sup-a");
  assert.equal(list.versions.length, 2);
  assert.equal(list.boardId, boardId, "the school's board is found as the menu finds it");
});

await check("drafts change; compare shows them side by side", async () => {
  const inputs = { ...scenario.inputs, enrollment: { programs: [{ name: scenario.inputs.enrollment.programs[0].name, seats: 24, students: 14 }] } };
  const u = await s.updateVersion(tl.userId, scenario.id, { inputs, notes: "If we fill slowly" });
  assert.equal(u.computed.students, 14);
  const c = await s.compare(tl.userId, [first.id, scenario.id]);
  assert.deepEqual(c.versions.map((v: any) => v.summary.students), [18, 14]);
  await rejects(s.compare(tl.userId, [first.id]), /two to four/, 400);
});

async function reviewed(id: string) {
  return { scope: "plan", revision: (await s.getVersion(tl.userId, id)).revision, confirm: true };
}
await check("reject partial votes and preserve an existing tuition-only proposal through two migrations", async () => {
  for (const scope of ["budget","tuition", undefined]) {
    await rejects(s.sendToBoard(tl, first.id, { scope }), /complete plan/, 409);
    await rejects(s.recordDecision(tl, first.id, { scope, decision: "approved" }), /complete plan/, 409);
  }
  const legacy = await s.createVersion(tl, { from: first.id });
  const { id: tuitionRes } = await board.saveResolution(actor, boardId, { title: "Historical tuition", body: "Adopt the tuition schedule." });
  const sql = readFileSync(new URL("../sql/055_annual_outlook.sql", import.meta.url), "utf8");
  await asSystem(async q => {
    await q("UPDATE plan_versions SET tuition_status='proposed', scope='tuition', tuition_resolution_id=$2, board_id=$3, outlook=NULL WHERE id=$1", [legacy.id, tuitionRes, boardId]);
    await q(sql); await q(sql);
  });
  await rejects(s.updateVersion(tl.userId, legacy.id, { notes: "x" }), /gone to the board/, 409);
  await board.decideResolution(actor, boardId, tuitionRes, { status: "adopted", adoptedOn: "2026-11-20", votesYes: 2 });
  const v = await s.getVersion(tl.userId, legacy.id);
  assert.equal(v.tuitionStatus, "approved");
  assert.equal(v.wholePlan, false);
  await rejects(s.sendToBoard(tl, v.id, await reviewed(v.id)), /earlier tuition/, 409);
  assert.equal(v.tuitionApprovedOn, "2026-11-20");
  assert.equal(v.editable, true);
  const changed = { ...v.inputs, tuition: { ...v.inputs.tuition, rates: [{ program: "x", option: "", annual: 1 }] }, otherIncome: [{ name: "Grant", amount: 5000 }] };
  const u = await s.updateVersion(tl.userId, legacy.id, { inputs: changed });
  assert.equal(u.inputs.tuition.rates[0].annual, 15000, "the adopted schedule doesn't change");
  assert.equal(u.inputs.otherIncome[0].amount, 5000);
  const a = await s.adopted(tl.userId, "sup-a");
  assert.equal(a.years[0].tuition!.rates[0].annual, 15000);
  assert.equal(a.years[0].plan, null);
});

let approvedId: string;
await check("the budget goes to the board; withdraw takes it back; adopted makes it approved and locked", async () => {
  let r = await s.sendToBoard(tl, first.id, await reviewed(first.id));
  assert.equal(r.status, "proposed");
  assert.equal(r.tuitionStatus, "proposed");
  assert.equal(r.resolutionId, r.tuitionResolutionId);
  assert.equal(r.outlook?.years.length, 5);
  await rejects(board.saveResolution(actor, boardId, { id: r.resolution.id, body: "A different vote" }), /Withdraw/);
  r = await s.withdraw(tl, first.id);
  assert.equal(r.status, "draft");
  assert.ok(!(await board.listResolutions(tl.userId, boardId)).some((x: any) => /Operating budget/.test(x.title)), "its draft resolution is gone");
  r = await s.sendToBoard(tl, first.id, await reviewed(first.id));
  const res = (await board.listResolutions(tl.userId, boardId)).find((x: any) => x.id === r.resolution.id)!;
  assert.equal(res.effect, "plan");
  assert.match(res.body, /Total income/);
  assert.match(res.body, /five-year outlook/);
  assert.ok(!res.body.includes("52,000"));
  const before = r.outlook;
  await s.saveExercises(tl, "sup-a", { answers: { capacity: 25, firstYear: 2027, tuitionFull: 10000 } });
  await board.decideResolution(actor, boardId, r.resolution.id, { status: "adopted", adoptedOn: "2026-12-05", votesYes: 2 });
  const v = await s.getVersion(tl.userId, first.id);
  assert.equal(v.status, "approved");
  assert.equal(v.approvedOn, "2026-12-05");
  assert.deepEqual(v.outlook, before);
  assert.equal(v.wholePlan, true);
  assert.equal(v.factsToFieldGuide.length, 1);
  assert.equal(v.editable, false);
  await rejects(s.deleteVersion(tl.userId, first.id), /Only drafts/, 409);
  // Nobody gets round the server: the database refuses changes to a version that isn't a draft.
  const rows = await asUser(tl.userId, (q) => q("UPDATE plan_versions SET name = 'sneaky' WHERE id = $1 RETURNING id", [first.id]));
  assert.equal(rows.length, 0);
  await rejects(asUser(tl.userId, (q) => q("UPDATE plan_versions SET status = 'draft' WHERE id = $1", [first.id])), /permission denied/);
  approvedId = first.id;
  const a = await s.adopted(tl.userId, "sup-a");
  assert.equal(a.years[0].plan!.programs[0].students, 18);
});

await check("a revision of the approved budget, approved by hand, replaces it; scenarios can't be called revisions", async () => {
  await rejects(s.createVersion(tl, { from: scenario.id, revise: true }), /approved budget/, 400);
  const rev = await s.createVersion(tl, { from: approvedId, revise: true });
  assert.equal(rev.revises, approvedId);
  assert.match(rev.name, /Revision of/);
  await asSystem(async (q) => {
    await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'chair@board.test', 'director', 'manage', 'active') ON CONFLICT DO NOTHING", [boardId]);
    await q("UPDATE board_members SET access = 'view' WHERE board_id = $1 AND email = 'tl1@school.org'", [boardId]);
  });
  await rejects(s.sendToBoard(tl, rev.id, { ...await reviewed(rev.id), boardId }), /read this board/, 403);
  const d = await s.recordDecision(tl, rev.id, { ...await reviewed(rev.id), decision: "approved", approvedOn: "2026-11-02", note: "Approved at the November meeting" });
  assert.equal(d.status, "approved");
  assert.match(d.approvalNote, /November meeting/);
  const old = await s.getVersion(tl.userId, approvedId);
  assert.equal(old.status, "replaced");
  assert.equal(old.tuitionStatus, "replaced");
  const a = await s.adopted(tl.userId, "sup-a");
  assert.equal(a.years[0].plan!.versionId, rev.id);
  assert.equal(a.years[0].tuition!.versionId, rev.id);
});

await check("a resolution the board voted down comes back as not approved; a deleted one as a draft again", async () => {
  await asSystem((q) => q("UPDATE board_members SET access = 'manage' WHERE board_id = $1 AND email = 'tl1@school.org'", [boardId]));
  await rejects(s.sendToBoard(tl, scenario.id, { scope:"plan", confirm:true, revision: scenario.revision }), /changed/, 409);
  const choice = await reviewed(scenario.id);
  const outcomes = await Promise.allSettled([s.sendToBoard(tl, scenario.id, choice), s.sendToBoard(tl, scenario.id, choice)]);
  const accepted = outcomes.filter(o => o.status === "fulfilled");
  assert.equal(accepted.length, 1);
  const r = accepted[0].value;
  assert.equal((await board.listResolutions(tl.userId, boardId)).filter((x: any) => x.body.includes(scenario.id)).length, 1);
  await board.decideResolution(actor, boardId, r.resolution.id, { status: "failed" });
  assert.equal((await s.getVersion(tl.userId, scenario.id)).status, "not_approved");
  const again = await s.createVersion(tl, { from: scenario.id, name: "Try again" });
  const r2 = await s.sendToBoard(tl, again.id, await reviewed(again.id));
  await board.deleteResolution(actor, boardId, r2.resolution.id);
  const v = await s.getVersion(tl.userId, again.id);
  assert.equal(v.status, "draft");
  assert.equal(v.tuitionStatus, "draft");
  assert.equal(v.resolutionId, null);
  await s.deleteVersion(tl.userId, again.id);
});

await check("the board can't rescind the resolution that approved a budget; adopting a new one replaces it", async () => {
  const draft = await s.createVersion(tl, { from: scenario.id, name: "Adopted, then replaced" });
  const sent = await s.sendToBoard(tl, draft.id, await reviewed(draft.id));
  await board.decideResolution(actor, boardId, sent.resolution.id, { status: "adopted", adoptedOn: "2026-12-10", votesYes: 2 });
  assert.equal((await s.getVersion(tl.userId, draft.id)).status, "approved");
  for (const status of ["rescinded", "failed", "draft"]) await rejects(board.decideResolution(actor, boardId, sent.resolution.id, { status }), /can't be rescinded/, 409);
  const still = await s.getVersion(tl.userId, draft.id);
  assert.equal(still.status, "approved");
  assert.equal(still.approvedOn, "2026-12-10");
  const next = await s.createVersion(tl, { from: draft.id, name: "The new budget" });
  const sent2 = await s.sendToBoard(tl, next.id, await reviewed(next.id));
  await board.decideResolution(actor, boardId, sent2.resolution.id, { status: "adopted", adoptedOn: "2026-12-12", votesYes: 2 });
  assert.equal((await s.getVersion(tl.userId, next.id)).status, "approved");
  assert.equal((await s.getVersion(tl.userId, draft.id)).status, "replaced");
  // A resolution about anything else can still be rescinded.
  const other = await board.saveResolution(actor, boardId, { title: "Open a bank account", body: "Resolved, that the school opens an account.", method: "meeting" });
  await board.decideResolution(actor, boardId, other.id, { status: "adopted", adoptedOn: "2026-12-12", votesYes: 2 });
  assert.equal((await board.decideResolution(actor, boardId, other.id, { status: "rescinded" })).status, "rescinded");
});

await check("the age group follows the program's name or the ages the startup plan names; warnings say what the result rests on", () => {
  const toddlers = fromExercises({ program: "Toddler community: 12/15 months to 3 years", capacity: 8 });
  assert.equal(toddlers.enrollment.programs[0].ageGroup, "toddler");
  const named = fromExercises({ program: "Toddler community: 12/15 months to 3 years", programDetails: [["Program", "8", "21000"]] });
  assert.deepEqual(named.enrollment.programs.map((p) => [p.name, p.ageGroup]), [["Program", "toddler"]]);
  const i = blankInputs("independent");
  i.enrollment.programs = [{ name: "Primary (3 to 6)", seats: 12, students: 8, ageGroup: "preschool", rooms: 1 }];
  i.tuition.rates = [{ program: "Primary (3 to 6)", option: "Full day, 5 days", annual: 21000 }];
  i.staffing.positions = [];
  assert.ok(compute(i).warnings.some((w) => /not a surplus/.test(w)), "income with no costs is not called a surplus");
  i.staffing.positions = [{ role: "Teacher leader", count: 2, fte: 1, salary: 100000, room: "Primary (3 to 6)", start: "08:00", end: "16:00" }];
  assert.ok(compute(i).warnings.some((w) => /more than income/.test(w)), "a deficit is something to look at");
  i.staffing.positions[0].salary = 88000;
  i.fundraising.institutions = [{ name: "A funder", kind: "foundation", ask: 100000, likelihood: 50, status: "prospect", deadline: "", campaign: "", restricted: "no", note: "" }];
  assert.ok(compute(i).warnings.some((w) => /not awarded yet/.test(w)), JSON.stringify(compute(i).warnings));
});

await check("dated plan, cash, copy and outlook remain tied to one reviewed revision", async () => {
  const a = visionResult({ firstYear: 2031, capacity: 12, tuitionFull: 13500 }, null);
  const model = visionResult(a.answers, null, { ...a.vision, startupCosts: 5000, cash: { fiscalStartMonth: 1 } });
  await asSystem(q => q("UPDATE plan_exercises SET answers = $1, updated_at = now() WHERE school_key = 'sup-a'", [model.answers]));
  const annual = await s.createVersion(tl, { schoolKey: "sup-a", fiscalYear: 2031, from: "exercises" });
  assert.equal(annual.outlook!.years[0].startsOn, "2031-01-01");
  assert.equal(annual.outlook!.months!.length, 12);
  assert.equal(annual.outlook!.months![9].label, "Oct 2031");
  assert.equal(annual.outlook!.years[0].net, annual.summary.net);
  assert.equal(annual.summary.net, model.plan.years[0].net);
  assert.equal(annual.outlook!.months![11].closing, model.cash.years[0].closing);
  const updated = await s.updateVersion(tl.userId, annual.id, {
    revision: annual.revision, inputs: { ...annual.inputs, otherIncome: [{ name: "Extra", amount: 1000 }] },
  });
  assert.equal(updated.outlook!.years[0].totalIncome, model.plan.years[0].totalIncome + 1000);
  await rejects(s.updateVersion(tl.userId, annual.id, { revision: annual.revision, notes: "stale" }), /changed/, 409);
  const vote = await s.recordDecision(tl, annual.id, { ...await reviewed(annual.id), decision:"approved", approvedOn:"2025-11-10" });
  assert.equal(vote.effectiveFrom, "2031-01-01");
  const next = await s.createVersion(tl, { from: annual.id, fiscalYear: 2032 });
  assert.equal(next.inputs!.tuition.rates[0].annual, model.plan.years[1].fullTuition![0]);
  assert.equal(next.inputs!.otherIncome[0].amount, 1000);
  assert.equal(next.outlook!.years[1].startup, 0);
  assert.deepEqual(vote.outlook, (await s.getVersion(tl.userId, annual.id)).outlook);
  const blank = await s.createVersion(tl, { schoolKey: "sup-a", fiscalYear: 2032, from: "blank" });
  assert.equal((await s.compare(tl.userId, [annual.id, next.id, blank.id, scenario.id])).versions.length, 4);
  await rejects(s.sendToBoard(tl, blank.id, await reviewed(blank.id)), /planned places/, 409);
});

await asSystem(async (q) => {
  await q("DELETE FROM plan_versions WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM plan_exercises WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM board_boards WHERE id = $1", [boardId]);
});
console.log(`\n${n} annual plan checks passed`);
process.exit(0);
