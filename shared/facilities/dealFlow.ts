// The deal from listing to signed lease, filling itself in as documents arrive:
//   - a listing (link or pasted text) fills a space's numbers on Search and screen and Can we afford this space?;
//   - the landlord's letter fills the landlord's terms into Can we afford this space? and the tracker's Response column;
//   - an LOI the school uploads (often drafted by a broker) fills the tracker's What we asked column;
//   - the signed lease fills the tracker's Agreed column; agreed terms show on the lease checklist.
// Every AI value goes through aiFill(): empty fields only, tagged "AI · please confirm", with its source.
// Values copied from the toolkit's own numbers (Your offer) are not AI, so they carry no tag.
// Also here: what to ask for when an offer is over the guideline (Can we afford this space?).

import { aiFill, aiMark, type AiFill } from "./aiMarks";
import { computeAll, money2, pct0, type Computed } from "./calc";
import { applyChanges, type Change } from "./changes";
import { CONTENT } from "./content";
import type { FacilitiesState, Space } from "./model";

const C: any = CONTENT;
export const TRACKER_TERMS: readonly string[] = C.loi.tracker;
export type TrackerColumn = "asked" | "response" | "agreed";
const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

// ---------- listings ----------

/** What the AI read from a listing. Numbers are per sq ft per year unless named otherwise; null: the listing doesn't say. */
export interface ListingRead {
  found: boolean;
  address: string | null;
  sqft: number | null;
  askingRentPerSqft: number | null;
  leaseType: "NNN" | "Modified gross" | "Gross" | null;
  nnnPerSqft: number | null;
  camPerSqft: number | null;
  tiDollars: number | null;
  leaseYears: number | null;
  rentIncreasePct: number | null;
  quotes: { field: string; quote: string }[];
  notes: string;
}

const okNum = (x: unknown, max: number): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? x : null);

/**
 * The fields a listing fills for space i. On Search and screen it fills the space's own facts and the landlord's
 * numbers it states; on Can we afford this space? the asking rent is also the landlord's offered rent.
 * `source` names the listing (the link's site, or "the listing text you pasted"); each field adds its own quote.
 */
export function listingFills(r: ListingRead, i: number, opts: { source: string; on: "search" | "afford" }): AiFill[] {
  const quote = (field: string) => {
    const q = r.quotes?.find((x) => x.field === field)?.quote?.trim();
    return q ? `${opts.source}, read by AI: "${q.slice(0, 140)}"` : `${opts.source}, read by AI`;
  };
  const sqft = okNum(r.sqft, 1_000_000);
  const rent = okNum(r.askingRentPerSqft, 1000);
  const out: AiFill[] = [];
  const add = (field: keyof Space, value: unknown, from: string) => { if (value !== null && value !== undefined && value !== "") out.push({ path: `spaces.${i}.${field}`, value, source: quote(from) }); };
  add("address", (r.address ?? "").trim().slice(0, 300) || null, "address");
  add("sqft", sqft === null ? null : Math.round(sqft), "sqft");
  add("askingRent", rent, "askingRentPerSqft");
  if (opts.on === "afford") add("rentOffered", rent, "askingRentPerSqft");
  add("leaseType", r.leaseType && ["NNN", "Modified gross", "Gross"].includes(r.leaseType) ? r.leaseType : null, "leaseType");
  add("nnn", okNum(r.nnnPerSqft, 200), "nnnPerSqft");
  add("cam", okNum(r.camPerSqft, 200), "camPerSqft");
  add("ti", okNum(r.tiDollars, 50_000_000), "tiDollars");
  add("leaseYears", okNum(r.leaseYears, 99), "leaseYears");
  const inc = okNum(r.rentIncreasePct, 50);
  add("rentIncrease", inc === null ? null : inc / 100, "rentIncreasePct");
  return out;
}

/** The link the team gave, kept on the space when its Listing link is empty. The team typed it, so it is not AI. */
export const listingLinkChange = (s: FacilitiesState, i: number, link: string | null | undefined): Change[] =>
  link && blank(s.spaces[i]?.link) ? [{ path: `spaces.${i}.link`, value: link.slice(0, 1000) }] : [];

// ---------- the landlord's letter ----------

/** The numbers a review reads from a document (the review's `numbers`). */
export interface DocNumbersRead extends DocNumbersLike { tiDollars: number | null; depositDollars: number | null; personalGuarantee: "Yes" | "No" | null; rentStart?: string | null }

/** The landlord's terms from their letter, for space i on Can we afford this space? (AI values: empty fields only, tagged). */
export function letterFills(n: DocNumbersRead | null | undefined, i: number, source: string): AiFill[] {
  if (!n) return [];
  const m: [keyof Space, unknown][] = [
    ["sqft", okNum(n.sqft, 1_000_000)], ["rentOffered", okNum(n.rentPerSqft, 1000)],
    ["rentIncrease", okNum(n.yearlyIncreasePct, 50) === null ? null : (n.yearlyIncreasePct as number) / 100],
    ["nnn", okNum(n.nnnPerSqft, 200)], ["cam", okNum(n.camPerSqft, 200)], ["freeMonths", okNum(n.freeMonths, 60)],
    ["leaseYears", okNum(n.leaseYears, 99)], ["ti", okNum(n.tiDollars, 50_000_000)], ["deposit", okNum(n.depositDollars, 10_000_000)],
    ["personalGuarantee", n.personalGuarantee === "Yes" || n.personalGuarantee === "No" ? n.personalGuarantee : null],
  ];
  return m.filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ({ path: `spaces.${i}.${k}`, value: v, source }));
}

// ---------- the negotiation tracker ----------

/** A term the AI found in a document, by tracker term. */
export interface TrackerRead { term: string; value: string; quote: string }

/** The tracker cells an AI read fills (empty cells only, tagged, with the document as the source). */
export function trackerFills(rows: TrackerRead[] | undefined | null, column: TrackerColumn, source: string): AiFill[] {
  const out: AiFill[] = [];
  for (const r of rows ?? []) {
    const k = TRACKER_TERMS.indexOf(r?.term);
    const value = String(r?.value ?? "").trim();
    if (k < 0 || !value || out.some((x) => x.path === `loi.tracker.${k}.${column}`)) continue;
    const q = String(r.quote ?? "").trim();
    out.push({ path: `loi.tracker.${k}.${column}`, value: value.slice(0, 1000), source: q ? `${source}, read by AI: "${q.slice(0, 140)}"` : `${source}, read by AI` });
  }
  return out;
}

// Which "Your offer" terms make each tracker term (the tracker's own names differ a little).
const FROM_OFFER: Record<string, (t: (name: string) => string) => string> = {
  "Rent start": (t) => t("Rent starts"),
  "Free rent": (t) => (t("Free rent (months)") ? `${t("Free rent (months)")}${/^\d+(\.\d+)?$/.test(t("Free rent (months)")) ? " months" : ""}` : ""),
  "Base rent": (t) => (t("Base rent ($ per sq ft per year)") ? `${t("Base rent ($ per sq ft per year)")}${/^\$?[\d,.]+$/.test(t("Base rent ($ per sq ft per year)")) ? " per sq ft per year" : ""}` : ""),
  "Yearly increase": (t) => t("Yearly increase"),
  "Year 1 rent (ramp)": (t) => t("Year 1 rent (ramp)"),
  "Year 2 rent (ramp)": (t) => t("Year 2 rent (ramp)"),
  "Early access": (t) => t("Early access"),
  "Lease length and renewals": (t) => [t("Lease length (years)") ? `${t("Lease length (years)")}${/^\d+$/.test(t("Lease length (years)")) ? " years" : ""}` : "", t("Renewal options")].filter(Boolean).join("; "),
  "Landlord money for renovations": (t) => (t("Landlord money for renovations ($)") && t("Same, per sq ft ($)") ? `${t("Landlord money for renovations ($)")} (${t("Same, per sq ft ($)")} per sq ft)` : t("Landlord money for renovations ($)")),
  "Landlord's work": (t) => t("Landlord's work"),
  "NNN and CAM estimate": (t) => t("NNN and CAM"),
  "Security deposit": (t) => t("Security deposit ($)"),
  "Personal guarantee": (t) => t("Personal guarantee"),
  "Zoning and licensing contingency": (t) => t("Zoning and licensing contingency"),
};

/** "What we asked", term by term, from Your offer on Making an offer (the team's own wording first). */
export function askedFromOffer(s: FacilitiesState, c: Computed): string[] {
  const terms = C.loi.terms as { term: string; offer?: string }[];
  const t = (name: string) => (s.loi.overrides[name]?.trim() || c.loi.terms[name] || terms.find((x) => x.term === name)?.offer || "").trim();
  return TRACKER_TERMS.map((term) => FROM_OFFER[term]?.(t) ?? "");
}

/** Fill the empty "What we asked" cells from Your offer. Not AI: no tag. */
export function askedChanges(s: FacilitiesState, c: Computed): Change[] {
  const asked = askedFromOffer(s, c);
  return s.loi.tracker.flatMap((row, k) => (blank(row.asked) && asked[k] ? [{ path: `loi.tracker.${k}.asked`, value: asked[k] }] : []));
}

/**
 * Fill the empty "Agreed" cells with what both sides now accept: the landlord's response where there is one, else
 * what we asked. A value the AI put in the response keeps its AI tag (and source) when it moves to Agreed.
 */
export function agreedChanges(s: FacilitiesState): Change[] {
  const plain: Change[] = [], fills: AiFill[] = [];
  s.loi.tracker.forEach((row, k) => {
    if (!blank(row.agreed)) return;
    const col: TrackerColumn | null = !blank(row.response) ? "response" : !blank(row.asked) ? "asked" : null;
    if (!col) return;
    const mark = aiMark(s, `loi.tracker.${k}.${col}`);
    if (mark && !mark.confirmed) fills.push({ path: `loi.tracker.${k}.agreed`, value: row[col], source: `the ${col === "response" ? "landlord's response" : "ask"} in this tracker (from ${mark.source})` });
    else plain.push({ path: `loi.tracker.${k}.agreed`, value: row[col] });
  });
  return [...plain, ...aiFill(s, fills)];
}

/** Which round the tracker is on now (1 when no round has been saved). */
export const currentRound = (s: FacilitiesState) => (s.loi.history ?? []).reduce((m, r) => Math.max(m, Number(r.round) || 0), 0) + 1;

/**
 * Keep this round in the history and start the next: the terms that have anything in them are copied to the history,
 * then What we asked and the landlord's response are cleared for the next round. Agreed stays.
 */
export function saveRoundChanges(s: FacilitiesState, at = new Date().toISOString()): Change[] {
  const round = currentRound(s);
  let n = (s.loi.history ?? []).length;
  const out: Change[] = [];
  s.loi.tracker.forEach((row, k) => {
    if (blank(row.asked) && blank(row.response) && blank(row.agreed)) return;
    out.push({ path: `loi.history.${n++}`, value: { round, term: TRACKER_TERMS[k] ?? `Row ${k + 1}`, asked: row.asked, response: row.response, agreed: row.agreed, at } });
  });
  s.loi.tracker.forEach((row, k) => {
    if (!blank(row.asked)) out.push({ path: `loi.tracker.${k}.asked`, value: "" });
    if (!blank(row.response)) out.push({ path: `loi.tracker.${k}.response`, value: "" });
  });
  return out;
}

/** The rounds kept so far, oldest first, each with its rows. */
export function rounds(s: FacilitiesState): { round: number; at: string; rows: FacilitiesState["loi"]["history"] }[] {
  const by = new Map<number, FacilitiesState["loi"]["history"]>();
  for (const r of s.loi.history ?? []) { const k = Number(r.round) || 0; by.set(k, [...(by.get(k) ?? []), r]); }
  return Array.from(by.entries()).sort((a, b) => a[0] - b[0]).map(([round, rows]) => ({ round, at: rows[0]?.at ?? "", rows }));
}

/**
 * The changes a document's tracker terms make. When the column already has values from an earlier round (a second
 * landlord letter, say) and `newRound` is set, the round is saved first and the new values fill the cleared cells.
 */
export function trackerDocChanges(s: FacilitiesState, rows: TrackerRead[] | undefined | null, column: TrackerColumn, source: string, opts: { newRound?: boolean } = {}): Change[] {
  const fills = trackerFills(rows, column, source);
  if (!fills.length) return [];
  if (!opts.newRound) return aiFill(s, fills);
  const save = saveRoundChanges(s);
  const after = save.length ? applyChanges(s, save) : s;
  return [...save, ...aiFill(after, fills)];
}
/** Does this column already hold values the document would otherwise not replace? (Then offer a new round.) */
export const trackerColumnBusy = (s: FacilitiesState, rows: TrackerRead[] | undefined | null, column: TrackerColumn) =>
  trackerFills(rows, column, "").some((f) => !blank(s.loi.tracker[Number(f.path.split(".")[2])]?.[column]));

// Where each tracker term is checked on the lease checklist (by checklist number).
const CHECKLIST_OF: Record<string, number> = {
  "Personal guarantee": 1, "Security deposit": 1, "Landlord's work": 2, "Zoning and licensing contingency": 3,
  "Rent start": 6, "Free rent": 6, "Base rent": 7, "Yearly increase": 7, "Year 1 rent (ramp)": 7, "Year 2 rent (ramp)": 7,
  "NNN and CAM estimate": 8, "Landlord money for renovations": 10, "Lease length and renewals": 12, "Early access": 16,
};
/** The agreed terms that belong to each lease checklist item (by item number), to check the lease against. */
export function agreedForChecklist(s: FacilitiesState): Record<number, { term: string; agreed: string; ai: boolean }[]> {
  const out: Record<number, { term: string; agreed: string; ai: boolean }[]> = {};
  s.loi.tracker.forEach((row, k) => {
    const term = TRACKER_TERMS[k], n = CHECKLIST_OF[term];
    if (!n || blank(row.agreed)) return;
    const m = aiMark(s, `loi.tracker.${k}.agreed`);
    (out[n] ??= []).push({ term, agreed: row.agreed.trim(), ai: !!m && !m.confirmed });
  });
  return out;
}

// ---------- what to ask for (Can we afford this space?) ----------

export interface AskFor {
  /** What to lead with, in one or two sentences. Empty when no space is picked. */
  text: string;
  tone: "good" | "warn" | "bad";
  /** A starting base rent that fits the guideline once enrollment has grown (year 3), when rent is the problem. */
  rent: number | null;
  /** The landlord's rent now. */
  currentRent: number;
  /** Months of free rent in all that would cover the early years (1 and 2) while enrollment grows. */
  freeMonths: number | null;
  /** Or a rent ramp: rent per sq ft in years 1 and 2, then full rent. */
  ramp: { y1: number; y2: number } | null;
  /** Ask for rent to start when the school opens (rent before opening is the problem). */
  rentStartAtOpening: boolean;
}

const withCounter = (s: FacilitiesState, counter: Partial<FacilitiesState["afford"]["counter"]>) => {
  const t: FacilitiesState = structuredClone(s);
  t.afford.counter = { ...Object.fromEntries(Object.keys(t.afford.counter).map((k) => [k, null])) as FacilitiesState["afford"]["counter"], ...counter };
  const c = computeAll(t);
  return Object.assign(c.lease, { loiNumbers: c.loi.numbers });
};

/**
 * What to ask the landlord for, so the space fits the guideline. Works from the landlord's own numbers (the team's
 * "Try your own numbers" are left out):
 *   - from year 3 on (enrollment has grown): the starting base rent that fits the guideline in year 3, the same
 *     "base rent that fits" the toolkit shows for each space;
 *   - years 1 and 2 (enrollment still growing): free rent at the start, or a rent ramp, to cover the gap.
 */
export function askFor(s: FacilitiesState): AskFor {
  const L = withCounter(s, {});
  const g = s.school.guidelinePct;
  const none: AskFor = { text: "", tone: "good", rent: null, currentRent: L.used.rent, freeMonths: null, ramp: null, rentStartAtOpening: false };
  if (!L.used.sqft) return none;
  const over = (x: typeof L, from = 1) => x.years.filter((y) => y.year >= from && y.compare === "Over").map((y) => y.year);
  const now = over(L);
  const rentBefore = L.rentBeforeOpening < 0;
  if (!now.length) {
    if (rentBefore) return { ...none, tone: "warn", rentStartAtOpening: true, text: `This offer fits the ${pct0(g)} guideline once you open. Ask for rent to start when you open, so you don't pay rent before any tuition comes in.` };
    return { ...none, text: `This offer fits the ${pct0(g)} guideline every year. Ask for terms, not a lower price: no personal guarantee, rent that starts when you open, and a way out if approvals fail.` };
  }
  // Later years: the toolkit's own guideline rent (the year 3 rule the rest of the toolkit uses), so the numbers agree.
  let rent: number | null = null, at = L;
  if (over(L, 3).length && L.summary.fitRentY1 > 0) {
    rent = Math.round(Math.min(L.summary.fitRentY1, L.used.rent) * 100) / 100;
    at = withCounter(s, { rent });
  }
  // Early years, at that rent: the money over the guideline in years 1 and 2, as months of free rent or a ramp.
  let freeMonths: number | null = null, ramp: AskFor["ramp"] = null;
  const early = at.years.slice(0, 2).filter((y) => y.inLease && y.compare === "Over");
  if (early.length) {
    const gap = early.reduce((sum, y) => sum + Math.max(0, y.total - g * y.revenue), 0);
    const monthly = at.used.sqft * at.used.rent / 12;
    const extra = monthly > 0 ? Math.ceil(gap / monthly) : 0;
    if (extra > 0 && extra <= 24) freeMonths = (at.used.freeMonths || 0) + extra;
    const n = at.loiNumbers;
    if (n.y1Ramp < at.used.rent || n.y2Ramp < at.used.rent * (1 + at.used.increase)) ramp = { y1: Math.max(0, Math.min(n.y1Ramp, at.used.rent)), y2: Math.max(0, Math.min(n.y2Ramp, at.used.rent * (1 + at.used.increase))) };
  }
  const yearsText = (ys: number[]) => (ys.length === 1 ? `year ${ys[0]}` : ys.length === L.years.filter((y) => y.inLease).length ? "every year of the lease" : `years ${ys.slice(0, -1).join(", ")} and ${ys[ys.length - 1]}`);
  const free = freeMonths !== null ? `about ${freeMonths} months of free rent${L.used.freeMonths ? ` (the offer has ${L.used.freeMonths})` : ""}` : "";
  const rampText = ramp ? `a rent ramp: about ${money2(ramp.y1)} per sq ft in year 1 and ${money2(ramp.y2)} in year 2, then full rent` : "";
  let text: string;
  if (rent !== null) text = `To fit the ${pct0(g)} guideline, rent would need to be about ${money2(rent)} per sq ft (the landlord asks ${money2(L.used.rent)})${free ? `, plus ${free} while enrollment grows` : ""}.${rampText ? ` Or, for the first two years, ask for ${rampText}.` : ""}`;
  else if (over(L, 3).length) text = `This space is over the ${pct0(g)} guideline in ${yearsText(now)}, and a lower rent alone doesn't bring it down. Look again at the size, NNN and CAM, or the space itself, and talk with Wildflower facilities support.`;
  else if (free) text = `To fit the ${pct0(g)} guideline while enrollment grows, ask for ${free}.${rampText ? ` Or ask for ${rampText}.` : ""}`;
  else if (rampText) text = `To fit the ${pct0(g)} guideline while enrollment grows, ask for ${rampText}.`;
  else text = `This space is a little over the ${pct0(g)} guideline in ${yearsText(now)}, while enrollment grows. Check it against your budget.`;
  text += ` With the landlord's numbers, the cost is over the guideline in ${yearsText(now)}.`;
  if (rentBefore) text += " Also ask for rent to start when you open.";
  return { text, tone: over(L, 3).length ? "bad" : "warn", rent, currentRent: L.used.rent, freeMonths, ramp, rentStartAtOpening: rentBefore };
}

/** Carry the asks into Your offer on Making an offer (the team's own wording there, which they confirm first). */
export function askForOfferChanges(a: AskFor): Change[] {
  const out: Change[] = [];
  if (a.rent !== null) out.push({ path: "loi.overrides.Base rent ($ per sq ft per year)", value: money2(a.rent) });
  if (a.freeMonths !== null) out.push({ path: "loi.overrides.Free rent (months)", value: String(a.freeMonths) });
  else if (a.ramp) out.push({ path: "loi.overrides.Year 1 rent (ramp)", value: `${money2(a.ramp.y1)} per sq ft` }, { path: "loi.overrides.Year 2 rent (ramp)", value: `${money2(a.ramp.y2)} per sq ft` });
  if (a.rentStartAtOpening) out.push({ path: "loi.overrides.Rent starts", value: "When the school opens" });
  return out;
}

// ---------- an LOI against the guideline ----------

/** The numbers an uploaded LOI states, as the toolkit keeps them (null: the LOI doesn't say). */
export interface DocNumbersLike { sqft: number | null; rentPerSqft: number | null; yearlyIncreasePct: number | null; nnnPerSqft: number | null; camPerSqft: number | null; freeMonths: number | null; leaseYears: number | null }

/** The LOI's numbers as "Try your own numbers" on Can we afford this space? (AI values: empty fields only, tagged). */
export function counterFills(n: DocNumbersLike | null | undefined, source: string): AiFill[] {
  if (!n) return [];
  const m: [keyof FacilitiesState["afford"]["counter"], number | null][] = [
    ["sqft", n.sqft], ["rent", n.rentPerSqft], ["increase", n.yearlyIncreasePct === null ? null : n.yearlyIncreasePct / 100],
    ["nnn", n.nnnPerSqft], ["cam", n.camPerSqft], ["freeMonths", n.freeMonths], ["leaseYears", n.leaseYears],
  ];
  return m.filter(([, v]) => typeof v === "number" && Number.isFinite(v)).map(([k, v]) => ({ path: `afford.counter.${k}`, value: v, source }));
}

/** What the toolkit's own math says about an LOI's numbers (for the space picked on Can we afford this space?). */
export function loiAgainstGuideline(s: FacilitiesState, n: DocNumbersLike | null | undefined): { status: string; pctY3: number; highest: number; message: string } | null {
  const fills = counterFills(n, "");
  if (!fills.length) return null;
  const counter = Object.fromEntries(fills.map((f) => [f.path.split(".")[2], f.value]));
  const L = withCounter(s, counter);
  if (!L.used.sqft) return null;
  return { status: L.status, pctY3: L.summary.pctY3, highest: Math.max(...L.years.filter((y) => y.inLease).map((y) => y.pct)), message: L.message };
}
