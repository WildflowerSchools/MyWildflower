// No school data, network or database. Exercise the boundary between a
// previous startup profile, the five-year worksheet and a reviewed main plan.
import assert from "node:assert/strict";
import test from "node:test";
import { prepareVision, visionResult, VisionError } from "../plan/vision";
import { cleanAnswers, fromExercises, compute } from "../plan/model";

const school = cleanAnswers({
  kind: "Independent", firstDayOfSchool: "2029-01-03", calendarType: "Year-round",
  salaryThoughts: "Review before opening", careSummer: 5, feeSummer: 900,
  staffTeacherLeaders: 2, salaryTL1: 52000, salaryTL2: 41000, payrollTaxPct: 15,
  programDetails: [["Primary", 15, 15100, 0, 9, 11, 13, 14, 14, 12]],
  enrollmentByYear: [0, 9, 11, 13, 14, 14, 12], capacity: 15, tuitionFull: 15100,
  rentPerSqft: 26, sqftRent: 1400, otherCostPerStudent: 290, startupCosts: 27000,
});

test("first read never edits school facts, repeated saves preserve original pay, dates and extended enrollment", () => {
  const before = structuredClone(school);
  const { answers, vision, plan } = visionResult(school, null);
  assert.deepEqual(school, before);
  assert.equal(vision.firstYear, 2028);
  assert.equal(vision.cash.serviceStartMonth, 1);
  assert.equal(vision.rooms[0].weeks, 48);
  assert.ok(vision.rooms[0].summerSaved && !vision.rooms[0].summer);
  assert.equal(vision.assistants, 0);
  assert.deepEqual(answers.enrollmentByYear, school.enrollmentByYear);
  assert.equal(answers.salaryThoughts, school.salaryThoughts);
  assert.deepEqual(answers.programDetails, school.programDetails);
  assert.equal(plan.years[0].students, 0);
  assert.equal(plan.years[0].wages, 93000);
  // Monthly rent rounds to cents before the twelve payments are added.
  assert.equal(plan.years[0].rent, 3033.33 * 12);
  assert.deepEqual(prepareVision(answers), answers);
  assert.deepEqual(prepareVision(answers, JSON.parse(JSON.stringify(vision))), answers);
});

test("a proposed calendar and classroom change reaches the shared answers but leaves the original untouched", () => {
  const start = prepareVision(school);
  const room = { ...start.vision.rooms[0], weeks: 36, days: [1, 1, 1, 1, .5], tuitionOverride: false };
  const changed = visionResult(start, null, { ...start.vision, rooms: [room] });
  assert.equal(changed.answers.calendarType, "School year");
  assert.ok(changed.vision.rooms[0].summer);
  assert.equal(changed.answers.tuitionFull, changed.plan.years[0].fullTuition![0]);
  assert.ok(Number(changed.answers.tuitionFull) < Number(start.tuitionFull));
  assert.equal(start.calendarType, "Year-round");
  assert.equal(start.vision.rooms[0].days[4], 1);
  // Five at full enrollment becomes three of nine attending.
  assert.equal(changed.plan.years[1].fees, 3 * 900);
  assert.equal(compute(fromExercises(changed.answers, 1)).net, changed.plan.years[1].net);
});

test("new classrooms use whole children and a reversible estimate of rented area", () => {
  const v = prepareVision({ firstYear: 2028 }).vision;
  assert.equal(v.rooms[0].fill, 92);
  assert.equal(v.rooms[0].target, 11);
  assert.equal(v.sqftRent, 900);
  const rooms = [...v.rooms, { ...v.rooms[0], id: "room-b", seats: 8 }];
  const proposed = prepareVision({}, { ...v, rooms, indoor: "extra" }).vision;
  assert.equal(proposed.sqftRent, 1875);
  assert.equal(prepareVision({}, { ...proposed, indoor: "custom", sqftRent: 2000 }).vision.sqftRent, 2000);
  assert.equal(prepareVision({}, { ...proposed, indoor: "minimum", sqftRent: null }).vision.sqftRent, 1500);
  assert.equal(prepareVision({}, { ...proposed, rooms: [rooms[0]], shelved: [rooms[1]] }).capacity, 12);
});

test("inconsistent financial inputs fail before producing publishable school facts", () => {
  const v = prepareVision(school).vision;
  for (const patch of [{ mixModerate: 90, mixReduced: 30 }, { payrollTaxPct: -1 }, { loanYears: 3, loanAmount: 50000 },
    { priorRevenue: [0] }, { rentGrowth: Infinity }, { rooms: [] }, { shelved: v.rooms }, { cash: { payMonths: 13 } }]) {
    assert.throws(() => prepareVision(school, { ...v, ...patch }), VisionError);
  }
});

test("explicit zero and unknown funding have distinct meanings", () => {
  const legacy = { ...school, mixReduced: 20, subsidyPerStudent: 6000 };
  const v = visionResult(legacy, null);
  assert.ok(v.plan.checks.some(c => c.includes("voucher places")));
  const stated = visionResult({ ...legacy, mixVoucher: 0 }, null);
  assert.equal(stated.plan.years[1].publicFunding, 0);
  assert.ok(stated.plan.checks.every(c => !c.includes("voucher places")));
});
