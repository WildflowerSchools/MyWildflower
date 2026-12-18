// Preserve the original v41 sample where unchanged. Exercise the new Planning and cash rules separately.
// Run: npx tsx shared/facilities/calc.test.ts
import { computeAll, tryInPlan } from "./calc";
import { blankState, sampleState } from "./model";
import { emptyPlanning, withPlanning, isPlanningField } from "./planning";
import { projectPlan } from "../../server/platform/facilities/planning";

const c = computeAll(sampleState(), "2026-12-10");
let fails = 0;
const near = (name: string, got: any, want: any) => {
  const ok = typeof want === "number" ? typeof got === "number" && Math.abs(got - want) < 1e-6 * Math.max(1, Math.abs(want)) : got === want;
  if (!ok) { fails++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
};
const o = c.school;
near("tab1 B23", o.tuitionRevenue[0], 306000);
near("tab1 D24", o.totalRevenue[2], 460882.5);
near("tab1 B25", o.spaceNeeded, 1992);
near("tab1 B26", o.rangeLow, 1792.8);
near("tab1 C26", o.rangeHigh, 2589.6);
near("tab1 B27", o.withNice, 2172);
near("tab1 B28", o.toilets, 2);
near("tab1 B29", o.outdoorNeeded, 1875);
near("legacy revenue is never used to estimate rent", o.rentTargetMonthly, null);
near("missing plan has no rent share", o.rentShare, null);
near("p1 B29", c.timeline.milestones[0].weeks, 48);
near("p1 C29", c.timeline.milestones[0].date, "2026-09-30");
near("p1 B32", c.timeline.milestones[3].weeks, 28);
near("p1 C40", c.timeline.milestones[11].date, "2027-07-28");
near("p1 overdue C29", c.timeline.milestones[0].overdue, true);
const s1 = c.spaces[0], s2 = c.spaces[1];
near("t2 C16", s1.screen!.size, "Fits"); near("t2 D16", s2.screen!.size, "Bigger than needed");
near("known extras replace lease-type estimate", s1.screen!.extra, 5);
near("monthly includes annual repairs", s1.screen!.monthly, 5350);
near("monthly for second address", s2.screen!.monthly, 4316.666667);
near("no Planning ratio", s1.screen!.rentShare, null);
near("no Planning target", s1.screen!.fitRent, null);
near("t2 C26", s1.screen!.result, "Visit"); near("t2 D26", s2.screen!.result, "Not zoned");
near("t2 C27", s1.screen!.why, "Worth a visit. Bring your checklist.");
near("t2 D27", s2.screen!.why, "Not zoned for a school. Wildflower strongly discourages spaces that need a hearing, variance or rezoning: it can take months, may not be approved, and Sunlight won't release loan funds until zoning is confirmed in writing. Keep looking for spaces already zoned for a school. If you still consider this one, work with a land-use lawyer.");
near("t3 C39", s1.visit!.quotesCount, 0);
near("t3 C40", s1.visit!.requiredEst, 127575); near("t3 D40", s2.visit!.requiredEst, 319680);
near("t3 C41", s1.visit!.niceEst, 53730); near("t3 D41", s2.visit!.niceEst, 80595);
near("t3 C43", s1.visit!.licensedFor, 47); near("t3 D43", s2.visit!.licensedFor, 54);
near("t3 C44", s1.visit!.outdoorKids, 24); near("t3 D44", s2.visit!.outdoorKids, 0);
near("t3 C45", s1.visit!.approvals, "Not yet"); near("t3 D45", s2.visit!.approvals, "Not yet");
near("t3 C46", s1.visit!.result, "Not yet"); near("t3 D46", s2.visit!.result, "Not yet");
near("t3 C47", s1.visit!.next, "Get zoning in writing. 1 visit check(s) still unknown. Get the licensing office's OK. Outdoor space is small for simultaneous play. Get at least two contractor quotes.");
near("t3 D47", s2.visit!.next, "Not in a CDFI investment area: talk to Wildflower about loan options. Not zoned for a school: Wildflower strongly discourages spaces that need a hearing, variance or rezoning. If you go ahead, work with a land-use lawyer. Get zoning in writing. 1 problem(s) from the visit to resolve. 1 visit check(s) still unknown. Get the licensing office's OK. Verify permission and licensing for off-site play. Check it against your must-haves. Get at least two contractor quotes.");
const L = c.lease;
near("t4 C5", L.selectedName, "Lake St (sample)");
near("No plan in sample", L.status, "Missing expenses");
near("deposit included once", L.summary.deposit, 8000);
near("required work plus charges and deposit, no optional work", L.upfront, 47575 + 9600 + 8000);
near("cash if landlord pays later", L.untilReimbursed, 127575 + 9600 + 8000);
near("t4 B9", L.summary.requiredReno, 47575); near("t4 B10", L.summary.niceReno, 53730); near("t4 B11", L.summary.rentBeforeOpening, 9600);
near("t4 B12", L.summary.costY1, 64200); near("t4 B13", L.summary.costY2, 66126); near("t4 B14", L.summary.costY3, 68109.78);
near("no school plan means no lease ratio", L.rentShare, null);
const f1 = s1.offer!, f2 = s2.offer!;
near("t4 B41", f1.requiredReno, 47575); near("t4 C41", f2.requiredReno, 319680);
near("t4 B42", f1.allReno, 101305); near("t4 C42", f2.allReno, 400275);
near("t4 B44", f1.monthlyY1, 5100); near("t4 C44", f2.monthlyY1, 4066.666667);
near("unlinked offer ratio", f1.rentShare, null);
near("unlinked fit", f1.fitRent, null);
near("t4 B49", f1.result, "Not yet"); near("t4 C49", f2.result, "Not zoned");
near("t4 C50", f2.next, s2.screen!.why);
near("waiver covers base rent only", L.rentBeforeOpening, -9600);
near("t4 C77", L.years[0].free, 0);
near("t5 G20", s1.reno.low, 78800); near("t5 G21", s1.reno.high, 189800); near("t5 G25", s1.reno.total, 181305);
near("t5 G26", s1.reno.required, 127575); near("t5 G27", s1.reno.nice, 53730);
near("t5 H26", s2.reno.required, 319680); near("t5 H27", s2.reno.nice, 80595);
const l = c.loi;
near("no ramp invented from revenue", l.terms["Year 1 rent (ramp)"], "");
near("t6 B19", l.numbers.gr, 18); near("t6 B20", l.terms["Yearly increase"], "3%");
near("t6 B26", l.numbers.ti, 127575); near("t6 B27", l.terms["Same, per sq ft ($)"], "$53.16");
near("t6 B28", l.terms["Landlord's work"], "Fire alarm");
near("t6 C29", l.notes["NNN and CAM"], "Afford is using $5.00 per sq ft for NNN and CAM (NNN $3.00 and CAM $2.00, as entered). Make sure it matches the landlord's numbers.");
near("t6 B30", l.numbers.deposit, 3600);
near("t7 C26", c.leaseChecklist.dealBreakersOpen, 3); near("t7 C27", c.leaseChecklist.mustNegotiateProblems, 1); near("t7 C28", c.leaseChecklist.notChecked, 12);
near("t8 B42", c.after.checklistDone, "0 of 27");
// NNN and CAM: the offer's note uses the numbers the offer uses, says where they came from, and is never a bare $0.00.
const withSpace = (f: (s: ReturnType<typeof sampleState>) => void) => { const s = sampleState(); f(s); return computeAll(s, "2026-12-10"); };
const nnnNote = (x: ReturnType<typeof computeAll>) => x.loi.notes["NNN and CAM"];
{
  const x = withSpace((s) => { s.spaces[0].nnn = null; s.spaces[0].cam = null; });
  near("nnn both blank: estimated (Afford)", x.spaces[0].offer!.nnn + x.spaces[0].offer!.cam, 5.4);
  near("nnn both blank: label", x.spaces[0].offer!.nnnCamEstimate.label, "estimated from lease type (NNN: 30% of rent)");
  near("nnn both blank: note", nnnNote(x), "Afford is using $5.40 per sq ft for NNN and CAM, estimated from lease type (NNN: 30% of rent). Replace it with the landlord's number.");
}
{
  const x = withSpace((s) => { s.spaces[0].nnn = null; s.spaces[0].cam = null; s.spaces[0].leaseType = "Gross"; });
  near("nnn gross: used", x.lease.used.nnn + x.lease.used.cam, 0);
  near("nnn gross: label", x.spaces[0].offer!.nnnCamEstimate.label, "Gross lease: included in rent");
  near("nnn gross: note", nnnNote(x), "Afford is using $0.00 per sq ft for NNN and CAM. Gross lease: included in rent. Check with the landlord that rent includes taxes, insurance and upkeep.");
}
{
  const x = withSpace((s) => { s.spaces[0].nnn = null; s.spaces[0].cam = null; s.spaces[0].askingRent = null; s.spaces[0].rentOffered = null; });
  near("nnn no rent: label", x.spaces[0].offer!.nnnCamEstimate.label, "no rent entered yet");
  near("no rent gives no invented terms", nnnNote(x), "");
}
{
  // Only one filled in: the blank one is estimated from the lease type, not counted as $0.
  const x = withSpace((s) => { s.spaces[0].nnn = null; s.spaces[0].cam = 0; });
  near("nnn blank, cam 0: nnn estimated", x.spaces[0].offer!.nnn, 5.4); near("nnn blank, cam 0: cam", x.spaces[0].offer!.cam, 0);
  near("nnn blank, cam 0: Afford uses it", x.lease.years[0].nnn, -2400 * 5.4);
  near("nnn blank, cam 0: label", x.spaces[0].offer!.nnnCamEstimate.label, "NNN: estimated from lease type (NNN: 30% of rent)");
  near("nnn blank, cam 0: note", nnnNote(x), "Afford is using $5.40 per sq ft for NNN and CAM: NNN $5.40 estimated from lease type (NNN: 30% of rent), CAM $0.00 as entered. Replace it with the landlord's number.");
  const y = withSpace((s) => { s.spaces[0].nnn = 0; s.spaces[0].cam = null; });
  near("nnn 0, cam blank: cam estimated", y.spaces[0].offer!.cam, 5.4);
  near("nnn 0, cam blank: note", nnnNote(y), "Afford is using $5.40 per sq ft for NNN and CAM: NNN $0.00 as entered, CAM $5.40 estimated from lease type (NNN: 30% of rent). Replace it with the landlord's number.");
  // The blank one gets only what the estimate doesn't already cover: nothing is counted twice.
  const z = withSpace((s) => { s.spaces[0].nnn = null; s.spaces[0].cam = 2; });
  near("nnn blank, cam 2: nnn is the rest of the estimate", z.spaces[0].offer!.nnn, 3.4); near("nnn blank, cam 2: total", z.lease.used.nnn + z.lease.used.cam, 5.4);
  near("nnn blank, cam 2: label", z.spaces[0].offer!.nnnCamEstimate.label, "NNN: estimated from lease type (NNN: 30% of rent)");
  near("nnn blank, cam 2: note", nnnNote(z), "Afford is using $5.40 per sq ft for NNN and CAM: NNN $3.40 estimated from lease type (NNN: 30% of rent), CAM $2.00 as entered. Replace it with the landlord's number.");
  const w = withSpace((s) => { s.spaces[0].nnn = 7; s.spaces[0].cam = null; });
  near("nnn 7, cam blank: cam never below 0", w.spaces[0].offer!.cam, 0);
}
{
  // A counteroffer: the note uses the numbers the offer's rent math uses.
  const x = withSpace((s) => { s.spaces[0].nnn = null; s.spaces[0].cam = null; s.afford.counter.nnn = 4; });
  near("nnn counter: used", x.lease.used.nnn + x.lease.used.cam, 5.4);
  near("nnn counter: note", nnnNote(x), "Afford is using $5.40 per sq ft for NNN and CAM: NNN $4.00 from your counteroffer, CAM $1.40 estimated from lease type (NNN: 30% of rent). Replace it with the landlord's number.");
  const y = withSpace((s) => { s.afford.counter.nnn = 4; s.afford.counter.cam = 1; });
  near("nnn counter both: note", nnnNote(y), "Afford is using $5.00 per sq ft for NNN and CAM (NNN $4.00 and CAM $1.00, from your counteroffer).");
}
near("nnn no space: no note", nnnNote(withSpace((s) => { s.afford.selected = 3; })), "");

// Licensing rules left blank on local rules: the numbers worked out from them say so instead of 0.
near("licensing filled: toilets", o.missing.toilets, false); near("licensing filled: outdoor", o.missing.outdoor, false);
{
  const x = withSpace((s) => { s.prework2.licensing[3].answer = ""; s.prework2.licensing[5].answer = " "; });
  near("licensing blank: toilets missing", x.school.missing.toilets, true); near("licensing blank: outdoor missing", x.school.missing.outdoor, true);
  const y = withSpace((s) => { s.prework2.licensing[3].answer = "0"; s.prework2.licensing[5].answer = "0"; });
  near("licensing 0: toilets not missing", y.school.missing.toilets, false); near("licensing 0: outdoor not missing", y.school.missing.outdoor, false);
  near("licensing 0: outdoor 0", y.school.outdoorNeeded, 0);
  const z = withSpace((s) => { s.prework2.licensing[4].answer = "Not required"; s.prework2.licensing[5].answer = ""; });
  near("outdoor not required: not missing", z.school.missing.outdoor, false);
}
// Linked school facts are a read projection. They cannot be backfilled from old private values.
{
  const row = {
    state: "MN", school_name: "Practice", updated_at: "2026-10-05",
    answers: {
      kind: "Independent", firstDayOfSchool: "2027-09-02", firstYear: 2027, licensingPath: "Licensed",
      programDetails: [["Primary", 18, 12500], ["Toddler", 10, 15000]], enrollmentByYear: [0, 10, 16, 19, 25],
      staffTeacherLeaders: 2, staffAssistants: 0, staffBeforeAfter: 0, salaryTL1: 45000, salaryTL2: 27000,
      payrollTaxPct: 20, otherCostPerStudent: 900, sqftRent: 2000, rentPerSqft: 18, rentMonthsBefore: 2, loanApplicationStage: "Not applying",
    },
  };
  const plan = projectPlan("demo", row);
  const gross = 72000 * 1.03 ** 4;
  near("no individual salaries", JSON.stringify(plan).includes("45000"), false);
  near("no tuition records", JSON.stringify(plan).includes("12500"), false);
  near("Year 5 salaries, taxes, operating expenses at full capacity", plan.nonSpaceExpenses, Math.round(gross) + Math.round(gross * .2) + 28 * 900);
  near("opening base from Planning", plan.rentMonthly, 3000);
  near("loan requires interest", projectPlan("demo", { ...row, answers: { ...row.answers, loanApplicationStage: "Approved" } }).nonSpaceExpenses, null);
  near("missing cost not zero", projectPlan("demo", { ...row, answers: { ...row.answers, otherCostPerStudent: null } }).nonSpaceExpenses, null);
  near("opening enrollment zero", plan.children[0], 0);
  near("room places drive demand", plan.capacity, 28);
  const raw = sampleState(), view = withPlanning(raw, plan), x = computeAll(view);
  const snapshot = JSON.stringify(view);
  const trial = tryInPlan(view, x)!;
  near("replace budgeted opening rent", trial.upfrontChange, x.lease.upfront! - 6000);
  near("first-year rent replaces plan base", trial.years[0].change, 64200 - 36000);
  // This saved startup plan has a flat rent assumption. Never apply a second
  // growth estimate on top of a schedule that Planning has already costed.
  near("Year 5 uses the school’s saved annual projection", trial.years[4].planned, 36000);
  const early = withPlanning(raw, { ...plan, estimatedYearCosts: undefined });
  near("without a projection, rent rises 3% each year", tryInPlan(early, computeAll(early))!.years[4].planned, 36000 * 1.03 ** 4);
  near("trial never changes terms or plan", JSON.stringify(view), snapshot);
  near("linked facts do not change the stored project", raw.prework1.schoolName === view.prework1.schoolName, false);
  near("design for places rather than enrolled", x.school.maxKids, 28);
  near("everyone outdoors by default", x.school.outdoorNeeded, 28 * 75);
  near("planning area redoes estimate", x.school.spaceNeeded, (28 * 50 + 270 + 140) * 1.2);
  near("redact school", withPlanning(raw, null).prework1.schoolName, "");
  near("redact children", withPlanning(view, null).school.children[0], null);
  near("redact budget", computeAll(withPlanning(view, null)).lease.rentShare, null);
  near("redact date", withPlanning(raw, null).prework1.openingDate, "");
  near("linked fields locked", isPlanningField("school/children/0") && isPlanningField("prework1.licensed"), true);
  near("project observations remain local", isPlanningField("school.monthsSearch"), false);
}
{
  const s = withPlanning(blankState(), { ...emptyPlanning("demo"), capacity: 25, nonSpaceExpenses: 87000, rentMonthly: 1000 });
  const sp = s.spaces[0];
  Object.assign(sp, { address: "Site", sqft: 1000, askingRent: 13, rentIncrease: 0, utilities: 0, nnn: 0, cam: 0,
    monthsBeforeOpening: 0, deposit: 0, leaseYears: 7 });
  s.afford.repairs = 0;
  let x = computeAll(s);
  near("13% target opening dollars", x.school.rentTargetMonthly, 13000 / 12 / (1.03 ** 4));
  near("share includes rent in denominator", x.lease.rentShare, .13);
  near("fixed target", x.lease.fitRent, 13);
  near("zero escalation", x.lease.years[4].rent, -13000);
  near("offer and screening agree", x.spaces[0].offer!.rentShare, x.spaces[0].screen!.rentShare);
  near("no renovation evidence", x.lease.upfront, null);
  near("no estimate for unpriced work", x.spaces[0].visit!.requiredEst, null);
  near("no estimate for optional work", x.spaces[0].visit!.niceEst, null);
  near("no trial for unlinked school", tryInPlan(sampleState(), c), null);
  sp.leaseYears = 3;
  const short = computeAll(s), renewal = tryInPlan(s, short)!;
  near("trial flags renewal after actual term", renewal.years[3].assumed, true);
  near("trial keeps renewal costs visible", renewal.years[3].cost, 13000);
  near("renewal does not extend actual lease", short.lease.years[3].inLease, 0);
  near("don't assume plan budgeted zero months", renewal.upfrontChange, null);
  sp.leaseYears = 7;
  sp.quotes[0].required = 0;
  sp.rentIncrease = null;
  x = computeAll(s);
  near("zero estimate is valid", x.lease.upfront, 0);
  near("required quote does not mean optional quote", x.spaces[0].offer!.allReno, null);
  near("default escalation", x.lease.years[4].rent, -13000 * 1.03 ** 4);
  near("pressure above 13%", x.lease.status, "Above 13%");
  sp.askingRent = 30;
  near("stronger pressure", computeAll(s).lease.status, "High pressure");
  sp.nnn = null; sp.cam = 1; sp.leaseType = "NNN";
  s.afford.counter.rent = computeAll(s).lease.fitRent;
  x = computeAll(s);
  near("lease-type charges recomputed at target rent", x.lease.rentShare, .13);
  near("counter leaves the landlord terms unchanged", x.spaces[0].offer!.rent, 30);
  sp.freeMonths = 17; sp.monthsBeforeOpening = 3;
  x = computeAll(s);
  near("waiver carries into second year", x.lease.years[1].free, -x.lease.years[1].rent * 2 / 12);
  near("all extras still paid preopening", x.lease.upfront, 3 * x.lease.used.rent * .3 * 1000 / 12);
  s.afford.counter.rent = 0;
  near("zero trial rent", computeAll(s).lease.rentShare, 0);
  s.afford.counter.rent = null; sp.askingRent = null;
  x = computeAll(s);
  near("missing price is not a free lease", x.lease.rentShare, null);
  near("no ongoing estimate", x.lease.monthlyTotal, null);
  near("no cash estimate", x.lease.upfront, null);
}
{
  const x = withSpace(s => {
    s.spaces[0].outdoorAccess = "Nearby park";
    s.prework2.licensing[4].answer = "Required on site";
  });
  near("park conflicts at screening", x.spaces[0].screen!.result, "Skip");
  near("park cannot substitute for required yard", x.spaces[0].visit!.result, "Stop");
  near("conflict carried to affordability", x.spaces[0].offer!.result, "Stop");
}
console.log(fails === 0 ? "ALL CHECKS PASS" : `${fails} check(s) failed`);
process.exit(fails ? 1 : 0);
