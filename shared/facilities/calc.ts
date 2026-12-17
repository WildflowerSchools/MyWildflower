// Business rules of the Facilities Toolkit: a line-by-line port of the formulas in
// Amy Gips's "Wildflower School Facilities Toolkit v41" Google Sheet.
// Each block names the sheet cells it reproduces. Keep it that way so the two can be compared.
// Pure functions, no I/O: runs the same on the server and in the browser.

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
const floorQuarter = (x: number) => roundDown(x * 4) / 4; // ROUNDDOWN(x*4,0)/4
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** TEXT(x,"0%"), TEXT(x,"0.0%"), TEXT(x,"$0.00"), TEXT(x,"$#,##0") */
export const pct0 = (x: number) => `${xround(x * 100)}%`;
export const pct1 = (x: number) => `${xround(x * 100, 1).toFixed(1)}%`;
export const money2 = (x: number) => `${x < 0 ? "-" : ""}$${Math.abs(xround(x, 2)).toFixed(2)}`;
export const money0 = (x: number) => `${x < 0 ? "-" : ""}$${Math.abs(xround(x)).toLocaleString("en-US")}`;
const countIf = (xs: string[], v: string) => xs.filter((x) => x === v).length;

// ---------- Prework 2 ----------
/** Shown instead of a number worked out from a licensing rule the team hasn't filled in yet. */
export const LICENSING_BLANK = "Fill in your state's licensing rules (Prework 2)";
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
  const maxKids = Math.max(...children);
  const tuitionRevenue = children.map((k, i) => k * N(t.tuition) * Math.pow(1 + t.yearlyIncrease, i)); // row 23
  const totalRevenue = tuitionRevenue.map((r) => r + N(t.otherRevenue)); // row 24
  const otherSpaces = p2.mustHaveSqft; // B42 / B20
  const spaceNeeded = (maxKids * Math.max(t.sqftPerChild, p2.licensingSqftPerChild) + otherSpaces + t.bathrooms * t.sqftPerBathroom) * (1 + t.wallsPct); // B25
  const rangeLow = spaceNeeded * t.rangeLowPct; // B26
  const rangeHigh = spaceNeeded * t.rangeHighPct; // C26
  const withNice = spaceNeeded + p2.niceSqft * (1 + t.wallsPct); // B27
  const toilets = p2.childrenPerToilet === 0 ? 0 : roundUp(maxKids / p2.childrenPerToilet); // B28
  const kidsPerClassroom = N(t.classrooms) === 0 ? 0 : roundUp(maxKids / N(t.classrooms));
  const outdoorNeeded = p2.outdoorSqftPerChild * kidsPerClassroom; // B29
  const guidelineYear3 = t.guidelinePct * totalRevenue[2]; // B30
  return {
    children, maxKids, tuitionRevenue, totalRevenue, otherSpaces, spaceNeeded, rangeLow, rangeHigh, withNice,
    toilets, outdoorNeeded, guidelineYear3, guidelineYear3Monthly: guidelineYear3 / 12,
    // The sheet shows 0 when the licensing rule behind a number is blank; the toolkit says to fill it in instead.
    // Outdoor space a state doesn't require is not missing.
    missing: { toilets: p2.missing.childrenPerToilet, outdoor: p2.missing.outdoorSqftPerChild && p2.outdoorRule !== "Not required" },
    licensingMin: p2.licensingSqftPerChild, // B55
    outdoorPerChild: p2.outdoorSqftPerChild, // B49
    outdoorRule: p2.outdoorRule,
    // for "Outdoor space is small for a full class" (tab 3)
    fullClass: N(t.classrooms) === 0 ? maxKids : roundUp(maxKids / N(t.classrooms)),
  };
}
export type OurSchoolResult = ReturnType<typeof ourSchool>;

// ---------- Prework 1 timeline ----------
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

export function screen(s: FacilitiesState, sp: Space, o: OurSchoolResult) {
  const t = s.school;
  if (!sp.address) return null;
  const g = t.guidelinePct;
  const rev3 = o.totalRevenue[2];
  const size = blank(sp.sqft) ? "" : N(sp.sqft) < o.rangeLow ? "Too small" : N(sp.sqft) > o.rangeHigh ? "Bigger than needed" : "Fits"; // C16
  const haveCost = !blank(sp.sqft) && !blank(sp.askingRent);
  const extra = haveCost ? N(sp.askingRent) * leasePct(sp.leaseType, t) : null; // C21
  const monthly = haveCost ? N(sp.sqft) * (N(sp.askingRent) + N(extra) + t.utilitiesPerSqft) / 12 : null; // C22
  const pctY3 = haveCost && rev3 !== 0 ? N(sp.sqft) * (N(sp.askingRent) * Math.pow(1 + t.yearlyIncrease, 2) + N(extra) + t.utilitiesPerSqft) / rev3 : null; // C23
  const fitRent = N(sp.sqft) === 0 ? null : (g * rev3 / N(sp.sqft) - t.utilitiesPerSqft) / (Math.pow(1 + t.yearlyIncrease, 2) + leasePct(sp.leaseType, t)); // C24
  const above = pctY3 !== null && pctY3 > g;
  // C26
  const result =
    sp.zoning === "No" || size === "Too small" ? "Skip"
      : sp.zoning === "Needs a hearing" ? "Not zoned"
        : above ? "Above guideline"
          : sp.cdfi === "Yes" && sp.zoning === "Yes" ? "Visit" : "Check first";
  // C27
  let why: string;
  if (sp.zoning === "No") why = "Zoning doesn't allow a school here.";
  else if (size === "Too small") why = `Too small for the space you need on ${tab("school")}.`;
  else if (sp.zoning === "Needs a hearing") why = "Not zoned for a school. Wildflower strongly discourages spaces that need a hearing, variance or rezoning: it can take months, may not be approved, and Sunlight won't release loan funds until zoning is confirmed in writing. Keep looking for spaces already zoned for a school. If you still consider this one, work with a land-use lawyer.";
  else if (above) why = `Rough cost is about ${pct0(pctY3!)} of revenue in year 3, above the 16% guideline. Asking base rent would need to be about ${money2(N(fitRent))} per sq ft to fit. Check it against your budget, or ask whether the landlord will come down.`;
  else why = (
    (sp.cdfi === "No" ? "Not in a CDFI investment area: talk to Wildflower about loan options. " : sp.cdfi !== "Yes" ? "Check the CDFI map. " : "") +
    (sp.zoning !== "Yes" ? "Call the zoning office. " : "") +
    (blank(sp.sqft) || blank(sp.askingRent) ? "Add sq ft and asking rent. " : "") +
    (sp.cdfi === "Yes" && sp.zoning === "Yes" ? `Worth a visit. Use ${tab("visit")}.` : "")
  ).trim();
  return { size, extra, monthly, pctY3, fitRent, result, why };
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
  const requiredEst = req.length > 0 ? avg(req) : reno.required; // C40
  const niceEst = nice.length > 0 ? avg(nice) : req.length > 0 ? 0 : reno.nice; // C41
  const licensedFor = blank(sp.classroomSqft) || o.licensingMin === 0 ? null : roundDown(N(sp.classroomSqft) / o.licensingMin); // C43
  const outdoorKids: number | "Using a park" | null =
    blank(sp.outdoorSqft) ? null : N(sp.outdoorSqft) === 0 ? "Using a park" : o.outdoorPerChild === 0 ? null : roundDown(N(sp.outdoorSqft) / o.outdoorPerChild); // C44
  const noOutdoor = !blank(sp.outdoorSqft) && N(sp.outdoorSqft) === 0;
  const tooSmall = licensedFor !== null && licensedFor < o.maxKids;
  // C45
  const approvals =
    sp.zoning === "No" || sp.licensingOk === "No" || tooSmall || (noOutdoor && o.outdoorRule === "Required on site") ? "Stop"
      : sp.zoning === "Yes" && sp.zoningLetter === "Yes" && sp.licensingOk === "Yes" && sp.cityWork !== "" && licensedFor !== null ? "Go" : "Not yet";
  const goodCount = countIf(sp.checks, "Good");
  const ready = approvals === "Go" && goodCount === 10 && sp.cdfi === "Yes" && sp.mustHaves === "Yes";
  const result = approvals === "Stop" ? "Stop" : ready ? "Ready for an offer" : "Not yet"; // C46
  // C47
  let next: string;
  if (sp.zoning === "No") next = "Zoning doesn't allow a school here.";
  else if (sp.licensingOk === "No") next = "The licensing office says the space won't work.";
  else if (tooSmall) next = `Too small: room for ${licensedFor} children, you need ${o.maxKids}.`;
  else if (noOutdoor && o.outdoorRule === "Required on site") next = "Your state requires outdoor space on site, and this space has none.";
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
      (noOutdoor && o.outdoorRule !== "Not required" ? "Check the park meets licensing rules. " :
        typeof outdoorKids === "number" && outdoorKids < o.fullClass ? "Outdoor space is small for a full class. " : "") +
      (sp.mustHaves === "No" ? "Doesn't meet a must-have (Prework 2). " : sp.mustHaves !== "Yes" ? "Check it against your must-haves (Prework 2). " : "") +
      (quotesCount === 0 ? "Get at least two contractor quotes. " : quotesCount === 1 ? "Get a second contractor quote (Sunlight requires two). " : "")
    ).trim();
  }
  // quotesCount and niceQuotesCount say where requiredEst and niceEst came from: quotes when above 0, else the estimator.
  return { reno, quotesCount, niceQuotesCount: nice.length, requiredEst, niceEst, licensedFor, outdoorKids, approvals, result, next };
}

// ---------- Tab 4. Can We Afford This Space: the offer table ----------
export function offer(s: FacilitiesState, i: number, o: OurSchoolResult) {
  const sp = s.spaces[i];
  if (!sp.address) return null;
  const t = s.school;
  const g = t.guidelinePct;
  const sc = screen(s, sp, o)!;
  const v = visit(s, i, o)!;
  const sqft = sp.sqft; // row 21
  const rent = !blank(sp.rentOffered) ? N(sp.rentOffered) : N(sp.askingRent); // row 25
  const inc = N(sp.rentIncrease);
  // Rows 29-30. The sheet estimates NNN and CAM together from the lease type when both are blank. When only one is
  // filled in, the sheet counts the blank one as $0; the toolkit gives the blank one what the same estimate doesn't
  // already cover (never below $0), so the two together never go above the estimate and nothing is counted twice.
  const share = leasePct(sp.leaseType, t);
  const nnnBlank = blank(sp.nnn), camBlank = blank(sp.cam), bothBlank = nnnBlank && camBlank;
  const est = rent * share;
  const nnn = bothBlank ? est : nnnBlank ? Math.max(0, est - N(sp.cam)) : N(sp.nnn); // row 29
  const cam = bothBlank ? 0 : camBlank ? Math.max(0, est - N(sp.nnn)) : N(sp.cam); // row 30
  const estimate = nnnCamEstimate(sp, share, rent, nnnBlank, camBlank);
  const utilities = blank(sp.utilities) ? N(sqft) * t.utilitiesPerSqft : N(sp.utilities); // row 32
  const requiredReno = Math.max(0, N(v.requiredEst) - N(sp.ti)); // row 41
  const allReno = Math.max(0, N(v.requiredEst) + N(v.niceEst) - N(sp.ti)); // row 42
  const monthlyY1 = (N(sqft) * (rent + nnn + cam) + utilities) / 12; // row 44
  const rev1 = o.totalRevenue[0], rev3 = o.totalRevenue[2];
  const pctY1 = rev1 === 0 ? null : monthlyY1 * 12 / rev1; // row 45
  const pctY3 = rev3 === 0 ? null : (N(sqft) * (rent * Math.pow(1 + inc, 2) + nnn + cam) + utilities) / rev3; // row 46
  const fitRent = N(sqft) === 0 ? null : ((g * rev3 - utilities) / N(sqft) - nnn - cam) / Math.pow(1 + inc, 2); // row 47
  const overFit = fitRent === null ? null : rent - fitRent; // row 48
  const above = pctY3 !== null && pctY3 > g;
  // row 49
  const result =
    sp.personalGuarantee === "Yes" || v.result === "Stop" || sc.result === "Skip" ? "Stop"
      : sc.result === "Not zoned" ? "Not zoned"
        : above ? "Above guideline"
          : v.result === "Ready for an offer" ? "Go" : "Not yet";
  // row 50
  let next: string;
  if (sp.personalGuarantee === "Yes") next = "The landlord wants a personal guarantee. Don't sign one.";
  else if (v.result === "Stop") next = `Stop on ${tab("visit")}: ` + v.next;
  else if (sc.result === "Skip") next = `Skip on ${tab("search")}: ` + sc.why;
  else if (sc.result === "Not zoned") next = sc.why;
  else if (above) next = `The space would cost ${pct1(pctY3!)} of revenue in year 3, above the ${pct0(g)} guideline. Starting base rent would need to be about ${money2(N(fitRent))} per sq ft to fit. Check it against your budget.`;
  else if (result === "Go") next = `Looks good. Pick this space at the top to see every year of the lease, run the numbers through your budget, then make your offer on ${tab("loi")}.`;
  else next = `Finish ${tab("visit")} first. ` + v.next;
  return {
    name: sp.address, visitResult: v.result, sqft: N(sqft), leaseType: sp.leaseType, rent, inc, nnn, cam, nnnCamEstimate: estimate, utilities,
    freeMonths: N(sp.freeMonths), leaseYears: N(sp.leaseYears), monthsBeforeOpening: N(sp.monthsBeforeOpening),
    requiredReno, allReno, monthlyY1, pctY1, pctY3, fitRent, overFit, result, next,
    requiredEstBeforeTi: N(v.requiredEst), cityWork: sp.cityWork,
  };
}

/**
 * Where an NNN/CAM estimate comes from, in words, when one or both are blank. `label` is what Afford shows next to
 * "NNN and CAM used" ("" when both were entered).
 */
function nnnCamEstimate(sp: Space, share: number, rent: number, nnnBlank: boolean, camBlank: boolean) {
  const known = sp.leaseType && sp.leaseType !== "Don't know";
  const why = !(nnnBlank || camBlank) ? ""
    : rent === 0 ? "no rent entered yet"
      : share === 0 && sp.leaseType === "Gross" ? "Gross lease: included in rent"
        : `estimated from lease type (${known ? sp.leaseType : "lease type not known"}: ${pct0(share)} of rent)`;
  const label = !why ? "" : nnnBlank && camBlank ? why : `${nnnBlank ? "NNN" : "CAM"}: ${why}`;
  return { nnn: nnnBlank, cam: camBlank, why, label };
}

// ---------- Tab 4: the space picked at the top, year by year ----------
export function lease(s: FacilitiesState, o: OurSchoolResult) {
  const t = s.school, a = s.afford;
  const g = t.guidelinePct;
  const idx = Math.min(Math.max(a.selected, 1), MAX_SPACES) - 1;
  const of = offer(s, idx, o);
  const from = {
    sqft: of?.sqft ?? 0, rent: of?.rent ?? 0, increase: of?.inc ?? 0, nnn: of?.nnn ?? 0, cam: of?.cam ?? 0,
    utilities: of?.utilities ?? 0, freeMonths: of?.freeMonths ?? 0, leaseYears: of?.leaseYears ?? 0, monthsBeforeOpening: of?.monthsBeforeOpening ?? 0,
  }; // B57:B65
  const c = a.counter;
  const pick = (k: keyof typeof from) => (blank(c[k]) ? from[k] : N(c[k])); // D57:D65
  const used = {
    sqft: pick("sqft"), rent: pick("rent"), increase: pick("increase"), nnn: pick("nnn"), cam: pick("cam"),
    utilities: pick("utilities"), freeMonths: pick("freeMonths"), leaseYears: pick("leaseYears"), monthsBeforeOpening: pick("monthsBeforeOpening"),
  };
  const { sqft, rent, increase, nnn, cam, utilities, freeMonths, leaseYears, monthsBeforeOpening } = used;
  // Where the NNN and CAM in `used` came from, for the note in the letter of intent's terms.
  const nnnCamFrom = (k: "nnn" | "cam"): "counteroffer" | "estimate" | "entered" => (!blank(c[k]) ? "counteroffer" : of?.nnnCamEstimate[k] ? "estimate" : "entered");
  const years = Array.from({ length: YEARS }, (_, k) => {
    const y = k + 1;
    const inLease = y <= leaseYears ? 1 : 0; // row 94
    const children = o.children[k], tuition = o.tuitionRevenue[k], other = N(t.otherRevenue);
    const revenue = tuition + other; // row 74
    const rentY = -sqft * rent * Math.pow(1 + increase, y - 1) * inLease; // row 76
    const free = y === 1 ? Math.min(Math.max(freeMonths - monthsBeforeOpening, 0), 12) / 12 * -rentY : 0; // row 77
    const nnnY = -sqft * nnn * Math.pow(1 + a.nnnCamIncrease, y - 1) * inLease; // row 78
    const camY = -sqft * cam * Math.pow(1 + a.nnnCamIncrease, y - 1) * inLease; // row 79
    const utilY = -utilities * Math.pow(1 + a.utilRepairsIncrease, y - 1) * inLease; // row 80
    const repairsY = -a.repairs * Math.pow(1 + a.utilRepairsIncrease, y - 1) * inLease; // row 81
    const total = -(rentY + free + nnnY + camY + utilY + repairsY); // row 82
    const pct = inLease === 0 || revenue === 0 ? 0 : total / revenue; // row 89
    const compare = inLease === 0 ? "" : pct > g ? "Over" : pct > g - t.closePts ? "Tight" : "OK"; // row 91
    const guidelineRent = inLease === 0 || sqft === 0 ? 0 : (g * revenue + nnnY + camY + utilY + repairsY) / sqft; // row 95
    const dealRent = inLease === 0 ? 0 : rent * Math.pow(1 + increase, y - 1); // row 96
    return { year: y, inLease, children, tuition, other, revenue, rent: rentY, free, nnn: nnnY, cam: camY, utilities: utilY, repairs: repairsY, total, pct, guideline: g, compare, guidelineRent, dealRent };
  });
  const requiredReno = -(of?.requiredReno ?? 0); // B84
  const niceReno = -((of?.allReno ?? 0) - (of?.requiredReno ?? 0)); // B85
  const rentBeforeOpening = -Math.max(0, monthsBeforeOpening - freeMonths) * sqft * (rent + nnn + cam) / 12; // B86
  const totalBeforeOpening = requiredReno + niceReno + rentBeforeOpening; // B87
  const cmp = years.map((y) => y.compare);
  const overAll = countIf(cmp, "Over"), over3on = countIf(cmp.slice(2), "Over"), tight = countIf(cmp, "Tight");
  const y3 = years[2];
  // B8 (the sheet tests D57=0; an empty space is treated the same way here)
  const status = sqft === 0 ? "" : overAll > 0 ? (over3on === 0 ? "Close to the guideline" : "Above the guideline") : tight > 0 ? "Close to the guideline" : "Within the guideline";
  // C8
  let message: string;
  if (sqft === 0) message = `Pick a space that has square feet entered on ${tab("search")}.`;
  else {
    if (overAll > 0) {
      if (over3on === 0) {
        const which = countIf(cmp.slice(0, 2), "Over") === 2 ? "years 1 and 2" : "year " + (cmp[0] === "Over" ? 1 : 2);
        const gap = roundUp(Math.max(0, years[0].total - g * years[0].revenue) + Math.max(0, years[1].total - g * years[1].revenue), -2);
        message = `The cost of the space is above the ${pct0(g)} guideline only in ${which}, while enrollment is still growing (highest: ${pct1(Math.max(years[0].pct, years[1].pct))}). About ${money0(gap)} in free or lower rent at the start would bring it to the guideline.`;
      } else {
        message = `The cost of the space is above the ${pct0(g)} guideline in ${overAll} of ${leaseYears} years, even after enrollment grows (highest: ${pct1(Math.max(...years.map((y) => y.pct)))}). To fit the guideline, starting base rent would need to be about ${money2(y3.guidelineRent / Math.pow(1 + increase, 2))} per sq ft (before NNN, CAM and utilities), compared with ${money2(rent)} in this offer.`;
      }
    } else if (-rentBeforeOpening > 0) {
      message = `The cost of the space is within the guideline once you open, but you would pay ${money0(-rentBeforeOpening)} in rent before opening. Ask for rent to start when you open, or at the least not before you're licensed.`;
    } else if (tight > 0) {
      message = `The cost of the space is within the guideline, but within 2 points of it in ${tight} year(s). Little room if enrollment comes in low.`;
    } else message = "The cost of the space is within the guideline every year of the lease.";
    message += " Run these numbers through your school budget: your budget decides what you can afford.";
  }
  const summary = {
    requiredReno: -requiredReno, niceReno: -niceReno, rentBeforeOpening: -rentBeforeOpening, // B9:B11
    costY1: years[0].total, costY2: years[1].total, costY3: y3.total, pctY3: y3.pct, // B12:B15
    fitRentY1: y3.guidelineRent === 0 ? 0 : y3.guidelineRent / Math.pow(1 + increase, 2), // B16
  };
  return { selectedIndex: idx, selectedName: of?.name ?? "", from, used, usedFrom: { nnn: nnnCamFrom("nnn"), cam: nnnCamFrom("cam") }, years, requiredReno, niceReno, rentBeforeOpening, totalBeforeOpening, status, message, summary, offer: of };
}
export type LeaseResult = ReturnType<typeof lease>;

// ---------- Tab 6. Making an Offer (LOI) ----------
export function loi(s: FacilitiesState, o: OurSchoolResult, L: LeaseResult) {
  const g = s.school.guidelinePct;
  const { sqft, rent, increase, freeMonths } = L.used;
  const y = L.years;
  const nonRent = (k: number) => -(y[k].nnn + y[k].cam + y[k].utilities + y[k].repairs); // -(C78+C79+C80+C81)
  const gr = Math.min(rent, floorQuarter(y[2].guidelineRent / Math.pow(1 + increase, 2))); // B19: full rent
  const F = Math.min(freeMonths, 11);
  const y1Ramp = floorQuarter((g * y[0].revenue - nonRent(0)) * 12 / Math.max(1, sqft * (12 - F)));
  const y1Fits = y1Ramp >= gr;
  const y1PctAtFull = (gr * sqft * (12 - F) / 12 + nonRent(0)) / y[0].revenue;
  const y1Slight = y1PctAtFull - g <= 0.01;
  const y2Ramp = floorQuarter((g * y[1].revenue - nonRent(1)) / Math.max(1, sqft));
  const y2Fits = y2Ramp >= gr * (1 + increase);
  const y2PctAtFull = (gr * (1 + increase) * sqft + nonRent(1)) / y[1].revenue;
  const y2Slight = y2PctAtFull - g <= 0.01;
  const none = sqft === 0;
  // A12: the one thing to push on
  let push: string;
  if (none) push = `Pick a space on ${tab("afford")}.`;
  else if (L.status === "Above the guideline") push = `Rent. To fit the guideline, starting base rent would need to come down to about ${money2(y[2].guidelineRent / Math.pow(1 + increase, 2))} per sq ft (before NNN and CAM).`;
  else if (L.status === "Close to the guideline") {
    if ((!y1Fits && !y1Slight) || (!y2Fits && !y2Slight))
      push = `Rent that starts when you open, and a rent ramp: about ${y1Fits ? "full rent" : money2(y1Ramp)} per sq ft in year 1 and ${y2Fits ? "full rent" : money2(y2Ramp)} in year 2, then full rent from year 3.`;
    else if (y1Fits && y2Fits) push = "Yearly increases. You're close to the guideline, so keep increases fixed at 3% or less.";
    else push = "Rent that starts when you open. Years 1 and 2 are only slightly above the guideline: OK if your budget can carry it, or ask for a rent ramp.";
  } else {
    // The sheet tests B86>0 here, which can never be true (B86 is zero or negative). Fixed to match B8/C8: rent owed before opening.
    push = L.rentBeforeOpening < 0 ? "Rent start. Rent should start when you open; at the least, not before you're licensed."
      : "Terms, not price. The numbers are within the guideline, so focus on no personal guarantee, a zoning and licensing contingency, and the landlord paying for code upgrades.";
  }
  const year1 = none ? { offer: "", note: "" } : y1Fits ? { offer: "Full rent", note: "Year 1 fits at full rent." }
    : y1Slight ? { offer: "Full rent, or ramp", note: `Slightly above the guideline in year 1 (${pct1(y1PctAtFull)}). OK if your budget can carry it, or ask for ${money2(y1Ramp)} per sq ft in year 1.` }
      : { offer: `${money2(y1Ramp)} per sq ft`, note: "Keeps year 1 at the guideline while enrollment grows." };
  const year2 = none ? { offer: "", note: "" } : y2Fits ? { offer: "Full rent", note: "Year 2 fits at full rent with the yearly increase." }
    : y2Slight ? { offer: "Full rent, or ramp", note: `Slightly above the guideline in year 2 (${pct1(y2PctAtFull)}). OK if your budget can carry it, or ask for ${money2(y2Ramp)} per sq ft in year 2.` }
      : { offer: `${money2(y2Ramp)} per sq ft`, note: "Keeps year 2 at the guideline. Full rent with yearly increases from year 3." };
  const of = s.spaces[L.selectedIndex].address ? offer(s, L.selectedIndex, o) : null;
  const ti = none ? null : N(of?.requiredEstBeforeTi); // B26
  return {
    space: L.selectedName, status: L.status, message: L.message, push,
    terms: {
      "Rentable sq ft": none ? "" : String(sqft),
      "Rent starts": "When the school opens",
      "Free rent (months)": none ? "" : String(L.used.freeMonths),
      "Base rent ($ per sq ft per year)": none ? "" : money2(gr),
      "Yearly increase": none ? "" : pct1(Math.min(increase, 0.03)).replace(".0%", "%"),
      "Year 1 rent (ramp)": year1.offer,
      "Year 2 rent (ramp)": year2.offer,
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
      "Year 1 rent (ramp)": year1.note,
      "Year 2 rent (ramp)": year2.note,
      "NNN and CAM": none || !of ? "" : nnnCamNote(L, of),
    } as Record<string, string>,
    numbers: { gr, y1Ramp, y2Ramp, y1PctAtFull, y2PctAtFull, deposit: xround(sqft * gr / 12, -2), ti },
  };
}

/**
 * The note under "NNN and CAM" in the offer: the NNN and CAM the offer's numbers use (the counteroffer's, when one is
 * entered), and where each came from. Never a bare $0.00.
 */
function nnnCamNote(L: LeaseResult, of: NonNullable<ReturnType<typeof offer>>): string {
  const u = L.used, from = L.usedFrom, why = of.nnnCamEstimate.why;
  const NO_RENT = why === "no rent entered yet", GROSS = why === "Gross lease: included in rent";
  const total = money2(u.nnn + u.cam);
  const source = (k: "nnn" | "cam") => from[k] === "counteroffer" ? "from your counteroffer" : from[k] === "entered" ? "as entered"
    // Both blank on Afford, and the counteroffer replaced only NNN: the lease-type estimate had put it all under NNN.
    : k === "cam" && of.nnnCamEstimate.nnn ? "(not entered; Afford's estimate from lease type puts it all under NNN)"
      : NO_RENT ? "(no rent entered yet to estimate from)" : GROSS ? "(Gross lease: included in rent)" : why;
  const part = (k: "nnn" | "cam") => `${k.toUpperCase()} ${money2(u[k])} ${source(k)}`;
  const estimated = from.nnn === "estimate" || from.cam === "estimate";
  let what: string;
  if (from.nnn === "estimate" && from.cam === "estimate") {
    // Both blank: one estimate from the lease type covers NNN and CAM together.
    what = NO_RENT ? `Afford is using ${total} per sq ft for NNN and CAM: there's no rent entered yet for this space, so there's nothing to estimate them from.`
      : GROSS ? `Afford is using ${total} per sq ft for NNN and CAM. Gross lease: included in rent.`
        : `Afford is using ${total} per sq ft for NNN and CAM, ${why}.`;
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
    spaces: s.spaces.map((sp, i) => ({ screen: screen(s, sp, o), visit: visit(s, i, o), offer: offer(s, i, o), reno: renovations(s, i) })),
    lease: L,
    loi: loi(s, o, L),
    leaseChecklist: leaseChecklist(s),
    after: afterSign(s, todayIso),
  };
}
export type Computed = ReturnType<typeof computeAll>;
