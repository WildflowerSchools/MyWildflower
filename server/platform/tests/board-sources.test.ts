// Throwaway database only, after support.test.ts supplies the two example schools.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { asSystem, asUser, closePlatformPool, migratePlatform } from "../db";
import { blankInputs, cleanInputs, compute } from "../plan/model";
import { readBoardSources } from "../finance/boardSources";

await migratePlatform();
const [teacher, other] = await asSystem(q => q<{ user_id: string }>(
  "SELECT user_id FROM platform_identities WHERE provider='email' AND subject IN ('901','904') ORDER BY subject"));
const fy = 2018;
const start = "2018-09-01";
const through = "2018-11-30";
const read = (choice?: string, user = teacher) =>
  asUser(user.user_id, q => readBoardSources(q, "sup-a", fy, through, choice, start));
const hidden = "Private example";
const input = blankInputs();
const program = input.enrollment.programs[0];
Object.assign(program, { name: hidden, ageGroup: hidden, students: 8, seats: 10 });
input.tuition.rates.push({ program: hidden, option: "Day", annual: 10000 });
input.tuition.mix = { full: 50, moderate: 25, reduced: 0, voucher: 25 };
input.tuition.moderateDiscount = 20;
input.tuition.fees.push({ name: "Aftercare", perStudent: 500, students: 3 });
input.publicFunding = [
  { name: "Per pupil", students: 8, perStudent: 3500 },
  { name: "Teacher grant", students: 1, perStudent: 500 },
  { name: "Food reimbursement", students: 8, perStudent: 250 },
];
input.staffing.positions[0].personName = hidden;
input.staffing.positions[0].salary = 40000;
input.staffing.positions[1].fte = 0.5;
input.staffing.payrollTaxPct = 10;
input.facilities.rentMonthly = 1200;
input.facilities.utilitiesMonthly = 300;
input.otherIncome.push({ name: "Tuition (full rates)", amount: 100 });
input.fundraising.people.push({ name: hidden, ask: 1200, likelihood: 80, campaign: hidden, month: "", note: hidden });
const plans: string[] = [];
const children: string[] = [];
async function version(status: string, income: number, on: string | null = null, key = "sup-a", year = fy) {
  const id = randomUUID();
  plans.push(id);
  const inputs = { ...input, otherIncome: [{ name: "Tuition (full rates)", amount: income }] };
  await asSystem(q => q(`INSERT INTO plan_versions
    (id,school_key,fiscal_year,name,notes,inputs,status,approved_on,created_by)
    VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8)`, [id, key, year, hidden, inputs, status, on, teacher.user_id]));
  return id;
}
async function enrolled(on: string | null, recorded: string, level: string, year = "2018-19") {
  const id = randomUUID();
  children.push(id);
  await asSystem(async q => {
    await q(`INSERT INTO enrollment_children
      (id,school_key,stage,child_name,birthday,session,tc_classroom,start_on,stage_changed_at,created_at,updated_at)
      VALUES ($1,'sup-a','enrolled',$2,'2015-10-02',$3,$2,$4,$5,$5,$5)`, [id, hidden, year, on, recorded]);
    await q(`INSERT INTO enrollment_tuition (child_id,school_year,level,updated_at)
      VALUES ($1,$2,$3,$4)`, [id, year, level, recorded]);
  });
}

try {
  const original = await version("replaced", 100, "2018-06-01");
  await version("replaced", 200, "2018-08-01");
  const ratified = await version("approved", 300, "2018-09-01");
  await version("approved", 1000, "2017-04-10", "sup-a", fy - 1);
  await version("proposed", 1000);
  await version("not_approved", 1000);
  const elsewhere = await version("draft", 1000, null, "sup-b");
  const base = await read();
  assert.equal(base.original?.id, original);
  assert.equal(base.ratified?.id, ratified);
  assert.equal(base.original?.net, compute(cleanInputs(input)).net);
  assert.equal(base.ratified?.net, compute(cleanInputs(input)).net + 200);
  assert.equal(base.original?.studentEarnings, 56000 + 28000 + 1500);
  assert.equal(base.original?.fundraising, 960);
  assert.equal(base.original?.fte, 1.5);
  assert.equal(base.original?.lines.personnel, 44000);
  assert.equal(base.original?.lines.facilities, 18000);
  assert.equal(base.original?.subsidyPct, 25);
  assert.equal(base.original?.supportPct, 50);
  assert.equal(base.actualFte, null);
  assert.equal(base.loans, null);
  assert.equal(base.forecast, null);
  assert.deepEqual(base.enrollment.map(m => m.students), [null, null, null]);

  const first = await version("draft", 400);
  await asSystem(q => q("UPDATE plan_versions SET tuition_status='approved', scope='tuition' WHERE id=$1", [first]));
  assert.equal((await read()).forecast, null);
  assert.equal((await read(first)).forecast?.id, first);
  assert.equal((await read(elsewhere)).forecast, null);
  const second = await version("draft", 500);
  const split = await read();
  assert.equal(split.forecast, null);
  assert.equal(split.ratified?.id, ratified);
  assert.deepEqual(split.forecastChoices.map(v => v.id).sort(), [first, second].sort());
  assert.equal((await read(first)).forecast?.id, first);
  assert.equal((await read(second)).forecast?.id, second);
  assert.equal((await read(original)).forecast, null);

  await enrolled("2018-09-05", "2018-09-02", "full");
  await enrolled("2018-10-20", "2018-10-01", "reduced");
  await enrolled("2018-12-05", "2018-09-02", "full");
  await enrolled("2019-09-01", "2018-09-02", "full", "2019-20");
  const observed = await read(first);
  assert.deepEqual(observed.enrollment.map(m => [m.month, m.students, m.supportPct]),
    [["2018-09", 1, 0], ["2018-10", 2, 50], ["2018-11", 2, 50]]);
  assert.deepEqual(observed.enrollment[1].ages, [{ label: "3–5", students: 2 }]);
  assert.deepEqual(observed.enrollment[1].classrooms, [{ label: "Classroom 1", students: 2 }]);
  assert.ok(!JSON.stringify(observed).includes(hidden));
  const denied = await read(first, other);
  assert.equal(denied.ratified, null);
  assert.equal(denied.forecastChoices.length, 0);
  assert.ok(denied.enrollment.every(m => m.students === null));
  await enrolled("2018-09-07", "2018-11-15", "custom");
  const changed = await read();
  assert.deepEqual(changed.enrollment.map(m => m.students), [null, null, 3]);
  assert.equal(changed.enrollment[2].supportPct, null);
  await enrolled(null, "2018-11-05", "moderate");
  assert.equal((await read()).enrollment[2].students, null);
  console.log("ok budget history, draft selection, real enrollment cutoffs, aggregate privacy, school scope");
} finally {
  await asSystem(async q => {
    await q("DELETE FROM enrollment_children WHERE id=ANY($1::uuid[])", [children]);
    await q("DELETE FROM plan_versions WHERE id=ANY($1::uuid[])", [plans]);
  });
  await closePlatformPool();
}
