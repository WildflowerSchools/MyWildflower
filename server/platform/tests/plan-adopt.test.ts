// What a board adopts goes to Field Guide as ratified school facts (a stand-in Field Guide here; nothing leaves the
// machine): which facts a plan and a tuition schedule carry, the date they take effect, sending for the person using
// the plan or else for the board's members, and waiting and trying again when Field Guide can't be reached.
// Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-adopt.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import { blankInputs } from "../plan/model";

const adopt = await import("../plan/adopt");
const s = await import("../plan/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), staff = P("staff.member@wildflowerschools.org");
const FG_SCHOOL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const boardId = await asSystem(async (q) => {
  await q("DELETE FROM plan_versions WHERE school_key = 'sup-a'");
  await q("DELETE FROM plan_exercises WHERE school_key = 'sup-a'");
  await q("ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS fg_school_id uuid");
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [FG_SCHOOL]);
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Adopt test board', 'Acorn', 'tl1@school.org', $1) RETURNING id", [FG_SCHOOL]);
  await q(`INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active'), ($1, 'treasurer@example.org', 'director', 'edit', 'active')
    ON CONFLICT (board_id, email) DO UPDATE SET kind = EXCLUDED.kind, access = EXCLUDED.access, status = 'active'`, [b.id]);
  return b.id;
});
await s.saveExercises(tl, "sup-a", { answers: { firstYear: 2027, capacity: 20, tuitionFull: 14000 } });
async function newPlan(fiscalYear: number) {
  const v: any = await s.createVersion(tl, { schoolKey: "sup-a", schoolName: "Acorn", fiscalYear, from: "blank" });
  return s.updateVersion(tl.userId, v.id, { inputs: plan() });
}

// A stand-in Field Guide that takes adoptions only from the people in `allowed`.
let mode: "ok" | "down" = "ok";
let fiscalEnd = 6;
let allowed = new Set(["tl1@school.org"]);
const sent: Array<{ path: string; body: any; actingFor: string | null }> = [];
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const path = url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "");
  const body = init?.body ? JSON.parse(init.body) : null;
  const actingFor = init?.headers?.["x-acting-for"] ?? null;
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (mode === "down") throw new TypeError("fetch failed");
  if (path === `/schools/${FG_SCHOOL}`) return json({ school: { legalEntity: { fiscalYearEndMonth: fiscalEnd } } });
  sent.push({ path, body, actingFor });
  if (path === `/schools/${FG_SCHOOL}/facts/adopt`) {
    if (!allowed.has(actingFor)) return json({ error: "not at school", code: "not_at_school" }, 403);
    return json({ effectiveFrom: body.effectiveFrom, adopted: Object.keys(body.facts), unchanged: [], skipped: [], facts: [] });
  }
  return json({ error: `unexpected ${path}`, code: "unexpected" }, 500);
}) as any);

function plan() {
  const i = blankInputs("independent");
  i.enrollment.programs = [{ name: "Primary", seats: 24, students: 20, ageGroup: "preschool", rooms: 1, tuitionOption: "Full day, 5 days" }];
  i.tuition.rates = [{ program: "Primary", option: "Full day, 5 days", annual: 14000 }, { program: "Primary", option: "Half day", annual: 9000 }];
  i.tuition.mix = { full: 60, moderate: 25, reduced: 15 };
  i.tuition.moderateDiscount = 20; i.tuition.reducedDiscount = 50;
  i.tuition.fees = [{ name: "After care", perStudent: 2500, students: 8 }];
  i.schedule.blocks = [
    { name: "Before care", start: "07:30", end: "08:30", attendance: 30 },
    { name: "Morning", start: "08:30", end: "12:00", attendance: 100 },
    { name: "Afternoon", start: "12:00", end: "15:00", attendance: 100 },
  ];
  i.ratios = [{ ageGroup: "preschool", childrenPerAdult: 10, maxGroup: 20 }];
  i.staffing.positions = [
    { role: "Teacher leader", count: 2, fte: 1, salary: 50000, room: "Primary", start: "08:00", end: "16:00" },
    { role: "Assistant", count: 1, fte: 1, salary: 35000, room: "Primary", start: "08:00", end: "16:00" },
  ];
  return i;
}

await check("a tuition schedule carries its rates, levels, mix and fees", () => {
  const f = adopt.tuitionFacts(plan());
  assert.deepEqual(f.tuitionSchedule, [["Primary", "Full day, 5 days", 14000], ["Primary", "Half day", 9000]]);
  assert.equal(f.tuitionFull, 14000);
  assert.equal(f.tuitionModerate, 11200);
  assert.equal(f.tuitionReduced, 7000);
  assert.deepEqual([f.mixFull, f.mixModerate, f.mixReduced], [60, 25, 15]);
  assert.equal(f.feeAfter, 2500);
  assert.equal(f.feeBefore, undefined);
  assert.deepEqual(adopt.tuitionFacts(blankInputs("independent")), {}, "no rates, nothing to adopt");
});

await check("a plan carries what the school is and its budget totals", () => {
  const f = adopt.budgetFacts(plan(), 2027);
  assert.equal(f.kind, "Independent");
  assert.equal(f.planFiscalYear, 2027);
  assert.equal(f.capacity, 24);
  assert.equal(f.planStudents, 20);
  assert.deepEqual(f.planPrograms, [["Primary", "Preschool (3 to 6)", "1", "24", "20"]]);
  assert.equal(f.staffTeacherLeaders, 2);
  assert.equal(f.staffAssistants, 1);
  assert.equal(f.dayHours, "8:30 to 3:00", "before care is not the school day");
  assert.equal(f.ratios, "Preschool (3 to 6): 1 adult to 10 children, groups up to 20");
  assert.ok((f.budgetIncome as number) > 0 && (f.budgetExpenses as number) > 0);
});

await check("facts take effect when the fiscal year starts, or on the day adopted during the year", () => {
  assert.equal(adopt.effectiveFrom(2027, "2027-04-20"), "2027-07-01");
  assert.equal(adopt.effectiveFrom(2026, "2026-12-14"), "2026-12-14");
  assert.equal(adopt.effectiveFrom(2027, null), "2027-07-01");
});

let versionId = "";
await check("recording the board's approval sends the plan and its tuition to Field Guide as the teacher leader", async () => {
  const v: any = await newPlan(2027);
  versionId = v.id;
  const r: any = await s.recordDecision(tl, v.id, { scope: "plan", revision: v.revision, confirm: true, decision: "approved", approvedOn: "2025-05-10" });
  const call = sent.at(-1)!;
  assert.equal(call.path, `/schools/${FG_SCHOOL}/facts/adopt`);
  assert.equal(call.actingFor, "tl1@school.org");
  assert.equal(call.body.effectiveFrom, "2027-07-01");
  assert.match(call.body.source, /annual plan 2027-28, adopted by the board/);
  assert.equal(call.body.facts.tuitionFull, 14000, "the tuition schedule went with the budget");
  assert.equal(call.body.facts.planStudents, 20);
  assert.deepEqual(r.factsToFieldGuide.map((x: any) => x.state), ["written"]);
});

await check("when Field Guide can't be reached the adoption waits, and is sent later", async () => {
  await asSystem((q) => q("DELETE FROM plan_fact_writes WHERE version_id = $1", [versionId]));
  const v: any = await newPlan(2028);
  mode = "down";
  const r: any = await s.recordDecision(tl, v.id, { scope: "plan", revision: v.revision, confirm: true, decision: "approved", approvedOn: "2025-02-01" });
  assert.equal(r.factsToFieldGuide[0].state, "waiting");
  assert.match(r.factsToFieldGuide[0].message, /could not be reached/);
  mode = "ok";
  const attempts = sent.length;
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id=NULL WHERE external_identifier='sup-a'"));
  assert.equal(await adopt.sendAdoptions(), 0);
  assert.equal(sent.length, attempts, "a missing school link leaves the ratification pending");
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id=$1 WHERE external_identifier='sup-a'", [FG_SCHOOL]));
  const retried = await Promise.all([adopt.sendAdoptions(), adopt.sendAdoptions()]);
  assert.equal(retried[0] + retried[1], 1);
  const call = sent.at(-1)!;
  assert.equal(call.body.facts.planStudents, 20, "a retry still carries both parts");
  assert.equal(call.body.facts.tuitionFull, 14000);
  assert.equal(call.body.effectiveFrom, "2028-07-01");
  assert.equal((await s.getVersion(tl.userId, v.id) as any).factsToFieldGuide[0].state, "written");
  assert.equal(await adopt.sendAdoptions(), 0, "nothing left to send");
});

await check("a changed calendar must be reviewed, then the new effective date survives", async () => {
  const v = await newPlan(2031);
  fiscalEnd = 12;
  const vote = { scope:"plan", confirm: true, decision:"approved", approvedOn:"2025-05-01", revision:v.revision };
  await assert.rejects(s.recordDecision(tl, v.id, vote), /fiscal calendar/);
  const updated = await s.updateVersion(tl.userId, v.id, { revision:v.revision, attachOutlook:true });
  const r = await s.recordDecision(tl, v.id, { ...vote, revision: updated.revision });
  assert.equal(r.effectiveFrom, "2031-01-01");
  assert.equal(sent.at(-1)!.body.effectiveFrom, r.effectiveFrom);
  fiscalEnd = 6;
});

await check("a support role alone cannot read or approve a plan", async () => {
  const v = await newPlan(2029);
  await assert.rejects(s.recordDecision(staff, v.id, { scope: "plan", revision: v.revision, confirm: true, decision: "approved", approvedOn: "2025-06-01" }), /No such/);
  assert.equal((await s.getVersion(tl.userId, v.id)).status, "draft");
});

await check("nobody Field Guide accepts: it keeps waiting, with the reason", async () => {
  const v: any = await newPlan(2030);
  allowed = new Set();
  await s.recordDecision(tl, v.id, { scope: "plan", confirm: true, revision: v.revision, decision: "approved", approvedOn: "2025-02-01" });
  const st = (await s.getVersion(tl.userId, v.id) as any).factsToFieldGuide[0];
  assert.equal(st.state, "waiting");
  assert.match(st.message, /teacher leaders/);
  allowed = new Set(["tl1@school.org"]);
});

console.log(`${n} checks passed`);
process.exit(0);
