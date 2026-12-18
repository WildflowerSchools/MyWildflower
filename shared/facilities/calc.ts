// Facilities Toolkit v41 is the baseline for the measurements and worksheet references.
// Affordability instead uses the same school's full-enrollment Year 5 expense estimate.
// Pure calculations for both the browser and the server.
import { readPlanning } from "./planning";
import { mustHaveResult } from "./priorities";
import { propertyView } from "./property";
import { CONTENT } from "./content";
import { FacilitiesState, MAX_SPACES, Num, Space, YEARS } from "./model";
import { tab } from "./steps";

// ---------- spreadsheet helpers ----------
const N = (x: unknown): number => (typeof x === "number" && isFinite(x) ? x : 0); // Sheets N()
const isNum = (x: unknown): x is number => typeof x === "number" && isFinite(x);
const blank = (x: unknown) => x === null || x === undefined || x === "";
/** Sheets ROUND: half away from zero. */
export const xround = (x: number, digits = 0) => {
  const f = Math.pow(10, digits);
  return (Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9)) / f;
};
const roundUp = (x: number, digits = 0) => { const f = Math.pow(10, digits); return (Math.sign(x) * Math.ceil(Math.abs(x) * f - 1e-9)) / f; };
const roundDown = (x: number, digits = 0) => { const f = Math.pow(10, digits); return (Math.sign(x) * Math.floor(Math.abs(x) * f + 1e-9)) / f; };

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** TEXT(x,"0%"), TEXT(x,"0.0%"), TEXT(x,"$0.00"), TEXT(x,"$#,##0") */
export const pct0 = (x: number) => `${xround(x * 100)}%`;
export const pct1 = (x: number) => `${xround(x * 100, 1).toFixed(1)}%`;
export const money2 = (x: number) => `${x < 0 ? "-" : ""}$${Math.abs(xround(x, 2)).toFixed(2)}`;
export const money0 = (x: number) => `${x < 0 ? "-" : ""}$${Math.abs(xround(x)).toLocaleString("en-US")}`;
const countIf = (xs: string[], v: string) => xs.filter((x) => x === v).length;

// ---------- local rules ----------
/** Shown instead of a number worked out from a licensing rule the team hasn't filled in yet. */
export const LICENSING_BLANK = "Fill in your state's licensing rules";
export function prework2(s: FacilitiesState) {
  const lic = s.prework2.licensing;
  const num = (i: number) => { const v = parseFloat(lic[i]?.answer ?? ""); return isFinite(v) ? v : 0; };
  /** No number in the answer yet (blank, or words only). An answer of 0 is a number. */
  const missing = (i: number) => !isFinite(parseFloat(lic[i]?.answer ?? ""));
  const reqs = s.prework2.requirements;
  return {
    licensingSqftPerChild: num(0), // C13
    childrenPerToilet: num(3), // C16
    outdoorRule: lic[4]?.answer ?? "", // C17
    outdoorSqftPerChild: num(5), // C18
    missing: { licensingSqftPerChild: missing(0), childrenPerToilet: missing(3), outdoorSqftPerChild: missing(5) },
    mustHaveSqft: reqs.filter((r) => r.kind === "Must have").reduce((a, r) => a + N(r.sqft), 0), // C44
    niceSqft: reqs.filter((r) => r.kind === "Nice to have").reduce((a, r) => a + N(r.sqft), 0),
  };
}

// ---------- Tab 1. Our School ----------
export function ourSchool(s: FacilitiesState) {
  const t = s.school;
  const p2 = prework2(s);
  const c5 = t.children.slice(0, 5);
  const children = Array.from({ length: YEARS }, (_, i) => (i < 5 ? N(c5[i]) : N(c5[4]))); // B16:K16 (G:K = F16)
  const plan = readPlanning(s);
  const maxKids = plan === undefined ? Math.max(...children) : N(plan?.capacity);
  const nonSpaceExpenses = N(plan?.nonSpaceExpenses) > 0 && maxKids > 0 ? plan!.nonSpaceExpenses : null;
  const rentTargetMonthly = nonSpaceExpenses == null ? null : nonSpaceExpenses * target / (1 - target) / (12 * 1.03 ** 4);
  const base = N(plan?.rentMonthly) * 12 * (1 + (plan?.activeSpace?.annualIncrease ?? .03)) ** 4;
  const rentShare = nonSpaceExpenses == null || plan?.rentMonthly == null ? null : base / (base + nonSpaceExpenses + (plan?.activeSpace?.year5Extras ?? 0));
  const tuitionRevenue = children.map((k, i) => k * N(t.tuition) * Math.pow(1 + t.yearlyIncrease, i)); // row 23
  const totalRevenue = tuitionRevenue.map((r) => r + N(t.otherRevenue)); // row 24
  const otherSpaces = p2.mustHaveSqft; // B42 / B20
  // Planning's early area estimates help size the search. Only local rules
  // recorded in Facilities count towards checking a specific address.
  const indoorEstimate = p2.missing.licensingSqftPerChild ? N(plan?.indoorPerChild) : p2.licensingSqftPerChild;
  const outdoorEstimate = p2.missing.outdoorSqftPerChild ? N(plan?.outdoorPerChild) : p2.outdoorSqftPerChild;
  const spaceNeeded = (maxKids * Math.max(t.sqftPerChild, indoorEstimate) + otherSpaces + t.bathrooms * t.sqftPerBathroom) * (1 + t.wallsPct); // B25
  const rangeLow = spaceNeeded * t.rangeLowPct; // B26
  const rangeHigh = spaceNeeded * t.rangeHighPct; // C26
  const withNice = spaceNeeded + p2.niceSqft * (1 + t.wallsPct); // B27
  const toilets = p2.childrenPerToilet === 0 ? 0 : roundUp(maxKids / p2.childrenPerToilet); // B28
  // Without a verified rotation, plan outdoor space for everyone at once.
  const outdoorNeeded = p2.outdoorRule === "Not required" ? 0 : outdoorEstimate * maxKids;
  return {
    children, maxKids, tuitionRevenue, totalRevenue, otherSpaces, spaceNeeded, rangeLow, rangeHigh, withNice,
    toilets, outdoorNeeded, rentTargetMonthly, rentShare, nonSpaceExpenses,
    // The sheet shows 0 when the licensing rule behind a number is blank; the toolkit says to fill it in instead.
    // Outdoor space a state doesn't require is not missing.
    missing: { capacity: !maxKids, toilets: !maxKids || p2.missing.childrenPerToilet, outdoor: p2.outdoorRule !== "Not required" && (!maxKids || p2.missing.outdoorSqftPerChild) },
    licensingMin: p2.licensingSqftPerChild, // B55
    outdoorPerChild: p2.outdoorSqftPerChild, // B49
    outdoorRule: p2.outdoorRule,
    // for "Outdoor space is small for a full class" (tab 3)
    fullClass: maxKids,
  };
}
export type OurSchoolResult = ReturnType<typeof ourSchool>;

// ---------- Opening timeline ----------
export const MILESTONE_WEEKS: ((t: FacilitiesState["school"]) => number)[] = [
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign + t.monthsLoiToLease + t.monthsSearch) * 52 / 12), // Start looking
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign + t.monthsLoiToLease) * 52 / 12), // Zoning in writing
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign + t.monthsLoiToLease) * 52 / 12), // LOI
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign) * 52 / 12) + 2, // Lease negotiated
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign) * 52 / 12) + 1, // Board approves
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign) * 52 / 12), // Sign
  (t) => xround((t.monthsLicensing + t.monthsConstruction + t.monthsDesign) * 52 / 12) - 2, // Design done, permit applied
  (t) => xround((t.monthsLicensing + t.monthsConstruction) * 52 / 12) + 1, // Contractor selected
  (t) => xround((t.monthsLicensing + t.monthsConstruction) * 52 / 12), // Permit issued
  (t) => xround((t.monthsLicensing + t.monthsConstruction) * 52 / 12), // Spending checked monthly
  (t) => xround((t.monthsLicensing + t.monthsConstruction) * 52 / 12), // Apply for license
  (t) => xround(t.monthsLicensing * 52 / 12) + 1, // Renovations complete
  (t) => xround(t.monthsLicensing * 52 / 12), // Fire inspection
  (t) => xround(t.monthsLicensing * 52 / 12), // Certificate of occupancy
  () => 2, () => 2, () => 1, () => 0, // Licensing inspection, furniture, license issued, first day
];

const addDays = (iso: string, days: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function timeline(s: FacilitiesState, todayIso = new Date().toISOString().slice(0, 10)) {
  const open = s.prework1.openingDate;
  const row = (weeks: Num, status: string) => {
    const date = !open || weeks === null ? "" : addDays(open, -weeks * 7); // C29:C54
    const overdue = !!date && date < todayIso && status !== "Done" && status !== "N/A"; // red
    return { weeks, date, overdue };
  };
  return {
    milestones: s.prework1.milestones.map((m, i) => ({ ...row(MILESTONE_WEEKS[i](s.school), m.status) })),
    charter: s.prework1.charterMilestones.map((m) => row(m.weeks, m.status)),
  };
}

// ---------- Tab 2. Search and Screen ----------
const leasePct = (leaseType: string, t: FacilitiesState["school"]) =>
  leaseType === "Gross" ? t.grossPct : leaseType === "Modified gross" ? t.modGrossPct : t.nnnPct;

const parkConflict = (sp: Space, o: OurSchoolResult) => o.outdoorRule === "Required on site"
  && (sp.outdoorAccess === "Nearby park" || sp.outdoorAccess === "None" || sp.outdoorSqft === 0);
const parkWarning = (sp: Space) => sp.outdoorAccess === "Nearby park" ? "Outdoor play must be on site. A nearby park cannot meet that rule."
  : "Your state requires outdoor space on site, and this space has none.";
const target = .13;
const strong = .20;
const rate = (sp: Space) => sp.rentIncrease ?? .03;

/** A blank charge shares the lease-type estimate with any known charge.
 * Reprice on a trial rent. An entered zero is a term, not an estimate. */
function sharedCharges(s: FacilitiesState, sp: Space, rent: number) {
  const share = leasePct(sp.leaseType, s.school);
  const estimate = rent * share;
  const nnn = sp.nnn ?? Math.max(0, estimate - N(sp.cam));
  const cam = sp.cam ?? Math.max(0, estimate - nnn);
  return { share, nnn, cam };
}

function pressure(s: FacilitiesState, o: OurSchoolResult, sp: Space, rent: Num) {
  const sqft = N(sp.sqft);
  const util = sp.utilities ?? sqft * s.school.utilitiesPerSqft;
  const fixed = (util + s.afford.repairs) * (1 + s.afford.utilRepairsIncrease) ** 4;
  const extras = sqft * (1 + s.afford.nnnCamIncrease) ** 4;
  const base = sqft * (1 + rate(sp)) ** 4;
  const E = o.nonSpaceExpenses;
  if (E == null || base <= 0) return { rentShare: null, fitRent: null };
  const { nnn, cam, share } = sharedCharges(s, sp, N(rent));
  const expenses = E + fixed + (nnn + cam) * extras + N(rent) * base;
  const rentShare = rent == null || expenses <= 0 ? null : rent * base / expenses;
  // With a missing charge, the total is max(known, rent × lease-type rate).
  // Solve both branches of B / (B + E) = target in opening-year $/sq ft.
  const factor = target / (1 - target);
  const withKnown = (E + fixed + (N(sp.nnn) + N(sp.cam)) * extras) * factor / base;
  const divisor = base - factor * share * extras;
  const fitRent = sp.nnn != null && sp.cam != null ? withKnown
    : divisor <= 0 ? null : Math.max(withKnown, (E + fixed) * factor / divisor);
  return { rentShare, fitRent };
}

function pressureText(share: number, fitRent: Num) {
  const level = share >= strong ? "High pressure. " : share >= .18 ? "Approaching 20%. " : share > target ? "Above 13%. " : "";
  return level + `Base rent is ${pct1(share)} of Year 5 operating expenses at full enrollment.` +
    (share > target && fitRent != null ? ` Starting at about ${money2(fitRent)} per sq ft per year would bring it to 13%.` : "");
}

export function screen(s: FacilitiesState, sp: Space, o: OurSchoolResult) {
  const t = s.school;
  if (!sp.address) return null;
  const size = blank(sp.sqft) || o.missing.capacity ? "" : N(sp.sqft) < o.rangeLow ? "Too small" : N(sp.sqft) > o.rangeHigh ? "Bigger than needed" : "Fits";
  const haveCost = N(sp.sqft) > 0 && !blank(sp.askingRent);
  const { nnn, cam } = sharedCharges(s, sp, N(sp.askingRent));
  const extra = haveCost ? nnn + cam : null;
  const monthly = haveCost ? (N(sp.sqft) * (N(sp.askingRent) + N(extra)) + (sp.utilities ?? N(sp.sqft) * t.utilitiesPerSqft) + s.afford.repairs) / 12 : null;
  const { rentShare, fitRent } = pressure(s, o, sp, sp.askingRent);
  const above = rentShare != null && rentShare > target;
  // C26
  const result =
    sp.zoning === "No" || parkConflict(sp, o) || size === "Too small" ? "Skip"
      : sp.zoning === "Needs a hearing" ? "Not zoned"
        : above ? "Above guideline"
          : sp.cdfi === "Yes" && sp.zoning === "Yes" && size && haveCost ? "Visit" : "Check first";
  // C27
  let why: string;
  if (sp.zoning === "No") why = "Zoning doesn't allow a school here.";
  else if (parkConflict(sp, o)) why = parkWarning(sp);
  else if (size === "Too small") why = `Too small for the space you need on ${tab("school")}.`;
  else if (sp.zoning === "Needs a hearing") why = "Not zoned for a school. Wildflower strongly discourages spaces that need a hearing, variance or rezoning: it can take months, may not be approved, and Sunlight won't release loan funds until zoning is confirmed in writing. Keep looking for spaces already zoned for a school. If you still consider this one, work with a land-use lawyer.";
  else if (above) why = pressureText(rentShare, fitRent);
  else why = (
    (sp.cdfi === "No" ? "Not in a CDFI investment area: talk to Wildflower about loan options. " : sp.cdfi !== "Yes" ? "Check the CDFI map. " : "") +
    (sp.zoning !== "Yes" ? "Call the zoning office. " : "") +
    (blank(sp.sqft) || blank(sp.askingRent) ? "Add sq ft and asking rent. " : "") +
    (o.missing.capacity ? "Complete planned places in Planning. " : "") +
    (result === "Visit" ? "Worth a visit. Bring your checklist." : "")
  ).trim();
  return { size, extra, monthly, rentShare, fitRent, result, why };
}

// ---------- Tab 5. Renovations Estimator ----------
export function renovations(s: FacilitiesState, spaceIndex: number) {
  const r = s.reno;
  const amt = s.spaces[spaceIndex].renoAmounts.map(N);
  const low = r.items.reduce((a, it, i) => a + it.low * amt[i], 0); // G20
  const high = r.items.reduce((a, it, i) => a + it.high * amt[i], 0); // G21
  const plan = (low + high) / 2; // G22
  const soft = plan * r.softPct; // G23
  const contingency = plan * r.contingencyPct; // G24
  const total = plan + soft + contingency; // G25
  const reqLow = r.items.reduce((a, it, i) => a + (it.kind === "Required" ? it.low * amt[i] : 0), 0);
  const reqHigh = r.items.reduce((a, it, i) => a + (it.kind === "Required" ? it.high * amt[i] : 0), 0);
  const required = (reqLow + reqHigh) / 2 * (1 + r.softPct + r.contingencyPct); // G26
  const nice = total - required; // G27
  return { low, high, plan, soft, contingency, total, required, nice };
}

// ---------- Tab 3. Visit and Check ----------
export function visit(s: FacilitiesState, i: number, o: OurSchoolResult) {
  const sp = s.spaces[i];
  if (!sp.address) return null;
  const reno = renovations(s, i);
  const req = sp.quotes.map((q) => q.required).filter(isNum);
  const nice = sp.quotes.map((q) => q.nice).filter(isNum);
  const quotesCount = req.length; // C39
  const hasRequiredCost = req.length > 0 || s.reno.items.some((item, j) => item.kind === "Required" && isNum(sp.renoAmounts[j]));
  const hasOptionalCost = nice.length > 0 || s.reno.items.some((item, j) => item.kind !== "Required" && isNum(sp.renoAmounts[j]));
  const requiredEst = req.length > 0 ? avg(req) : hasRequiredCost ? reno.required : null;
  const niceEst = nice.length > 0 ? avg(nice) : hasOptionalCost ? reno.nice : null;
  const mustHaves = mustHaveResult(s, i);
  const licensedFor = blank(sp.classroomSqft) || o.licensingMin === 0 ? null : roundDown(N(sp.classroomSqft) / o.licensingMin); // C43
  const outdoorKids: number | null =
    blank(sp.outdoorSqft) ? null : o.outdoorPerChild === 0 ? null : roundDown(N(sp.outdoorSqft) / o.outdoorPerChild); // C44
  const noOutdoor = !blank(sp.outdoorSqft) && N(sp.outdoorSqft) === 0;
  const tooSmall = licensedFor !== null && licensedFor < o.maxKids;
  // C45
  const approvals =
    sp.zoning === "No" || sp.licensingOk === "No" || parkConflict(sp, o) || tooSmall ? "Stop"
      : sp.zoning === "Yes" && sp.zoningLetter === "Yes" && sp.licensingOk === "Yes" && sp.cityWork !== "" && licensedFor !== null ? "Go" : "Not yet";
  const goodCount = countIf(sp.checks, "Good");
  const outdoorReady = o.outdoorRule === "Not required" ||
    (!!o.outdoorRule && o.outdoorRule !== "Don't know" && sp.outdoorAccess === "On site" && !noOutdoor && outdoorKids != null && outdoorKids >= o.fullClass);
  const ready = approvals === "Go" && goodCount === 10 && sp.cdfi === "Yes" && mustHaves === "Yes"
    && !!o.maxKids && outdoorReady && hasRequiredCost;
  const result = approvals === "Stop" ? "Stop" : ready ? "Ready for an offer" : "Not yet"; // C46
  // C47
  let next: string;
  if (sp.zoning === "No") next = "Zoning doesn't allow a school here.";
  else if (sp.licensingOk === "No") next = "The licensing office says the space won't work.";
  else if (parkConflict(sp, o)) next = parkWarning(sp);
  else if (tooSmall) next = `Too small: room for ${licensedFor} children, you need ${o.maxKids}.`;
  else if (ready) next = `Ready for an offer. Enter the landlord's terms on ${tab("afford")}.`;
  else {
    const problems = countIf(sp.checks, "Problem");
    const unknown = countIf(sp.checks, "Don't know");
    const rated = sp.checks.filter((c) => c !== "").length;
    next = (
      (sp.cdfi === "No" ? "Not in a CDFI investment area: talk to Wildflower about loan options. " : sp.cdfi !== "Yes" ? `Check the CDFI map on ${tab("search")}. ` : "") +
      (sp.zoning === "Needs a hearing" ? "Not zoned for a school: Wildflower strongly discourages spaces that need a hearing, variance or rezoning. If you go ahead, work with a land-use lawyer. " : sp.zoning !== "Yes" ? `Ask the zoning office if a school can go here (see ${tab("search")}). ` : "") +
      (sp.zoningLetter !== "Yes" ? "Get zoning in writing. " : "") +
      (rated === 0 ? "Visit and rate the 10 checks. " :
        (problems > 0 ? `${problems} problem(s) from the visit to resolve. ` : "") + (unknown > 0 ? `${unknown} visit check(s) still unknown. ` : "")) +
      (sp.cityWork === "" ? "Ask the building department what work is required. " : "") +
      (sp.licensingOk !== "Yes" ? "Get the licensing office's OK. " : "") +
      (blank(sp.classroomSqft) ? "Measure the classroom space. " : "") +
      (noOutdoor && o.outdoorRule !== "Not required" ? "Verify permission and licensing for off-site play. " :
        typeof outdoorKids === "number" && outdoorKids < o.fullClass ? "Outdoor space is small for simultaneous play. " : !outdoorReady ? "Confirm the outdoor space and local rule. " : "") +
      (mustHaves === "No" ? "Doesn't meet a must-have. " : mustHaves !== "Yes" ? "Check it against your must-haves. " : "") +
      (o.missing.capacity ? "Complete planned places in Planning. " : "") +
      (quotesCount === 0 ? "Get at least two contractor quotes. " : quotesCount === 1 ? "Get a second contractor quote (Sunlight requires two). " : "")
    ).trim();
  }
  // quotesCount and niceQuotesCount say where requiredEst and niceEst came from: quotes when above 0, else the estimator.
  return { reno, hasRequiredCost, hasOptionalCost, quotesCount, niceQuotesCount: nice.length, requiredEst, niceEst, licensedFor, outdoorKids, approvals, result, next };
}

// ---------- Tab 4. Can We Afford This Space: the offer table ----------
function cashBeforeOpening(sp: Space, required: Num) {
  const sqft = N(sp.sqft);
  const months = sp.monthsBeforeOpening;
  const price = sp.rentOffered ?? sp.askingRent;
  if (months == null || !sqft || price == null) return { before: null, upfront: null, untilReimbursed: null };
  const baseMonths = Math.max(0, months - N(sp.freeMonths));
  const before = (baseMonths * price * sqft + months * ((N(sp.nnn) + N(sp.cam)) * sqft + N(sp.utilities))) / 12;
  if (sp.deposit == null || required == null) return { before, upfront: null, untilReimbursed: null };
  const upfront = before + sp.deposit + Math.max(0, required - N(sp.ti));
  return { before, upfront, untilReimbursed: before + sp.deposit + required };
}

export function offer(s: FacilitiesState, i: number, o: OurSchoolResult) {
  const sp = s.spaces[i];
  if (!sp.address) return null;
  const t = s.school;
  const sc = screen(s, sp, o)!;
  const v = visit(s, i, o)!;
  const sqft = sp.sqft; // row 21
  const rent = !blank(sp.rentOffered) ? N(sp.rentOffered) : N(sp.askingRent); // row 25
  const inc = rate(sp);
  const hasRent = N(sqft) > 0 && (sp.rentOffered != null || sp.askingRent != null);
  const { nnn, cam, share } = sharedCharges(s, sp, rent);
  const nnnBlank = blank(sp.nnn), camBlank = blank(sp.cam);
  const estimate = nnnCamEstimate(sp, share, nnnBlank, camBlank);
  const utilities = blank(sp.utilities) ? N(sqft) * t.utilitiesPerSqft : N(sp.utilities); // row 32
  const requiredReno = v.requiredEst == null ? null : Math.max(0, v.requiredEst - N(sp.ti)); // row 41
  const allReno = v.requiredEst == null || v.niceEst == null ? null : Math.max(0, v.requiredEst + v.niceEst - N(sp.ti)); // row 42
  const monthlyY1 = (N(sqft) * (rent + nnn + cam) + utilities) / 12; // row 44
  const monthlyTotal = hasRent ? monthlyY1 + s.afford.repairs / 12 : null;
  const { rentShare, fitRent } = pressure(s, o, sp, hasRent ? rent : null);
  const overFit = fitRent == null || !hasRent ? null : rent - fitRent;
  const above = rentShare != null && rentShare > target;
  const { upfront, untilReimbursed } = cashBeforeOpening({ ...sp, nnn, cam, utilities }, v.hasRequiredCost ? v.requiredEst : null);
  // row 49
  const result =
    sp.personalGuarantee === "Yes" || v.result === "Stop" || sc.result === "Skip" ? "Stop"
      : sc.result === "Not zoned" ? "Not zoned"
        : above ? "Above guideline"
          : v.result === "Ready for an offer" && rentShare != null && upfront != null && sp.personalGuarantee === "No" ? "Go" : "Not yet";
  // row 50
  let next: string;
  if (sp.personalGuarantee === "Yes") next = "The landlord wants a personal guarantee. Don't sign one.";
  else if (v.result === "Stop") next = `Stop on ${tab("visit")}: ` + v.next;
  else if (sc.result === "Skip") next = `Skip on ${tab("search")}: ` + sc.why;
  else if (sc.result === "Not zoned") next = sc.why;
  else if (above) next = pressureText(rentShare, fitRent);
  else if (!hasRent) next = "Enter rentable square feet and base rent.";
  else if (rentShare == null) next = "Review the Year 5 expenses in Planning to compare this rent.";
  else if (upfront == null) next = "Check the deposit, months before opening and required work.";
  else if (sp.personalGuarantee !== "No") next = "Confirm that the landlord will not require a personal guarantee.";
  else if (result === "Go") next = `Looks good. Pick this space at the top to see every year of the lease, run the numbers through your budget, then make your offer on ${tab("loi")}.`;
  else next = `Finish ${tab("visit")} first. ` + v.next;
  return {
    name: sp.address, visitResult: v.result, sqft: N(sqft), leaseType: sp.leaseType, rent, inc, nnn, cam, nnnCamEstimate: estimate, utilities,
    freeMonths: N(sp.freeMonths), leaseYears: N(sp.leaseYears), monthsBeforeOpening: N(sp.monthsBeforeOpening),
    requiredReno, allReno, monthlyY1, fitRent, overFit, result, next,
    hasRent, hasRequiredCost: v.hasRequiredCost, monthlyTotal, rentShare, upfront, untilReimbursed,
    requiredEstBeforeTi: v.requiredEst, cityWork: sp.cityWork,
  };
}

/**
 * Where an NNN/CAM estimate comes from, in words, when one or both are blank. `label` is what Afford shows next to
 * "NNN and CAM used" ("" when both were entered).
 */
function nnnCamEstimate(sp: Space, share: number, nnnBlank: boolean, camBlank: boolean) {
  const known = sp.leaseType && sp.leaseType !== "Don't know";
  const why = !(nnnBlank || camBlank) ? ""
    : sp.rentOffered == null && sp.askingRent == null ? "no rent entered yet"
      : share === 0 && sp.leaseType === "Gross" ? "Gross lease: included in rent"
        : `estimated from lease type (${known ? sp.leaseType : "lease type not known"}: ${pct0(share)} of rent)`;
  const label = !why ? "" : nnnBlank && camBlank ? why : `${nnnBlank ? "NNN" : "CAM"}: ${why}`;
  return { nnn: nnnBlank, cam: camBlank, why, label };
}

// ---------- Tab 4: the space picked at the top, year by year ----------
export function lease(s: FacilitiesState, o: OurSchoolResult) {
  const t = s.school, a = s.afford;
  const idx = Math.min(Math.max(a.selected, 1), MAX_SPACES) - 1;
  const of = offer(s, idx, o);
  const from = {
    sqft: of?.sqft ?? 0, rent: of?.rent ?? 0, increase: of?.inc ?? 0, nnn: of?.nnn ?? 0, cam: of?.cam ?? 0,
    utilities: of?.utilities ?? 0, freeMonths: of?.freeMonths ?? 0, leaseYears: of?.leaseYears ?? 0, monthsBeforeOpening: of?.monthsBeforeOpening ?? 0,
  }; // B57:B65
  const c = a.counter;
  const pick = (k: keyof typeof from) => (blank(c[k]) ? from[k] : N(c[k])); // D57:D65
  const listing = s.spaces[idx];
  const trial = {
    ...listing,
    sqft: c.sqft ?? listing.sqft,
    rentOffered: c.rent ?? listing.rentOffered,
    rentIncrease: c.increase ?? listing.rentIncrease,
    nnn: c.nnn ?? listing.nnn, cam: c.cam ?? listing.cam,
    utilities: c.utilities ?? listing.utilities,
    monthsBeforeOpening: c.monthsBeforeOpening ?? listing.monthsBeforeOpening,
    freeMonths: c.freeMonths ?? listing.freeMonths,
  };
  const sqft = N(trial.sqft), price = trial.rentOffered ?? trial.askingRent;
  const rent = N(price), increase = rate(trial);
  const { nnn, cam } = sharedCharges(s, trial, rent);
  const utilities = trial.utilities ?? sqft * t.utilitiesPerSqft;
  const freeMonths = N(trial.freeMonths), monthsBeforeOpening = N(trial.monthsBeforeOpening), leaseYears = pick("leaseYears");
  const used = { sqft, rent, increase, nnn, cam, utilities, freeMonths, leaseYears, monthsBeforeOpening };
  const hasRent = !!of && sqft > 0 && price != null;
  const monthlyTotal = hasRent ? ((rent + nnn + cam) * sqft + utilities + a.repairs) / 12 : null;
  const { rentShare, fitRent } = pressure(s, o, trial, hasRent ? price : null);
  const { before, upfront, untilReimbursed } = cashBeforeOpening({ ...trial, nnn, cam, utilities },
    of?.hasRequiredCost ? of.requiredEstBeforeTi : null);
  // Where the NNN and CAM in `used` came from, for the note in the letter of intent's terms.
  const nnnCamFrom = (k: "nnn" | "cam"): "counteroffer" | "estimate" | "entered" => (!blank(c[k]) ? "counteroffer" : of?.nnnCamEstimate[k] ? "estimate" : "entered");
  const years = Array.from({ length: YEARS }, (_, k) => {
    const y = k + 1;
    const inLease = y <= leaseYears ? 1 : 0; // row 94
    const children = o.children[k], tuition = o.tuitionRevenue[k], other = N(t.otherRevenue);
    const revenue = tuition + other; // row 74
    const rentY = -sqft * rent * Math.pow(1 + increase, y - 1) * inLease; // row 76
    const free = Math.min(Math.max(freeMonths - monthsBeforeOpening - 12 * k, 0), 12) / 12 * -rentY; // row 77
    const nnnY = -sqft * nnn * Math.pow(1 + a.nnnCamIncrease, y - 1) * inLease; // row 78
    const camY = -sqft * cam * Math.pow(1 + a.nnnCamIncrease, y - 1) * inLease; // row 79
    const utilY = -utilities * Math.pow(1 + a.utilRepairsIncrease, y - 1) * inLease; // row 80
    const repairsY = -a.repairs * Math.pow(1 + a.utilRepairsIncrease, y - 1) * inLease; // row 81
    const total = -(rentY + free + nnnY + camY + utilY + repairsY); // row 82
    const dealRent = inLease === 0 ? 0 : rent * Math.pow(1 + increase, y - 1); // row 96
    return { year: y, inLease, children, tuition, other, revenue, rent: rentY, free, nnn: nnnY, cam: camY, utilities: utilY, repairs: repairsY, total, dealRent };
  });
  const requiredReno = -(of?.requiredReno ?? 0); // B84
  const niceReno = of?.allReno == null ? null : -(of.allReno + requiredReno); // B85
  const rentBeforeOpening = -N(before);
  const totalBeforeOpening = upfront == null ? null : -upfront;
  const status = !hasRent ? "Missing rent" : rentShare == null ? "Missing expenses" :
    rentShare >= strong ? "High pressure" : rentShare > target ? "Above 13%" : "At or below 13%";
  let message = !hasRent ? "Enter rentable area and annual base rent per square foot."
    : rentShare == null ? "Complete your Year 5 operating expenses in Planning to compare base rent."
    : pressureText(rentShare, fitRent) + " Check cash while enrollment grows.";
  if (hasRent && leaseYears < 5) message += " Year 5 assumes the same terms continue.";
  if (hasRent && trial.rentIncrease == null) message += " Estimated rent growth is 3% a year.";
  if (upfront != null && untilReimbursed != null && untilReimbursed > upfront) {
    message += ` If the landlord reimburses work later, allow ${money0(untilReimbursed)} up front.`;
  }
  const summary = {
    requiredReno: of?.hasRequiredCost ? -requiredReno : null, niceReno: niceReno == null ? null : -niceReno,
    rentBeforeOpening: before, deposit: listing.deposit, totalBeforeOpening: upfront,
    costY1: hasRent && leaseYears >= 1 ? years[0].total : null, costY2: hasRent && leaseYears >= 2 ? years[1].total : null, costY3: hasRent && leaseYears >= 3 ? years[2].total : null, fitRentY1: fitRent,
  };
  return { rentShare, fitRent, hasRent, hasRequiredCost: !!of?.hasRequiredCost, monthlyTotal, upfront, untilReimbursed,
    selectedIndex: idx, selectedName: of?.name ?? "", from, used, usedFrom: { nnn: nnnCamFrom("nnn"), cam: nnnCamFrom("cam") }, years, requiredReno, niceReno, rentBeforeOpening, totalBeforeOpening, status, message, summary, offer: of };
}
export type LeaseResult = ReturnType<typeof lease>;

// ---------- Tab 6. Making an Offer (LOI) ----------
export function loi(s: FacilitiesState, o: OurSchoolResult, L: LeaseResult) {
  const { sqft, rent, increase } = L.used;
  const none = !L.hasRent;
  const above = L.rentShare != null && L.rentShare > target;
  const gr = above && L.fitRent != null ? Math.min(rent, roundDown(L.fitRent, 2)) : rent;
  const push = none ? "Enter the rentable area and rent."
    : L.rentShare == null ? "Check your Year 5 expenses before choosing a rent to propose."
    : above ? pressureText(L.rentShare, L.fitRent)
    : L.rentBeforeOpening < 0 ? "Ask when rent and other charges start. Try for no charges until opening."
    : "Ask for a zoning and licensing contingency and no personal guarantee.";
  const of = L.offer;
  const ti = none || !of?.hasRequiredCost ? null : of.requiredEstBeforeTi;
  return {
    space: L.selectedName, status: L.status, message: L.message, push,
    terms: {
      "Rentable sq ft": none ? "" : String(sqft),
      "Rent starts": "When the school opens",
      "Free rent (months)": none ? "" : String(L.used.freeMonths),
      "Base rent ($ per sq ft per year)": none ? "" : money2(gr),
      "Yearly increase": none ? "" : pct1(Math.min(increase, 0.03)).replace(".0%", "%"),
      "Year 1 rent (ramp)": "",
      "Year 2 rent (ramp)": "",
      "Early access": "[60] days before opening, no rent",
      "Lease length (years)": none ? "" : String(L.used.leaseYears),
      "Renewal options": "Two 5-year options at a fixed or capped increase",
      "Landlord money for renovations ($)": ti === null ? "" : money0(ti),
      "Same, per sq ft ($)": ti === null || sqft === 0 ? "" : money2(ti / sqft),
      "Landlord's work": none ? "" : of?.cityWork ? of.cityWork : `Ask the building department; record it on ${tab("visit")}`,
      "NNN and CAM": "Landlord states its estimate and gives 2 years of actuals; controllable CAM increases capped at 5%",
      "Security deposit ($)": none ? "" : money0(xround(sqft * gr / 12, -2)),
      "Personal guarantee": "None",
      "Zoning and licensing contingency": "Yes, with zoning confirmed in writing by the city",
      "Exclusivity and LOI expiration": "30 days and 60 days",
    } as Record<string, string>,
    notes: {
      "Year 1 rent (ramp)": "Negotiate temporary relief based on opening cash flow.",
      "Year 2 rent (ramp)": "Review the second year of enrollment and cash flow.",
      "NNN and CAM": none || !of ? "" : nnnCamNote(L, of),
    } as Record<string, string>,
    numbers: { gr, deposit: xround(sqft * gr / 12, -2), ti },
  };
}

/**
 * The note under "NNN and CAM" in the offer: the NNN and CAM the offer's numbers use (the counteroffer's, when one is
 * entered), and where each came from. Never a bare $0.00.
 */
function nnnCamNote(L: LeaseResult, of: NonNullable<ReturnType<typeof offer>>): string {
  const u = L.used, from = L.usedFrom, why = of.nnnCamEstimate.why;
  const NO_RENT = !L.hasRent, GROSS = of.leaseType === "Gross";
  const estimateWhy = !NO_RENT && why === "no rent entered yet" ? "estimated from lease type" : why;
  const total = money2(u.nnn + u.cam);
  const source = (k: "nnn" | "cam") => from[k] === "counteroffer" ? "from your counteroffer" : from[k] === "entered" ? "as entered"
    // Both blank on Afford, and the counteroffer replaced only NNN: the lease-type estimate had put it all under NNN.
    : k === "cam" && of.nnnCamEstimate.nnn && from.nnn === "estimate" ? "(not entered; Afford's estimate from lease type puts it all under NNN)"
      : NO_RENT ? "(no rent entered yet to estimate from)" : GROSS ? "(Gross lease: included in rent)" : estimateWhy;
  const part = (k: "nnn" | "cam") => `${k.toUpperCase()} ${money2(u[k])} ${source(k)}`;
  const estimated = from.nnn === "estimate" || from.cam === "estimate";
  let what: string;
  if (from.nnn === "estimate" && from.cam === "estimate") {
    // Both blank: one estimate from the lease type covers NNN and CAM together.
    what = NO_RENT ? `Afford is using ${total} per sq ft for NNN and CAM: there's no rent entered yet for this space, so there's nothing to estimate them from.`
      : GROSS ? `Afford is using ${total} per sq ft for NNN and CAM. Gross lease: included in rent.`
        : `Afford is using ${total} per sq ft for NNN and CAM, ${estimateWhy}.`;
  } else if (from.nnn === from.cam) what = `Afford is using ${total} per sq ft for NNN and CAM (NNN ${money2(u.nnn)} and CAM ${money2(u.cam)}, ${source("nnn")}).`;
  else what = `Afford is using ${total} per sq ft for NNN and CAM: ${part("nnn")}, ${part("cam")}.`;
  const next = !estimated ? (from.nnn === "entered" || from.cam === "entered" ? " Make sure it matches the landlord's numbers." : "")
    : NO_RENT ? " Enter the rent for this space, or the landlord's NNN and CAM, on Afford."
      : GROSS ? " Check with the landlord that rent includes taxes, insurance and upkeep."
        : " Replace it with the landlord's number.";
  return what + next;
}

// ---------- Tab 7. Lease Checklist ----------
export function leaseChecklist(s: FacilitiesState) {
  const items = CONTENT.lease.items as readonly { priority: string }[];
  const st = s.lease.items.map((x) => x.status);
  return {
    dealBreakersOpen: items.filter((it, i) => it.priority === "Deal-breaker" && st[i] !== "OK" && st[i] !== "N/A").length, // C26
    mustNegotiateProblems: items.filter((it, i) => it.priority === "Must negotiate" && st[i] === "Problem").length, // C27
    notChecked: st.filter((x) => x === "").length, // C28
  };
}

// ---------- Tab 8. After We Sign ----------
const edate = (iso: string, months: number) => {
  const d = new Date(iso + "T00:00:00Z");
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
};
export function afterSign(s: FacilitiesState, todayIso = new Date().toISOString().slice(0, 10)) {
  const f = s.after.fields;
  const start = f["Lease start date"] || "";
  const years = parseFloat(f["Length of lease (years)"] || "");
  const months = parseFloat(f["Months before lease end to give renewal notice"] || "");
  const leaseEnd = start && isFinite(years) ? addDays(edate(start, years * 12), -1) : ""; // B12
  const renewalDeadline = leaseEnd && isFinite(months) ? edate(leaseEnd, -months) : ""; // B15
  const daysToRenewal = renewalDeadline ? Math.round((Date.parse(renewalDeadline) - Date.parse(todayIso)) / 86400000) : null; // B16
  const items = CONTENT.after.checklist as readonly { header: boolean }[];
  const done = s.after.checklist.filter((c, i) => !items[i].header && c.done === "Yes").length;
  const na = s.after.checklist.filter((c, i) => !items[i].header && c.done === "N/A").length;
  return { leaseEnd, renewalDeadline, daysToRenewal, renewalSoon: daysToRenewal !== null && daysToRenewal < 365, checklistDone: `${done} of ${27 - na}` };
}

// ---------- everything at once ----------
export function computeAll(s: FacilitiesState, todayIso?: string) {
  const o = ourSchool(s);
  const L = lease(s, o);
  return {
    prework2: prework2(s),
    school: o,
    timeline: timeline(s, todayIso),
    spaces: s.spaces.map((sp, i) => {
      const view = sp.address ? propertyView(s, i) : s;
      return { screen: screen(view, sp, o), visit: visit(view, i, o), offer: offer(view, i, o), reno: renovations(view, i) };
    }),
    lease: L,
    loi: loi(s, o, L),
    leaseChecklist: leaseChecklist(s),
    after: afterSign(s, todayIso),
  };
}
export type Computed = ReturnType<typeof computeAll>;

// Planning rounds rent and other charges separately. Round cents first just
// like the saved snapshot so a trial can be compared with it line for line.
export function planningSpaceCost(rent: number, extras: number) {
  const dollars = (n: number) => Math.round(Math.round((n + Number.EPSILON) * 100) / 100);
  return dollars(rent) + dollars(extras);
}

/** Preview only. Extend a short lease solely for these five trial rows. Do
 * not rewrite terms, duplicate the plan's pre-opening rent or infer bank cash. */
export function tryInPlan(s: FacilitiesState, c: Computed) {
  const plan = readPlanning(s);
  const current = c.lease;
  if (plan?.rentMonthly == null || !current.hasRent) return null;
  const term = current.used.leaseYears;
  const counter = s.afford.counter;
  const months = counter.monthsBeforeOpening ?? s.spaces[current.selectedIndex].monthsBeforeOpening;
  const assumed = term >= 5 ? current : lease({
    ...s,
    afford: { ...s.afford, counter: { ...counter, leaseYears: 5 } },
  }, c.school);
  const openingRent = plan.rentMonthly;
  const years = assumed.years.slice(0, 5).map(y => {
    const planned = plan.activeSpace?.yearCosts[y.year - 1] ?? plan.estimatedYearCosts?.[y.year - 1] ?? openingRent * 12 * 1.03 ** (y.year - 1);
    const cost = months == null && current.used.freeMonths > 0 ? null :
      planningSpaceCost(-(y.rent + y.free), -(y.nnn + y.cam + y.utilities + y.repairs));
    return { year: y.year, planned, cost, change: cost == null ? null : cost - planned, assumed: y.year > term };
  });
  const upfrontChange = current.upfront == null || plan.rentBeforeOpening == null ? null : current.upfront - plan.rentBeforeOpening;
  return { upfrontChange, years };
}
