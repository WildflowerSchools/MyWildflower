// Values the AI put into a toolkit field, and whether the team has checked them.
//
// Every AI autofill (numbers from an uploaded letter or lease, dates from a signed lease, and later licensing
// numbers, listing details, a landlord letter or an LOI upload) goes through aiFill():
//   1. it fills only empty fields, unless the team picked the rows to replace;
//   2. it marks each field it filled, with where the value came from (state.ai.filled);
//   3. the field then shows the "AI · please confirm" tag with a checkbox, and the team's tick is kept
//      per field (state.ai.confirmed). The Start here tab counts what is still unconfirmed.
// A team member typing over a marked field makes the value theirs: applyChanges drops the mark.
//
// Marks are kept by field path, with "/" for "." (a change path is split on "."): "spaces/0/rentOffered".

import type { Change } from "./changes";
import type { FacilitiesState } from "./model";
import { CONTENT } from "./content";

export interface AiMark { path: string; source: string; confirmed: boolean; confirmedAt: string }
export interface AiFill { path: string; value: unknown; source: string }

export const aiKey = (path: string) => path.replace(/\./g, "/");
export const aiPath = (key: string) => key.replace(/\//g, ".");

const valueAt = (s: unknown, path: string) => path.split(".").reduce<any>((o, p) => (o == null ? undefined : o[p]), s);
const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/**
 * The changes that put AI values into the toolkit: the value, its mark, and an unticked checkbox.
 * Only empty fields are filled unless `replace` is set (the team ticked which ones to replace).
 */
export function aiFill(state: FacilitiesState, fills: AiFill[], opts: { replace?: boolean } = {}): Change[] {
  const out: Change[] = [];
  for (const f of fills) {
    if (!opts.replace && !isEmpty(valueAt(state, f.path))) continue;
    const key = aiKey(f.path);
    out.push({ path: f.path, value: f.value }, { path: `ai.filled.${key}`, value: f.source.slice(0, 300) || "AI" }, { path: `ai.confirmed.${key}`, value: "" });
  }
  return out;
}

/** The change that ticks (or unticks) "I checked this" on a field the AI filled. */
export const aiConfirm = (path: string, confirmed: boolean, at = new Date().toISOString()): Change => ({ path: `ai.confirmed.${aiKey(path)}`, value: confirmed ? at : "" });

/** The AI mark on one field, or null when the team filled it (or nobody did). */
export function aiMark(state: Pick<FacilitiesState, "ai"> | null | undefined, path: string): AiMark | null {
  const key = aiKey(path);
  const source = state?.ai?.filled?.[key];
  if (!source) return null;
  const at = state?.ai?.confirmed?.[key] ?? "";
  return { path, source, confirmed: !!at, confirmedAt: at };
}

/** Every field the AI filled, unconfirmed first. */
export function aiMarks(state: Pick<FacilitiesState, "ai"> | null | undefined): AiMark[] {
  return Object.keys(state?.ai?.filled ?? {}).map((k) => aiMark(state, aiPath(k))!).filter(Boolean).sort((a, b) => Number(a.confirmed) - Number(b.confirmed));
}
export const unconfirmedAi = (state: Pick<FacilitiesState, "ai"> | null | undefined) => aiMarks(state).filter((m) => !m.confirmed);

/** After a batch of changes: a field the team set themselves is theirs now, so its AI mark goes. */
export function dropMarksOfEditedFields(next: FacilitiesState, changes: Change[]) {
  if (!next.ai) return;
  const marked = new Set(changes.filter((c) => c.path.startsWith("ai.filled.")).map((c) => c.path.slice("ai.filled.".length)));
  for (const c of changes) {
    if (c.path.startsWith("ai.")) continue;
    const key = aiKey(c.path);
    if (marked.has(key) || !(key in next.ai.filled)) continue;
    delete next.ai.filled[key];
    delete next.ai.confirmed[key];
  }
}

const SPACE_FIELDS: Record<string, string> = {
  sqft: "Rentable sq ft", rentOffered: "Rent offered per sq ft", rentIncrease: "Rent increase each year", nnn: "NNN per sq ft",
  cam: "CAM per sq ft", zoning: "Zoning: is a school already allowed?", cdfi: "In a CDFI investment area?", freeMonths: "Free rent (months)", leaseYears: "Lease length (years)", ti: "Landlord money toward renovations",
  deposit: "Security deposit", personalGuarantee: "Personal guarantee", askingRent: "Asking rent per sq ft", address: "Address",
  leaseType: "Lease type", link: "Listing link",
};
const TRACKER_COLUMN: Record<string, string> = { asked: "What we asked", response: "Landlord's response", agreed: "Agreed" };
const COUNTER_FIELDS: Record<string, string> = { sqft: "Rentable sq ft", rent: "Rent per sq ft", increase: "Rent increase each year", nnn: "NNN per sq ft", cam: "CAM per sq ft", utilities: "Utilities per year", freeMonths: "Free rent (months)", leaseYears: "Lease length (years)", monthsBeforeOpening: "Months of rent before opening" };
/** A field's name for a person, and the tab it is on (a StepKey). */
export function aiFieldName(path: string): { label: string; step: "afford" | "after" | "prework2" | "search" | "visit" | "reno" | "start" | "loi" } {
  const p = path.split(".");
  if (p[0] === "loi" && p[1] === "tracker") return { label: `Negotiation tracker: ${(CONTENT as any).loi.tracker[Number(p[2])] ?? `row ${Number(p[2]) + 1}`} (${TRACKER_COLUMN[p[3]] ?? p[3]})`, step: "loi" };
  if (p[0] === "afford" && p[1] === "counter") return { label: `Your own numbers: ${COUNTER_FIELDS[p[2]] ?? p[2]}`, step: "afford" };
  if (p[0] === "spaces" && p[2] === "quotes") return { label: `Space ${Number(p[1]) + 1}: contractor ${Number(p[3]) + 1}, ${p[4] === "nice" ? "nice to have" : "required to open"}`, step: "visit" };
  if (p[0] === "spaces") return { label: `Space ${Number(p[1]) + 1}: ${SPACE_FIELDS[p[2]] ?? p.slice(2).join(" ")}`, step: ["askingRent", "address", "leaseType", "link", "zoning", "cdfi"].includes(p[2]) ? "search" : "afford" };
  if (p[0] === "after" && p[1] === "fields") return { label: p.slice(2).join("."), step: "after" };
  if (p[0] === "prework2") return { label: `Licensing: ${(CONTENT as any).prework2.licensing[Number(p[2])]?.topic ?? `answer ${Number(p[2]) + 1}`}`, step: "prework2" };
  if (p[0] === "reno" && p[1] === "funding") return { label: `Paying for renovations: ${(CONTENT as any).reno.funding[Number(p[2])]?.source ?? "notes"}`, step: "reno" };
  return { label: path, step: "start" };
}
