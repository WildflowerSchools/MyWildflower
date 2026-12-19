// node --import tsx server/platform/tests/plan-outlook.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { FacilityDraft } from "@shared/facilities/workingPlan";
import { projectPlan } from "../facilities/planning";
import { foundingPlan } from "../plan/founding";
import { cleanAnswers, cleanInputs, compute, fromExercises, fullEnrollmentInputs } from "../plan/model";
import { loanYear, money } from "../plan/outlook";
import { prepareVision, visionResult } from "../plan/vision";

const room = { id: "r1", name: "Room 1", band: "Primary · ages 3–6", seats: 12, tuition: 13500, ratio: 10 };
const draft = { firstYear: 2028, rooms: [room], indoor: "custom", sqftRent: 900, rentPerSqft: 28 };
const preview = (changes = {}) => visionResult({}, null, { ...draft, ...changes });

test("legacy zero, blank, capacity and years six and seven survive conversion", () => {
  const answers = cleanAnswers({
    capacity: 12, tuitionFull: 9000, feeSummer: 1000, careSummer: 12,
    enrollmentByYear: [0, "0", 8, "  ", 14], calendarType: "Year-round",
  });
  const p = foundingPlan(answers);
  assert.deepEqual(p.years.map(y => y.students), [0, 0, 8, 12, 14]);
  assert.equal(p.ready, true);
  assert.ok(!p.missing.includes("your tuition"));
  assert.equal(compute(fromExercises(answers)).totalIncome, 0);
  assert.equal(p.years[2].tuition, 72000);
  assert.ok(p.years.every(y => y.seats === 12 && !y.fees));
  assert.ok(p.checks.some(message => message.includes("14") && message.includes("12")));
  assert.equal(foundingPlan({ ...answers, calendarType: "School year" }).years[3].fees, 12000);
  const multi = cleanAnswers({ ...answers, programDetails: [
    ["Toddler", 6, "", 0, 1, 2, 4, 5, 6, 3], ["Primary", 8, "", 6, 7, 8, 8, 8, 8, 7],
  ] });
  assert.deepEqual(fromExercises(multi).enrollment.programs.map(p => p.students), [0, 6]);
  assert.deepEqual(fromExercises(multi, 6).enrollment.programs.map(p => p.students), [3, 7]);
  assert.ok(foundingPlan(multi).checks.some(msg => msg.includes("14") && msg.includes("12")));
  assert.equal(compute(fromExercises({ feeSummer: 1000, careSummer: 8 })).totalIncome, 0);
  assert.equal(fromExercises(multi).precision, undefined);
});

test("F07 growth is independent and the detailed annual version reloads at the same cents", () => {
  const { plan, answers } = preview();
  const y5 = plan.years[4];
  assert.deepEqual([y5.fullTuition?.[0], y5.wages, y5.rent], [15194.37, 81036.64, money(2363.57 * 12)]);
  assert.equal(plan.years[0].personnel, 86400);
  for (const [index, y] of plan.years.entries()) {
    const annual = compute(cleanInputs(JSON.parse(JSON.stringify(fromExercises(answers, index)))));
    assert.deepEqual([annual.totalIncome, annual.totalExpenses, annual.net], [y.totalIncome, y.totalExpenses, y.net]);
  }
  const flat = preview({ tuitionGrowth: 0, wageGrowth: 5, rentGrowth: 0 }).plan.years[4];
  assert.equal(flat.fullTuition?.[0], 13500);
  assert.equal(flat.rent, 25200);
  assert.equal(flat.wages, money(money(45000 * 1.05 ** 4) + money(27000 * 1.05 ** 4)));
  assert.deepEqual(foundingPlan(prepareVision(answers)), plan);
});

test("B02 start patterns have the same endpoint and independently priced opening years", () => {
  for (const growth of [3, 0]) {
    const path = (pattern: string) => preview({ rooms: [{ ...room, tuition: 10000, pattern }], tuitionGrowth: growth }).plan.years;
    const a = path("all"), b = path("young");
    assert.deepEqual(a.map((y, j) => y.tuition - b[j].tuition), [60000, growth ? 30900 : 30000, 0, 0, 0]);
  }
});

test("Friday changes linked tuition, hourly coverage, classroom blocks and cash without changing overrides", () => {
  const full = preview({ assistants: 0 });
  const shortRoom = { ...room, days: [1, 1, 1, 1, .5] };
  const short = preview({ rooms: [shortRoom], assistants: 0 });
  const a = full.plan.years[1], b = short.plan.years[1];
  assert.equal(b.hours, 29.5);
  assert.equal(a.coverageHours! - b.coverageHours!, 108);
  assert.ok(a.wages! > b.wages! && a.tuition > b.tuition && a.cashChange !== b.cashChange);
  const annual = cleanInputs(fromExercises(short.answers, 1));
  assert.equal(annual.schedule.blocks.find(b => b.name === "Friday")?.end, "12:00");
  annual.tuition.rates.unshift({ program: room.name, option: "Other option", annual: 1 });
  assert.equal(compute(annual).totalIncome, b.totalIncome);
  const manual = preview({ rooms: [{ ...shortRoom, tuitionOverride: true }] });
  assert.equal(manual.plan.years[0].fullTuition?.[0], room.tuition);
  assert.equal(full.plan.years[0].hours, 32.5);
});

test("E03–04 hourly care remains funded when fees are waived. Year-round only removes separate summer.", () => {
  const config = {
    rooms: [{ ...room, early: true, aftercare: true, summer: true, tuitionOverride: true }],
    careBefore: 3, feeBefore: 810, careAfter: 5, feeAfter: 1800, afterHours: 2.5,
    careSummer: 6, feeSummer: 450, summerCost: 1400, hourlyRate: 25,
  };
  const { answers, plan } = preview(config);
  const first = plan.years[0];
  assert.equal(first.fees, 2430 + 7200 + 2250);
  assert.equal(first.personnel, 86400 + 5400 + 13500);
  const waived = preview({ ...config, feeAfter: 0 });
  assert.equal(waived.plan.years[0].personnel, first.personnel);
  const allYear = preview({ ...config, rooms: [{ ...config.rooms[0], weeks: 48 }] });
  assert.equal(allYear.plan.years[0].fees, 9630);
  assert.equal(allYear.plan.years[0].summerCost, 0);
  assert.equal(foundingPlan(answers).years[0].summerCost, 1400);
});

test("F03 a revised annual total affects the assessment two years later, unless pinned", () => {
  const { answers } = preview({ priorRevenue: [220000, 0] });
  const inputs = fromExercises(answers, 2);
  inputs.otherIncome.push({ name: "Confirmed gift", amount: money(206500 - compute(inputs).totalIncome) });
  const detail = { index: 2, inputs };
  const forecast = foundingPlan(answers, 5, null, detail);
  assert.deepEqual(forecast.years.map(y => y.membership), [6600, 6000, 6000, 6000, 6195]);
  const pin = preview({ membershipByYear: [null, null, null, 0, 6000] });
  assert.deepEqual(foundingPlan(pin.answers, 5, null, detail).years.slice(3).map(y => y.membership), [0, 6000]);
});

test("F04 debt, startup costs and delayed funding reconcile across all five years", () => {
  const { plan, vision, answers, cash } = visionResult({ prePayroll: [["Teacher leader", 2, "50%"]] }, null, {
    ...draft, loanAmount: 100000, loanFeePct: 1, loanYears: 5, loanGraceMonths: 18, startupCosts: 7000.25,
    rentMonthsBefore: 1, mixVoucher: 20, subsidyPerStudent: 5000,
    cash: { openingCash: 500, publicLagMonths: 3, serviceMonths: 12 },
  });
  const first = plan.years[0];
  assert.equal(first.startup, 4500 + 2100 + 7000.25);
  assert.equal(first.draw! - first.loanFee!, 99000);
  assert.equal(first.publicFunding, 10000);
  assert.equal(first.totalIncome, 8 * room.tuition + first.publicFunding);
  assert.equal(compute(cleanInputs(fromExercises(answers))).net, first.net);
  assert.equal(money(plan.years.reduce((n, y) => n + y.principal!, 0)), 100000);
  assert.equal(loanYear(vision, 4).debtBalance, 0);
  for (const [k, y] of plan.years.entries()) {
    const received = cash.years[k];
    assert.equal(y.cumulativeCash, received.closing);
    assert.equal(y.cashChange, money(y.net - y.principal! + y.draw! - y.loanFee! + (cash.years[k - 1]?.pending ?? 0) - received.pending));
  }
});

test("Facilities uses full room staffing once, respects lease costs and carries startup cash separately", () => {
  const { answers, plan } = preview({ loanAmount: 100000 });
  const bridge = projectPlan("sample", { answers, school_name: "Sample", state: null, updated_at: null });
  assert.equal(bridge.rentMonthly, 2100);
  const full = fullEnrollmentInputs(answers);
  const expenses = compute(full).totalExpenses;
  assert.equal(bridge.nonSpaceExpenses, money(expenses - 12 * (full.facilities.rentMonthly + full.facilities.utilitiesMonthly)));
  assert.equal(plan.years[4].fullRentShare, money(100 * 12 * full.facilities.rentMonthly / expenses));
  const site: FacilityDraft = {
    projectId: "sample", propertyId: "test", projectVersion: 1, appliedAt: "2028-01-01", address: "Sample",
    leaseYears: 5, annualIncrease: 0, rentPerSqft: 14, monthsBeforeOpening: 1,
    requiredWork: 450, landlordCredit: 200, upfront: 1350.25, assumptions: [],
    sqft: 1500, startupOverlap: 0, beforeOpening: 1000, requiredWorkNet: 250, deposit: 100.25, temporaryFloat: 200,
    years: Array.from({ length: 5 }, () => ({ rentMonths: 10, rent: 17500, baseMonthly: 1750,
      extras: 1500, total: 19000, utilities: 1200, assumed: false })),
  };
  const result = foundingPlan(answers, 5, site);
  assert.equal(result.years[0].startup, 1250);
  assert.equal(result.years[4].facility, 19000);
  assert.equal(result.peakStartupFundingNeed, 1550.25);
  assert.equal(compute(fromExercises(answers, 0, site)).net, result.years[0].net);
});

test("A floating adult never covers two simultaneous rooms, and shared care uses a single count", () => {
  const a = { ...room, aftercare: true, ratio: 8, seats: 6 };
  const b = { ...a, id: "r2", name: "Room 2", days: [1, 1, 1, 1, 0] };
  const run = preview({ rooms: [a, b], careAfter: 6, feeAfter: 100, assistants: 0 });
  const y = run.plan.years[4];
  assert.equal(y.adultsNeeded, 2);
  assert.equal(y.fees, 600);
  assert.equal(y.coverageHours, (4 * 6.5 + 9 * 2) * 36);
  const annual = compute(cleanInputs(fromExercises(run.answers, 4)));
  assert.ok(annual.coverage.blocks.find(b => b.block === "Friday")?.ok);
  assert.equal(annual.coverage.outOfRatio, 4, "a provision for extra paid hours is not an assigned shift");
  const unknown = preview({ rooms: [{ ...room, ratio: 0 }] });
  assert.deepEqual(compute(fromExercises(unknown.answers)).coverage.missingRules, ["preschool"]);
  assert.ok(unknown.plan.checks.some(s => s.includes("licensing")));
});

test("Charter funding, dated staff counts, and imported pay before opening keep their original basis", () => {
  const profile = {
    kind: "Charter", charterRates: [["Public funding", 12500], ["Other", 50]],
    staffByYear: [["Teacher leaders", 2, 1], ["Assistants", 0, 1]],
    prePayroll: [["Teacher leader", 1, "100%", 12000]],
  };
  const original = structuredClone(profile);
  const { plan } = visionResult(profile, null, { ...draft, salaryTL2: 40000, membershipByYear: [50, null, null, null, null] });
  assert.deepEqual(profile, original);
  assert.equal(plan.loan, null);
  assert.deepEqual(plan.years.map(y => y.membership), [50, 0, 0, 0, 0]);
  assert.ok(plan.years.every(y => y.tuition === 0 && y.publicFunding === y.students * 12550));
  assert.deepEqual(plan.years.slice(0, 2).map(y => y.wages), [85000, 74160]);
  assert.equal(plan.years[0].startup, 1200);
  assert.equal(plan.years[1].startup, 0);
});
