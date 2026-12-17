// Checks the port against the values Amy's sheet (v41) computes for its sample data.
// Run: npx tsx shared/facilities/calc.test.ts
import { computeAll } from "./calc";
import { sampleState } from "./model";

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
near("tab1 B30", o.guidelineYear3, 73741.2);
near("tab1 B31", o.guidelineYear3Monthly, 6145.1);
near("p1 B29", c.timeline.milestones[0].weeks, 48);
near("p1 C29", c.timeline.milestones[0].date, "2026-09-30");
near("p1 B32", c.timeline.milestones[3].weeks, 28);
near("p1 C40", c.timeline.milestones[11].date, "2027-07-28");
near("p1 overdue C29", c.timeline.milestones[0].overdue, true);
const s1 = c.spaces[0], s2 = c.spaces[1];
near("t2 C16", s1.screen!.size, "Fits"); near("t2 D16", s2.screen!.size, "Bigger than needed");
near("t2 C21", s1.screen!.extra, 5.4); near("t2 D21", s2.screen!.extra, 1.4);
near("t2 C22", s1.screen!.monthly, 5180); near("t2 D22", s2.screen!.monthly, 4176.666667);
near("t2 C23", s1.screen!.pctY3, 0.1405800394); near("t2 D23", s2.screen!.pctY3, 0.1139276931);
near("t2 C24", s1.screen!.fitRent, 20.74031891); near("t2 D24", s2.screen!.fitRent, 20.53246865);
near("t2 C26", s1.screen!.result, "Visit"); near("t2 D26", s2.screen!.result, "Not zoned");
near("t2 C27", s1.screen!.why, "Worth a visit. Use tab 3 (Visit and check).");
near("t2 D27", s2.screen!.why, "Not zoned for a school. Wildflower strongly discourages spaces that need a hearing, variance or rezoning: it can take months, may not be approved, and Sunlight won't release loan funds until zoning is confirmed in writing. Keep looking for spaces already zoned for a school. If you still consider this one, work with a land-use lawyer.");
near("t3 C39", s1.visit!.quotesCount, 0);
near("t3 C40", s1.visit!.requiredEst, 127575); near("t3 D40", s2.visit!.requiredEst, 319680);
near("t3 C41", s1.visit!.niceEst, 53730); near("t3 D41", s2.visit!.niceEst, 80595);
near("t3 C43", s1.visit!.licensedFor, 47); near("t3 D43", s2.visit!.licensedFor, 54);
near("t3 C44", s1.visit!.outdoorKids, 24); near("t3 D44", s2.visit!.outdoorKids, "Using a park");
near("t3 C45", s1.visit!.approvals, "Not yet"); near("t3 D45", s2.visit!.approvals, "Not yet");
near("t3 C46", s1.visit!.result, "Not yet"); near("t3 D46", s2.visit!.result, "Not yet");
near("t3 C47", s1.visit!.next, "Get zoning in writing. 1 visit check(s) still unknown. Get the licensing office's OK. Outdoor space is small for a full class. Get at least two contractor quotes.");
near("t3 D47", s2.visit!.next, "Not in a CDFI investment area: talk to Wildflower about loan options. Not zoned for a school: Wildflower strongly discourages spaces that need a hearing, variance or rezoning. If you go ahead, work with a land-use lawyer. Get zoning in writing. 1 problem(s) from the visit to resolve. 1 visit check(s) still unknown. Get the licensing office's OK. Check the park meets licensing rules. Check it against your must-haves (Prework 2). Get at least two contractor quotes.");
const L = c.lease;
near("t4 C5", L.selectedName, "Lake St (sample)");
near("t4 B8", L.status, "Close to the guideline");
near("t4 C8", L.message, "The cost of the space is above the 16% guideline only in years 1 and 2, while enrollment is still growing (highest: 20.3%). About $16,600 in free or lower rent at the start would bring it to the guideline. Run these numbers through your school budget: your budget decides what you can afford.");
near("t4 B9", L.summary.requiredReno, 47575); near("t4 B10", L.summary.niceReno, 53730); near("t4 B11", L.summary.rentBeforeOpening, 4600);
near("t4 B12", L.summary.costY1, 64200); near("t4 B13", L.summary.costY2, 66126); near("t4 B14", L.summary.costY3, 68109.78);
near("t4 B15", L.summary.pctY3, 0.1477812241); near("t4 B16", L.summary.fitRentY1, 20.21173061);
const f1 = s1.offer!, f2 = s2.offer!;
near("t4 B41", f1.requiredReno, 47575); near("t4 C41", f2.requiredReno, 319680);
near("t4 B42", f1.allReno, 101305); near("t4 C42", f2.allReno, 400275);
near("t4 B44", f1.monthlyY1, 5100); near("t4 C44", f2.monthlyY1, 4066.666667);
near("t4 B45", f1.pctY1, 0.1936708861); near("t4 C45", f2.pctY1, 0.1544303797);
near("t4 B46", f1.pctY3, 0.138497079); near("t4 C46", f2.pctY3, 0.1101896904);
near("t4 B47", f1.fitRent, 21.89226129); near("t4 C47", f2.fitRent, 21.80375627);
near("t4 B48", f1.overFit, -3.892261288);
near("t4 B49", f1.result, "Not yet"); near("t4 C49", f2.result, "Not zoned");
near("t4 B50", f1.next, "Finish tab 3 (Visit and check) first. Get zoning in writing. 1 visit check(s) still unknown. Get the licensing office's OK. Outdoor space is small for a full class. Get at least two contractor quotes.");
near("t4 C50", f2.next, s2.screen!.why);
near("t4 B86", L.rentBeforeOpening, -4600);
near("t4 C89", L.years[0].pct, 0.203164557); near("t4 D89", L.years[1].pct, 0.1673144072);
near("t4 I89", L.years[6].pct, 0.1481396558); near("t4 J89", L.years[7].pct, 0);
near("t4 C91", L.years[0].compare, "Over"); near("t4 E95", L.years[2].guidelineRent, 21.442625); near("t4 C77", L.years[0].free, 0);
near("t5 G20", s1.reno.low, 78800); near("t5 G21", s1.reno.high, 189800); near("t5 G25", s1.reno.total, 181305);
near("t5 G26", s1.reno.required, 127575); near("t5 G27", s1.reno.nice, 53730);
near("t5 H26", s2.reno.required, 319680); near("t5 H27", s2.reno.nice, 80595);
const l = c.loi;
near("t6 A12", l.push, "Rent that starts when you open. Years 1 and 2 are only slightly above the guideline: OK if your budget can carry it, or ask for a rent ramp.");
near("t6 B19", l.numbers.gr, 18); near("t6 B20", l.terms["Yearly increase"], "3%");
near("t6 B21", l.terms["Year 1 rent (ramp)"], "Full rent, or ramp");
near("t6 C21", l.notes["Year 1 rent (ramp)"], "Slightly above the guideline in year 1 (16.9%). OK if your budget can carry it, or ask for $16.25 per sq ft in year 1.");
near("t6 B22", l.terms["Year 2 rent (ramp)"], "Full rent, or ramp");
near("t6 C22", l.notes["Year 2 rent (ramp)"], "Slightly above the guideline in year 2 (16.7%). OK if your budget can carry it, or ask for $17.25 per sq ft in year 2.");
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
  near("nnn no rent: note", nnnNote(x), "Afford is using $0.00 per sq ft for NNN and CAM: there's no rent entered yet for this space, so there's nothing to estimate them from. Enter the rent for this space, or the landlord's NNN and CAM, on Afford.");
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
  near("nnn counter: used", x.lease.used.nnn + x.lease.used.cam, 4);
  near("nnn counter: note", nnnNote(x), "Afford is using $4.00 per sq ft for NNN and CAM: NNN $4.00 from your counteroffer, CAM $0.00 (not entered; Afford's estimate from lease type puts it all under NNN). Replace it with the landlord's number.");
  const y = withSpace((s) => { s.afford.counter.nnn = 4; s.afford.counter.cam = 1; });
  near("nnn counter both: note", nnnNote(y), "Afford is using $5.00 per sq ft for NNN and CAM (NNN $4.00 and CAM $1.00, from your counteroffer).");
}
near("nnn no space: no note", nnnNote(withSpace((s) => { s.afford.selected = 3; })), "");

// Licensing rules left blank on Prework 2: the numbers worked out from them say so instead of 0.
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
console.log(fails === 0 ? "ALL CHECKS PASS" : `${fails} check(s) failed`);
process.exit(fails ? 1 : 0);
