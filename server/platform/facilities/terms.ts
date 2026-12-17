// What other Wildflower schools got: with an owner's permission, the terms a school agreed or signed (no names, no
// address) are kept, and every school can see counts and ranges over them. Nothing about a single school is ever
// shown: a number appears only when at least MIN_SCHOOLS schools gave it. Only the server reads the table
// (sql/045_facilities_round2.sql); who may share follows the project's own rules (asUser).

import { asSystem, asUser, type Q } from "../db";
import { computeAll } from "@shared/facilities/calc";
import { normalizeState } from "@shared/facilities/changes";
import { tab } from "@shared/facilities/steps";
import type { FacilitiesState } from "@shared/facilities/model";
import { FacilitiesError, type Source } from "./service";
import { STATES } from "../statecards/service";

export const MIN_SCHOOLS = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Minneapolis, MN" or "Saint Paul, Minnesota" → { city, state }. */
export function parsePlace(text: string): { city: string; state: string } {
  const t = String(text ?? "").trim();
  const m = /^(.*?)[,\s]+([A-Za-z .]+)$/.exec(t);
  const byName = (x: string) => Object.entries(STATES).find(([, n]) => n.toLowerCase() === x.trim().toLowerCase())?.[0];
  if (m) {
    const tail = m[2].trim();
    const code = /^[A-Za-z]{2}$/.test(tail) && STATES[tail.toUpperCase()] ? tail.toUpperCase() : byName(tail);
    if (code) return { city: m[1].replace(/,\s*$/, "").trim(), state: code };
    // A two-word state name ("New York", "North Carolina") after a comma.
    const comma = t.lastIndexOf(",");
    if (comma > 0) { const c2 = byName(t.slice(comma + 1)); if (c2) return { city: t.slice(0, comma).trim(), state: c2 }; }
  }
  return { city: t, state: "" };
}

export interface TermsRow {
  state: string; stage: "Agreed" | "Signed"; year: number; leaseType: string; sqft: number | null; rentPerSqft: number | null; increasePct: number | null;
  freeMonths: number | null; leaseYears: number | null; tiPerSqft: number | null; costsPerSqft: number | null; depositMonths: number | null; personalGuarantee: boolean | null;
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round = (v: number | null, d = 2) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);

/** The terms of the space the school picked on the afford tab, without anything that names the school, the landlord or the place. */
export function termsOf(s: FacilitiesState, stage: "Agreed" | "Signed", today = new Date()): TermsRow {
  const c = computeAll(s);
  const sp = s.spaces[c.lease.selectedIndex];
  if (!sp?.address && !num(sp?.sqft)) throw new FacilitiesError(`Pick the space on ${tab("afford")} first, with its numbers.`, 409);
  const sqft = num(sp.sqft), rent = num(sp.rentOffered) ?? num(sp.askingRent);
  const monthly = sqft && rent ? (sqft * rent) / 12 : null;
  const deposit = num(sp.deposit), ti = num(sp.ti);
  const costs = num(sp.nnn) !== null || num(sp.cam) !== null ? (num(sp.nnn) ?? 0) + (num(sp.cam) ?? 0) : null;
  return {
    state: parsePlace(s.prework1.cityState).state, stage, year: today.getUTCFullYear(), leaseType: ["Don't know", ""].includes(sp.leaseType) ? "" : sp.leaseType.slice(0, 60),
    sqft: round(sqft, 0), rentPerSqft: round(rent), increasePct: num(sp.rentIncrease) === null ? null : round(num(sp.rentIncrease)! * 100),
    freeMonths: num(sp.freeMonths), leaseYears: num(sp.leaseYears), tiPerSqft: ti !== null && sqft ? round(ti / sqft) : null, costsPerSqft: round(costs),
    depositMonths: deposit !== null && monthly ? round(deposit / monthly, 1) : null,
    personalGuarantee: sp.personalGuarantee === "Yes" ? true : sp.personalGuarantee === "No" ? false : null,
  };
}

async function ownerProject(q: Q, projectId: string) {
  if (!UUID.test(projectId)) throw new FacilitiesError("No facilities project with that id.", 404);
  const [r] = await q("SELECT id, state, archived_at, wf_facilities_role(id) AS role FROM facilities_projects WHERE id = $1", [projectId]);
  if (!r) throw new FacilitiesError("No facilities project with that id that you can see.", 404);
  return { role: r.role as string | null, archived: !!r.archived_at, state: normalizeState(r.state) };
}
const log = (q: Q, userId: string, projectId: string, source: Source, action: string, detail: Record<string, unknown> = {}) =>
  q("INSERT INTO facilities_events(project_id, user_id, source, action, detail) VALUES ($1, $2, $3, $4, $5)", [projectId, userId, source, action, JSON.stringify(detail)]);

export interface TermsStatus { shared: boolean; sharedAt: string | null; canShare: boolean; why: string | null; preview: TermsRow | null }

/** Whether this project's terms are shared, and exactly what would be shared. */
export async function termsStatus(userId: string, projectId: string): Promise<TermsStatus> {
  const r = await asUser(userId, async (q) => {
    const p = await ownerProject(q, projectId);
    const [loi] = await q<{ status: string }>("SELECT status FROM facilities_lois WHERE project_id = $1 ORDER BY n DESC LIMIT 1", [projectId]);
    return { p, loi: loi?.status ?? null };
  });
  const [row] = await asSystem((q) => q("SELECT consented_at FROM facilities_deal_terms WHERE project_id = $1", [projectId]));
  const stage = r.loi === "Agreed" || r.loi === "Signed" ? r.loi : null;
  let preview: TermsRow | null = null, why: string | null = null;
  if (r.p.role !== "owner") why = "Only an owner of this project can share its terms.";
  else if (!stage) why = `You can share your terms once your letter of intent is Agreed or Signed on ${tab("loi")}.`;
  else { try { preview = termsOf(r.p.state, stage); } catch (e: any) { why = e.message; } }
  return { shared: !!row, sharedAt: row ? new Date(row.consented_at).toISOString() : null, canShare: !why && !r.p.archived, why, preview };
}

/** An owner agrees to share the school's terms, without names, so other Wildflower schools can learn from them. Sharing again updates them. */
export async function shareTerms(userId: string, projectId: string, source: Source): Promise<TermsStatus> {
  const st = await termsStatus(userId, projectId);
  if (!st.canShare || !st.preview) throw new FacilitiesError(st.why ?? "This project's terms can't be shared.", 403);
  const t = st.preview;
  await asUser(userId, (q) => log(q, userId, projectId, source, st.shared ? "updated the terms shared with other schools" : "shared its terms with other schools (no names)"));
  await asSystem((q) => q(`INSERT INTO facilities_deal_terms (project_id, state, stage, year, lease_type, sqft, rent_per_sqft, increase_pct, free_months, lease_years, ti_per_sqft, costs_per_sqft, deposit_months, personal_guarantee, consented_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    ON CONFLICT (project_id) DO UPDATE SET state = EXCLUDED.state, stage = EXCLUDED.stage, year = EXCLUDED.year, lease_type = EXCLUDED.lease_type, sqft = EXCLUDED.sqft,
      rent_per_sqft = EXCLUDED.rent_per_sqft, increase_pct = EXCLUDED.increase_pct, free_months = EXCLUDED.free_months, lease_years = EXCLUDED.lease_years, ti_per_sqft = EXCLUDED.ti_per_sqft,
      costs_per_sqft = EXCLUDED.costs_per_sqft, deposit_months = EXCLUDED.deposit_months, personal_guarantee = EXCLUDED.personal_guarantee, consented_by = EXCLUDED.consented_by, updated_at = now()`,
  [projectId, t.state, t.stage, t.year, t.leaseType, t.sqft, t.rentPerSqft, t.increasePct, t.freeMonths, t.leaseYears, t.tiPerSqft, t.costsPerSqft, t.depositMonths, t.personalGuarantee, userId]));
  return termsStatus(userId, projectId);
}

/** An owner takes the school's terms back out. */
export async function withdrawTerms(userId: string, projectId: string, source: Source): Promise<TermsStatus> {
  const st = await termsStatus(userId, projectId);
  const role = await asUser(userId, async (q) => (await ownerProject(q, projectId)).role);
  if (role !== "owner") throw new FacilitiesError("Only an owner of this project can take its terms back.", 403);
  if (st.shared) {
    await asSystem((q) => q("DELETE FROM facilities_deal_terms WHERE project_id = $1", [projectId]));
    await asUser(userId, (q) => log(q, userId, projectId, source, "took its terms back from other schools"));
  }
  return termsStatus(userId, projectId);
}

export interface Stat { label: string; unit: string; n: number; low: number | null; median: number | null; high: number | null }
export interface OtherSchools { schools: number; minSchools: number; scope: string; stats: Stat[]; guarantee: { n: number; yes: number } | null; enough: boolean }

const METRICS: { col: string; label: string; unit: string }[] = [
  { col: "rent_per_sqft", label: "Base rent", unit: "$ per sq ft per year" },
  { col: "increase_pct", label: "Yearly rent increase", unit: "%" },
  { col: "free_months", label: "Free rent", unit: "months" },
  { col: "ti_per_sqft", label: "Landlord money for renovations", unit: "$ per sq ft" },
  { col: "costs_per_sqft", label: "NNN and CAM on top of rent", unit: "$ per sq ft per year" },
  { col: "lease_years", label: "Length of lease", unit: "years" },
  { col: "deposit_months", label: "Security deposit", unit: "months of rent" },
  { col: "sqft", label: "Size", unit: "sq ft" },
];

/**
 * Ranges over the schools that shared (the middle half, and the middle school). In the school's state when at least
 * MIN_SCHOOLS shared there, otherwise across the network. Any signed-in person may ask.
 */
export async function otherSchools(state?: string): Promise<OtherSchools> {
  const code = state && /^[A-Z]{2}$/.test(state) ? state : "";
  return asSystem(async (q) => {
    const [{ n: inState }] = code ? await q<{ n: string }>("SELECT count(*) AS n FROM facilities_deal_terms WHERE state = $1", [code]) : [{ n: "0" }];
    const useState = code && Number(inState) >= MIN_SCHOOLS;
    const where = "WHERE ($1::text IS NULL OR state = $1)";
    const params = [useState ? code : null];
    const [{ n }] = await q<{ n: string }>(`SELECT count(*) AS n FROM facilities_deal_terms ${where}`, params);
    const stats: Stat[] = [];
    for (const m of METRICS) {
      const [r] = await q(`SELECT count(${m.col}) AS n, percentile_cont(0.25) WITHIN GROUP (ORDER BY ${m.col}) AS low, percentile_cont(0.5) WITHIN GROUP (ORDER BY ${m.col}) AS median,
        percentile_cont(0.75) WITHIN GROUP (ORDER BY ${m.col}) AS high FROM facilities_deal_terms ${where}`, params);
      const k = Number(r.n);
      if (k >= MIN_SCHOOLS) stats.push({ label: m.label, unit: m.unit, n: k, low: round(Number(r.low)), median: round(Number(r.median)), high: round(Number(r.high)) });
    }
    const [g] = await q(`SELECT count(personal_guarantee) AS n, count(*) FILTER (WHERE personal_guarantee) AS yes FROM facilities_deal_terms ${where}`, params);
    const schools = Number(n);
    return {
      schools, minSchools: MIN_SCHOOLS, scope: useState ? (STATES[code] ?? code) : "Wildflower schools everywhere",
      stats, guarantee: Number(g.n) >= MIN_SCHOOLS ? { n: Number(g.n), yes: Number(g.yes) } : null, enough: schools >= MIN_SCHOOLS,
    };
  });
}

/** The same, in words, for the question box. Empty when too few schools have shared. */
export async function otherSchoolsText(s: FacilitiesState): Promise<string> {
  const o = await otherSchools(parsePlace(s.prework1.cityState).state);
  if (!o.enough || !o.stats.length) return "";
  return [`WHAT OTHER WILDFLOWER SCHOOLS GOT (${o.schools} schools that agreed to share, ${o.scope}; the middle half of them, and the middle school). Use these only when the question is about what other schools got, and say how many schools it rests on.`,
    ...o.stats.map((x) => `${x.label}: ${x.low} to ${x.high} ${x.unit} (middle ${x.median}; ${x.n} schools)`),
    ...(o.guarantee ? [`Personal guarantee: ${o.guarantee.yes} of ${o.guarantee.n} schools signed one.`] : [])].join("\n");
}
