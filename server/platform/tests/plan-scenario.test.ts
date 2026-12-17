// "Test a change" on an annual plan (../plan/scenario.ts): the arithmetic the outside review asked the build to
// reproduce, and the inputs it must refuse. No database.
// Run: npx tsx server/platform/tests/plan-scenario.test.ts

import assert from "node:assert/strict";
import { blankInputs, cleanInputs, compute, type Inputs } from "../plan/model";
import { ScenarioError, applyChange, changeName, draftInputs, testChange } from "../plan/scenario";

let n = 0; const check = (name: string, fn: () => void) => { fn(); n++; console.log("ok", name); };
const refuses = (fn: () => unknown, re: RegExp) => assert.throws(fn, (e: any) => e instanceof ScenarioError && e.status === 400 && re.test(e.message));

// The review's synthetic school: twenty full-time places at $1,000 net for each of ten teaching months, collected that
// month; $19,000 of costs every month, of which the space is $30,000 a year; $20,000 on hand at the start of September.
function school(): Inputs {
  const i = blankInputs("independent");
  i.enrollment.programs = [{ name: "Primary", seats: 20, students: 20, ageGroup: "preschool", rooms: 1 }];
  i.tuition.rates = [{ program: "Primary", option: "Full day, 5 days", annual: 10000 }];
  i.tuition.mix = { full: 100, moderate: 0, reduced: 0, voucher: 0 };
  i.tuition.fees = []; i.publicFunding = []; i.otherIncome = [];
  i.staffing = { positions: [], payrollTaxPct: 0, benefitsPerFte: 0 };
  i.facilities = { rentMonthly: 2500, rentMonths: 12, utilitiesMonthly: 0, otherAnnual: 0, squareFeet: 0 };
  i.otherExpenses = [{ name: "Everything else", amount: 198000, group: "other" }];
  i.fundraising = { campaigns: [], people: [], institutions: [] };
  return cleanInputs(i);
}
const cash = { startingCash: 20000, firstMonth: 9, teachingMonths: 10 };
const firstThree = (p: ReturnType<typeof testChange>, key: "before" | "after") => p.months!.slice(0, 3).map((m) => m[key]);
const sixteen = { students: [{ program: "Primary", students: 16 }] };

check("the baseline is the plan itself", () => {
  const c = compute(school());
  assert.equal(c.totalIncome, 200000); assert.equal(c.totalExpenses, 228000);
  const p = testChange(school(), {}, cash);
  assert.deepEqual(firstThree(p, "before"), [21000, 22000, 23000]);
  assert.deepEqual(firstThree(p, "after"), [21000, 22000, 23000]);
  assert.deepEqual(p.months!.slice(0, 3).map((m) => m.label), ["September", "October", "November"]);
  assert.equal(p.before.spaceShare, 15);
  assert.equal(p.before.guidelineCost, 32000); assert.equal(p.before.overGuideline, 0); // $2,000 under the guideline
  assert.equal(p.sentences.some((s) => /\$2,000 under it/.test(s)), true);
});

check("sixteen children, continuing", () => {
  const p = testChange(school(), sixteen, cash);
  assert.deepEqual(firstThree(p, "after"), [17000, 14000, 11000]);
  assert.equal(p.after.yearIncome, 160000);
  assert.equal(p.after.spaceShare, 18.75);
  assert.equal(p.after.guidelineCost, 25600); assert.equal(p.after.overGuideline, 4400);
  assert.equal(p.after.income, 160000); assert.equal(p.after.net, -68000);
  assert.match(p.sentences[0], /planned for 20 children\. With 16, 4 places would be empty, and you'd collect \$4,000 less in each month/);
  assert.equal(p.sentences.some((s) => /By the end of November you'd have \$11,000 instead of \$23,000/.test(s)), true);
  assert.equal(p.sentences.some((s) => /18\.75% of a full year's income \(15% in the plan\)\. The guideline is 16%\. To fit, the space could cost \$25,600 a year: ask about \$4,400 less/.test(s)), true);
  assert.equal(p.cautions.some((s) => /Staff and pay are unchanged/.test(s)), true);
  assert.equal(p.cautions.some((s) => /licensing office/.test(s)), true);
});

check("opening in October: the year loses one month, later years nothing", () => {
  const p = testChange(school(), { openLateMonths: 1 }, cash);
  assert.deepEqual(firstThree(p, "after"), [1000, 2000, 3000]);
  assert.equal(p.oneTime.openingLate, 20000);
  assert.equal(p.after.income, 180000);
  assert.equal(p.after.yearIncome, 200000); assert.equal(p.after.spaceShare, 15);
  assert.equal(p.after.expenses, 228000); // rent, pay and the rest carry on
});

check("one child stops paying in October, this year only", () => {
  const p = testChange(school(), { leaving: { children: 1, afterMonth: 1 } }, cash);
  assert.deepEqual(firstThree(p, "after"), [21000, 21000, 21000]);
  assert.equal(p.oneTime.leaving, 9000);
  assert.equal(p.after.students, 20); assert.equal(p.after.spaceShare, 15);
});

check("late and sixteen together: no double loss in September", () => {
  const p = testChange(school(), { ...sixteen, openLateMonths: 1 }, cash);
  assert.deepEqual(firstThree(p, "after"), [1000, -2000, -5000]);
  // the synthetic school spends $28,000 more than it takes in over a year, so even the plan runs short by August
  assert.equal(p.firstShort!.after, "October"); assert.equal(p.firstShort!.before, "August");
  assert.equal(p.oneTime.openingLate, 16000);
  assert.equal(p.after.spaceShare, 18.75);
  assert.equal(p.sentences.some((s) => /first run short at the end of October/.test(s)), true);
});

check("late and leaving together: a child who has not started is not counted twice", () => {
  const p = testChange(school(), { openLateMonths: 2, leaving: { children: 1, afterMonth: 1 } }, cash);
  assert.equal(p.oneTime.openingLate, 40000);
  assert.equal(p.oneTime.leaving, 8000); // the eight months left after opening
  assert.equal(p.after.income, 200000 - 48000);
});

check("a different rent", () => {
  const p = testChange(school(), { rentMonthly: 2000 }, cash);
  assert.equal(p.after.spaceCost, 24000); assert.equal(p.after.spaceShare, 12);
  assert.equal(p.after.net - p.before.net, 6000);
  assert.deepEqual(firstThree(p, "after"), [21500, 23000, 24500]);
});

check("no starting cash: no month-end balances, and it says so", () => {
  const p = testChange(school(), sixteen, {});
  assert.equal(p.months, null); assert.equal(p.lowest, null);
  assert.equal(p.cautions.some((s) => /Enter the cash you expect/.test(s)), true);
  assert.equal(p.basis.firstMonth, 9); assert.equal(p.basis.teachingMonths, 10);
});

check("no income: the guideline is left blank, not zero", () => {
  const i = school(); i.enrollment.programs[0].students = 0;
  const p = testChange(i, { rentMonthly: 2000 }, cash);
  assert.equal(p.after.spaceShare, null); assert.equal(p.after.guidelineCost, null); assert.equal(p.after.overGuideline, null);
  assert.equal(p.cautions.some((s) => /can't be set against the guideline/.test(s)), true);
});

check("aid on the children: the loss is the net amount, counted once", () => {
  const i = school(); i.tuition.mix = { full: 50, moderate: 0, reduced: 50, voucher: 0 }; i.tuition.reducedDiscount = 40;
  assert.equal(compute(cleanInputs(i)).totalIncome, 160000); // 20% off overall
  const p = testChange(i, { leaving: { children: 1, afterMonth: 5 } }, cash);
  assert.equal(p.oneTime.leaving, 4000); // $800 net a month for five months
});

check("per-child fees and public funding move with enrollment, and gifts stay out of the guideline", () => {
  const i = school();
  i.tuition.fees = [{ name: "After care", perStudent: 1000, students: 10 }];
  i.publicFunding = [{ name: "Subsidy", perStudent: 2000, students: 5 }];
  i.fundraising.campaigns = [{ name: "Spring appeal", kind: "appeal", month: "", goal: 10000, otherGifts: 10000, cost: 0 }];
  const p = testChange(i, sixteen, cash);
  const a = p.afterInputs;
  assert.equal(a.tuition.fees[0].students, 8); assert.equal(a.publicFunding[0].students, 4);
  assert.equal(p.before.yearIncome, 220000); assert.equal(p.after.yearIncome, 176000);
  assert.equal(p.before.income, 230000);
});

check("more children than seats is flagged, and seats are not changed", () => {
  const p = testChange(school(), { students: [{ program: "Primary", students: 24 }] }, cash);
  assert.equal(p.after.seats, 20);
  assert.equal(p.cautions.some((s) => /4 more children than the plan has seats for/.test(s)), true);
});

check("what it refuses", () => {
  refuses(() => testChange(school(), { students: [{ program: "Primary", students: -1 }] }, cash), /less than zero/);
  refuses(() => testChange(school(), { students: [{ program: "Primary", students: 15.5 }] }, cash), /whole number/);
  refuses(() => testChange(school(), { students: [{ program: "Toddler", students: 5 }] }, cash), /no program called/);
  refuses(() => testChange(school(), { students: [{ program: "Primary", students: 5 }, { program: "primary", students: 6 }] }, cash), /listed twice/);
  refuses(() => testChange(school(), { students: "16" }, cash), /each program/);
  refuses(() => testChange(school(), { openLateMonths: 10 }, cash), /no paid months/);
  refuses(() => testChange(school(), { openLateMonths: 11 }, cash), /more than 10/);
  refuses(() => testChange(school(), { leaving: { children: 21, afterMonth: 1 } }, cash), /Only 20 children/);
  refuses(() => testChange(school(), { leaving: { children: 1, afterMonth: 11 } }, cash), /more than 10/);
  refuses(() => testChange(school(), { rentMonthly: -5 }, cash), /less than zero/);
  refuses(() => testChange(school(), { rentMonthly: "lots" }, cash), /dollar amount/);
  refuses(() => testChange(school(), {}, { firstMonth: 13 }), /more than 12/);
  // anything not named is ignored, never applied
  const p = testChange(school(), { "staffing.positions": [], inputs: { kind: "charter" } }, cash);
  assert.deepEqual(p.afterInputs, school());
});

check("a change that changes nothing is recognised", () => {
  const p = testChange(school(), { students: [{ program: "Primary", students: 20 }], rentMonthly: 2500, leaving: { children: 0, afterMonth: 3 } }, cash);
  assert.deepEqual(p.change, { students: [], openLateMonths: 0, leaving: null, rentMonthly: null, utilitiesMonthly: null });
});

check("the draft saved from a test ends on the same bottom line, and names what was assumed", () => {
  const p = testChange(school(), { ...sixteen, openLateMonths: 1, leaving: { children: 1, afterMonth: 3 } }, cash);
  const d = draftInputs(p);
  assert.equal(compute(d).net, p.after.net);
  assert.deepEqual(d.otherExpenses.slice(1).map((l) => l.name), ["Tuition not collected: opening 1 month late", "Tuition not collected: 1 child leaving after month 3"]);
  assert.equal(d.enrollment.programs[0].students, 16);
  assert.equal(changeName(p.change, p.after), "What if: 16 children, opening 1 month late, 1 leaving mid-year");
  // the plan it started from is untouched
  assert.equal(applyChange(school(), p.change).otherExpenses.length, 1);
});

check("the digest follows the plan and the question", () => {
  const a = testChange(school(), sixteen, cash).digest;
  assert.equal(a, testChange(school(), sixteen, cash).digest);
  assert.notEqual(a, testChange(school(), sixteen, { ...cash, startingCash: 1 }).digest);
  const moved = school(); moved.facilities.rentMonthly = 2600;
  assert.notEqual(a, testChange(moved, sixteen, cash).digest);
});

console.log(`\n${n} checks passed`);
