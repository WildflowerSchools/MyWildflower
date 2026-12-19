// A school plan keeps a dated cost snapshot. It must not change as someone
// tries different terms in Facilities or starts looking at another address.
import { lease, type Computed } from "./calc";
import { YEARS, type FacilitiesState } from "./model";

export interface FacilityDraftMeta {
  projectId: string;
  propertyId: string;
  // Older snapshots predate shared search identifiers.
  candidateId?: string;
  windowId?: string;
  projectVersion: number;
  appliedAt: string;
  startupOverlap?: number;
}

export type FacilityYear = Readonly<{
  rent: number; // annual base after free months
  extras: number; // includes utilities and repairs
  total: number;
  assumed: boolean; // outside the stated term
  utilities: number;
  rentMonths: number;
  baseMonthly: number;
}>;

export type FacilityDraft = Readonly<FacilityDraftMeta & {
  startupOverlap: number;
  address: string; // Display only. Historical snapshots may still contain an address.
  sqft: number;
  rentPerSqft: number;
  monthsBeforeOpening: number;
  leaseYears: number;
  annualIncrease: number;
  deposit: number;
  requiredWork: number;
  landlordCredit: number;
  requiredWorkNet: number;
  beforeOpening: number;
  upfront: number;
  temporaryFloat: number;
  years: readonly FacilityYear[];
  assumptions: readonly string[];
}>;

export type StoredFacilityDraft = Omit<FacilityDraft, "address"> & { readonly address?: string };

/** Restore the display label even when the search is closed or offline.
 * Only snapshots that predate Field Guide links use their historical address. */
export function readFacilityDraft(draft: StoredFacilityDraft | null | undefined): FacilityDraft | null {
  if (!draft) return null;
  const slot = /^space-(\d+)-\d+$/.exec(draft.propertyId);
  const label = slot ? `Space ${Number(slot[1]) + 1}` : "Space";
  return { ...draft, address: draft.candidateId || draft.windowId ? label : draft.address || label };
}

const valid = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function missingFacilityInputs(s: FacilitiesState, c: Computed): string[] {
  const l = c.lease;
  const sp = s.spaces[l.selectedIndex];
  const missing: string[] = [];
  if (!sp?.address.trim()) return ["address"];
  if (!valid(l.used.sqft) || !l.used.sqft) missing.push("rentable square feet");
  if (!valid(s.afford.counter.rent ?? sp.rentOffered ?? sp.askingRent)) missing.push("base rent per square foot");
  if (!valid(s.afford.counter.monthsBeforeOpening ?? sp.monthsBeforeOpening)) missing.push("months before opening");
  if (!valid(sp.deposit)) missing.push("refundable deposit");
  if (!l.hasRequiredCost || !valid(l.offer?.requiredEstBeforeTi)) missing.push("cost of required work");
  if (!valid(sp.ti ?? 0)) missing.push("landlord contribution");
  if (![l.used.freeMonths, l.used.leaseYears, l.used.increase, l.used.nnn, l.used.cam, l.used.utilities,
    s.afford.repairs, s.afford.nnnCamIncrease, s.afford.utilRepairsIncrease].every(valid)) {
    missing.push("lease terms and charges");
  }
  return missing;
}

/** Check the other limit against the same revision of Planning that will receive the snapshot. */
export function validateStartupOverlap(startupCosts: unknown, draft: FacilityDraft) {
  const other = typeof startupCosts === "string" ? Number(startupCosts.replace(/[$,\s]/g, "")) : startupCosts;
  const overlap = draft.startupOverlap;
  if (!valid(overlap) || overlap > money(draft.beforeOpening + draft.deposit + draft.requiredWork)) {
    throw new Error("The amount already budgeted must be between zero and the full cost of this space before opening.");
  }
  if (overlap > (valid(other) ? money(other) : 0)) {
    throw new Error("The amount already budgeted exceeds other one-time startup costs in Planning. Check both amounts.");
  }
}

export function makeFacilityDraft(s: FacilitiesState, c: Computed, meta: FacilityDraftMeta): FacilityDraft {
  const missing = missingFacilityInputs(s, c);
  if (missing.length) throw new Error("Complete these details before updating Planning — " + missing.join(", ") + ". Enter zero where there is no cost.");
  const l = c.lease;
  const sp = s.spaces[l.selectedIndex];
  if (!meta.projectId || !meta.propertyId || !Number.isSafeInteger(meta.projectVersion) || meta.projectVersion < 1 ||
      !Number.isFinite(Date.parse(meta.appliedAt)) || s.afford.selected !== l.selectedIndex + 1 || sp.address !== l.selectedName) {
    throw new Error("Refresh this property and check its latest terms before updating Planning.");
  }
  const { sqft, rent, increase, monthsBeforeOpening, leaseYears, freeMonths } = l.used;
  if (sqft > 1e6) throw new Error("Check the rental area. Planning supports up to 1,000,000 square feet.");
  const assumptions: string[] = [];
  if ((s.afford.counter.freeMonths ?? sp.freeMonths) == null) assumptions.push("No free months are assumed.");
  if (sp.ti == null) assumptions.push("No landlord contribution is assumed.");
  if ((s.afford.counter.increase ?? sp.rentIncrease) == null) assumptions.push("Base rent rises 3% each year.");
  if (l.usedFrom.nnn === "estimate" || l.usedFrom.cam === "estimate") assumptions.push("Some building charges are estimated from the lease type.");
  if ((s.afford.counter.utilities ?? sp.utilities) == null) assumptions.push("Utilities are estimated from rental area.");
  if (leaseYears < YEARS) assumptions.push(leaseYears ? "Later years assume the same terms continue after the lease ends." : "The lease term is unknown. All years assume these terms continue.");
  if (!c.spaces[l.selectedIndex].visit?.quotesCount) assumptions.push("Required work uses the renovation estimate.");
  // Extend for the projection only. Preserve all trial terms and consume
  // waivers just once, including months already used before opening.
  const projected = leaseYears >= YEARS ? l : lease({
    ...s, afford: { ...s.afford, counter: { ...s.afford.counter, leaseYears: YEARS } },
  }, c.school);
  const years = projected.years.map((y, k): FacilityYear => {
    const base = money(-(y.rent + y.free));
    const extras = money(-(y.nnn + y.cam + y.utilities + y.repairs));
    const rentMonths = 12 - Math.min(12, Math.max(0, freeMonths - monthsBeforeOpening - k * 12));
    if (![base, extras, -y.utilities, -y.rent].every(valid)) {
      throw new Error("Check rent, annual increases and other charges before updating Planning.");
    }
    const utilities = money(-y.utilities);
    const baseMonthly = -y.rent / 12;
    // Reject amounts that the annual plan's cleanInputs would silently cap on save.
    if (Math.max(baseMonthly, rentMonths ? base / rentMonths : 0, utilities / 12, extras - utilities) > 1e9) {
      throw new Error("Check the price, square feet and annual increases. A projected cost exceeds Planning’s limits.");
    }
    return Object.freeze({
      rent: base, extras, total: money(base + extras), assumed: y.year > leaseYears,
      utilities, rentMonths, baseMonthly,
    });
  });
  const before = l.summary.rentBeforeOpening;
  const required = l.offer?.requiredEstBeforeTi;
  if (!valid(before) || !valid(required) || !valid(sp.deposit)) throw new Error("Check the cost of this space before opening.");
  const requiredWork = money(required), deposit = money(sp.deposit), beforeOpening = money(before);
  const landlordCredit = money(sp.ti ?? 0);
  if (![requiredWork, deposit, beforeOpening, landlordCredit].every(valid)) {
    throw new Error("Check the contractor cost, landlord contribution, deposit and charges before opening.");
  }
  const temporaryFloat = Math.min(landlordCredit, requiredWork);
  const requiredWorkNet = money(requiredWork - temporaryFloat);
  if (temporaryFloat) assumptions.push("Allow for paying contractors before reimbursement. The projection assumes reimbursement during Year 1.");
  if (meta.startupOverlap !== undefined && !valid(meta.startupOverlap)) throw new Error("Enter a nonnegative dollar amount already included in startup costs.");
  const draft: FacilityDraft = Object.freeze({
    projectId: meta.projectId, propertyId: meta.propertyId, projectVersion: meta.projectVersion, appliedAt: meta.appliedAt,
    candidateId: meta.candidateId, windowId: meta.windowId,
    address: `Space ${l.selectedIndex + 1}`, sqft, rentPerSqft: rent, monthsBeforeOpening, leaseYears, annualIncrease: increase,
    deposit, beforeOpening, requiredWork, requiredWorkNet, landlordCredit, temporaryFloat,
    upfront: money(beforeOpening + deposit + requiredWorkNet), startupOverlap: money(meta.startupOverlap ?? 0),
    years: Object.freeze(years), assumptions: Object.freeze(assumptions),
  });
  validateStartupOverlap(money(draft.beforeOpening + draft.requiredWork + draft.deposit), draft);
  return draft;
}
