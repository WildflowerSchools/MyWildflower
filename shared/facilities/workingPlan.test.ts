// Pure fixtures only. Run with node --import tsx shared/facilities/workingPlan.test.ts.
import assert from "node:assert/strict";
import { blankState, sampleState } from "./model";
import { computeAll, planningSpaceCost } from "./calc";
import { makeFacilityDraft, missingFacilityInputs, validateStartupOverlap } from "./workingPlan";
import { cleanInputs, compute, fromExercises } from "../../server/platform/plan/model";
import { foundingPlan } from "../../server/platform/plan/founding";

const meta = { projectId: "demo", propertyId: "space-0-0", projectVersion: 4, appliedAt: "2027-04-01T12:00:00Z" };
const answers = {
  capacity: 12, program: "Primary", firstYear: 2027, tuitionFull: 12000, salaryTL1: 40000, payrollTaxPct: 15,
  otherCostPerStudent: 1500, startupCosts: 12000, rentPerSqft: 24, sqftRent: 1500, rentMonthsBefore: 2,
};
// The year-four total would differ by $1 if only the sum were rounded.
assert.equal(planningSpaceCost(22947.27, 5900.73), 28848);
assert.equal(planningSpaceCost(22947.27, 5900.27), 28847);
const baseline = foundingPlan(answers);
assert.equal(baseline.years[0].facility, 36000);
assert.equal(baseline.years[0].preRent, 6000);
assert.equal(baseline.years[0].startup, 18000);
assert.equal(baseline.years[0].cashChange, baseline.years[0].net);
assert.equal(baseline.lowestCumulativeCash, baseline.lowestCumulative);
assert.deepEqual(baseline, foundingPlan(answers, 5, null));

const state = sampleState();
const calc = computeAll(state);
const draft = makeFacilityDraft(state, calc, { ...meta, startupOverlap: 4000 });
assert.ok(Object.isFrozen(draft) && Object.isFrozen(draft.years) && Object.isFrozen(draft.years[0]));
assert.equal(draft.years.length, 10);
assert.equal(draft.requiredWork, 127575);
assert.equal(draft.requiredWorkNet, 47575);
assert.equal(draft.temporaryFloat, 80000);
assert.equal(draft.upfront, 65175);
assert.equal(draft.years[0].total, 64200);
assert.equal(draft.years[6].assumed, false);
assert.equal(draft.years[7].assumed, true);
assert.ok(draft.years[7].total > draft.years[6].total);
assert.equal(calc.lease.years[7].inLease, 0, "extension does not change contract years");
const persisted = JSON.parse(JSON.stringify(draft));
assert.deepEqual(foundingPlan(answers, 5, persisted), foundingPlan(answers, 5, draft));
const plan = foundingPlan(answers, 5, draft);
const first = plan.years[0];
assert.equal(first.facility, 64200);
assert.equal(first.preRent, 9600, "free months only remove base rent");
assert.equal(first.startup, 12000 - 4000 + 9600 + 47575);
assert.equal(first.cashChange, first.net - 8000);
assert.equal(plan.peakStartupFundingNeed, first.startup + 8000 + 80000);
assert.equal(plan.years[1].deposit + plan.years[1].temporaryFloat + plan.years[1].startup, 0);
assert.equal(plan.years[4].cumulativeCash, plan.years[4].cumulative - 8000);
assert.equal(plan.lowestCumulativeCash, Math.min(0, ...plan.years.map(y => y.cumulativeCash)));
assert.deepEqual(foundingPlan(answers), baseline, "no mutation to original answers");
state.spaces[0].rentOffered = 200;
assert.equal(draft.rentPerSqft, 18, "a later offer cannot overwrite the applied snapshot");
assert.throws(() => makeFacilityDraft(state, computeAll(state), { ...meta, startupOverlap: -1 }), /nonnegative/);
assert.throws(() => makeFacilityDraft(state, computeAll(state), { ...meta, startupOverlap: 250000 }), /already budgeted/);
assert.throws(() => validateStartupOverlap(3000, draft), /exceeds/);
validateStartupOverlap("$4,000", draft);
const changed = foundingPlan({ ...answers, startupCosts: 800 }, 5, draft);
assert.equal(changed.years[0].startupOverlap, 800);
assert.match(changed.checks.join(" "), /Startup costs have changed/);

const free = sampleState();
Object.assign(free.afford.counter, { rent: 10, freeMonths: 16, monthsBeforeOpening: 2, leaseYears: 2, increase: 0 });
const deal = makeFacilityDraft(free, computeAll(free), meta);
assert.equal(deal.years[0].rent, 0);
assert.equal(deal.years[1].rent, 20000);
assert.equal(deal.years[2].rent, 24000);
assert.equal(deal.years[2].assumed, true);
assert.equal(deal.beforeOpening, 3000);
const two = fromExercises(answers, 1, deal).facilities;
assert.equal(two.rentMonths, 10);
assert.equal(two.rentMonthly, 2000);
assert.equal(two.squareFeet, 2400);
const renewed = foundingPlan(answers, 5, deal);
assert.ok(renewed.years[2].assumedLease);
assert.match(renewed.checks.join(" "), /renewal/);
for (const [k, y] of renewed.years.entries()) {
  const inputs = fromExercises(answers, k, deal);
  const annual = compute(cleanInputs(inputs));
  assert.equal(y.totalExpenses, y.startup + annual.totalExpenses);
  assert.equal(y.facility, Math.round(deal.years[k].rent) + Math.round(deal.years[k].extras));
}
assert.throws(() => fromExercises(answers, 10, deal), /outside/);
for (const [k, row] of draft.years.entries()) {
  const original = fromExercises(answers, k, draft);
  const saved = cleanInputs(JSON.parse(JSON.stringify(original)));
  assert.deepEqual(saved.facilities, original.facilities, "annual fields survive loading and saving");
  assert.equal(compute(saved).totalExpenses, compute(original).totalExpenses);
  assert.ok(Math.abs(saved.facilities.utilitiesMonthly * 12 - row.utilities) < .000001);
  assert.ok(Math.abs(saved.facilities.rentMonthly * saved.facilities.rentMonths - row.rent) < .000001);
}
const invalid = sampleState();
invalid.spaces[0].sqft = 2_000_000;
assert.throws(() => makeFacilityDraft(invalid, computeAll(invalid), meta), /rental area/);

const early = blankState();
early.spaces[0].address = "School site";
assert.throws(() => makeFacilityDraft(early, computeAll(early), meta), /deposit/);
assert.ok(missingFacilityInputs(early, computeAll(early)).includes("cost of required work"));
Object.assign(early.spaces[0], { sqft: 1000, rentOffered: 0, deposit: 0, monthsBeforeOpening: 0, ti: 30000 });
early.spaces[0].quotes[0].required = 20000;
early.spaces[0].quotes[0].nice = 18000;
const zero = makeFacilityDraft(early, computeAll(early), meta);
assert.equal(zero.requiredWorkNet, 0);
assert.equal(zero.temporaryFloat, 20000, "only required work can be reimbursed");
assert.equal(zero.upfront, 0);
assert.equal(zero.years[0].rent, 0);
assert.equal(zero.years[0].assumed, true);
assert.ok(!foundingPlan({}, 5, zero).missing.includes("space and rent"));
early.spaces[0].quotes[0].required = 0;
const none = makeFacilityDraft(early, computeAll(early), meta);
assert.equal(none.requiredWork, 0);
assert.equal(none.temporaryFloat, 0);

console.log("Facilities working plan, lease terms, startup costs and cash checks passed");
