// A draft is local. A reviewed main revision may publish a narrow patch to
// the school's own Field Guide record. A retry always needs a new review.
import { createHmac, randomBytes } from "node:crypto";
import { fingerprint, stableJson } from "../confirm";
import { asUser, type Q } from "../db";
import { fieldGuide, fieldGuideConfigured, FieldGuideError, unreachableNote } from "../fieldguide";
import { EXERCISES, cleanAnswers, compute, fromExercises, indoorSquareFeet, outdoorSquareFeet } from "./model";
import { foundingPlan } from "./founding";
import { BudgetError, getExercises, type Person } from "./service";

type Answers = Record<string, unknown>;
type FactStatus = "working" | "decided" | "ratified";
interface Fact { key: string; inForce: { value: unknown; status: FactStatus; effectiveFrom: string | null } | null; working: { value: unknown } | null }
export interface FactState { status: FactStatus | null; changed: boolean; decidedOn: string | null }
export interface Publication { pending?: string[]; clears?: string[]; conflicts?: string[] }
export interface Source {
  connected: boolean; linked: boolean; available: boolean; values: Answers; facts: Record<string, FactState>;
  toDecide: number; working: string; message: string | null;
}
export interface Context {
  key: string; userId: string; target: string | null; canPublish: boolean;
  stage: "early" | "open" | "journey"; publication: Publication; updatedAt: string | null;
}
const SOURCE = "MyWildflower Planning";
const questions = EXERCISES.flatMap(s => s.questions);
export const shared = questions.filter(q => !q.local);
const signingKey = process.env.SESSION_SECRET || randomBytes(32);
export const sign = (value: unknown) => createHmac("sha256", signingKey).update(stableJson(value)).digest("base64url");
const stamp = (d: Date | string | null | undefined) => d ? new Date(d).toISOString() : null;
export const changed = () => new BudgetError(409, "The plan or its shared facts changed. Reload and review the differences before saving.");
export function requireTeacher(context: Context) {
  if (!context.canPublish) throw new BudgetError(403, "Only a current teacher leader at this school can change its plan.");
}

/** Serialize writes even when the school has no plan row yet. */
export async function context(q: Q, who: Person, key: string, write = false): Promise<Context> {
  if (!key || key.length > 100 || key !== key.trim()) throw new BudgetError(400, "Choose a school.");
  if (write) await q("SELECT pg_advisory_xact_lock(hashtext('plan_exercises'), hashtext($1))", [key]);
  const [r] = await q(`SELECT wf_plan_details($1) AS allowed, wf_facility_plan_tl($1) AS teacher,
      wf_plan_target($1) AS target, (SELECT CASE WHEN bool_or(recurring) THEN 'open'
        WHEN bool_or(workflow_key IS NOT NULL) THEN 'journey' ELSE 'early' END
        FROM wf_my_menu_schools() WHERE school_key = $1) AS stage`, [key]);
  if (!r?.allowed || (write && !r.teacher)) throw new BudgetError(403, "You do not have permission to open or change this school's detailed plan.");
  const [row] = await q("SELECT updated_at, publication FROM plan_exercises WHERE school_key = $1" + (write ? " FOR UPDATE" : ""), [key]);
  return { key, userId: who.userId, target: r.target, canPublish: r.teacher, stage: r.stage,
    updatedAt: stamp(row?.updated_at), publication: row?.publication ?? {} };
}

function snapshot(facts: Fact[]): Source {
  const working = facts.filter(f => f.working).map(f => [f.key, f.working!.value]).sort(([a], [b]) => String(a).localeCompare(String(b)));
  const result: Source = { connected: true, linked: true, available: true, values: {}, facts: {},
    working: fingerprint(working), toDecide: working.length, message: null };
  for (const f of facts) {
    if (!shared.some(q => q.id === f.key) || (!f.working && !f.inForce)) continue;
    const v = f.working ? f.working.value : f.inForce!.value;
    result.values[f.key] = f.key === "program" && typeof v === "string" ? [v] : v;
    result.facts[f.key] = { status: f.working ? "working" : f.inForce!.status, changed: !!(f.working && f.inForce), decidedOn: f.inForce?.effectiveFrom ?? null };
  }
  return result;
}

export async function readSource(c: Context): Promise<Source> {
  const connected = fieldGuideConfigured();
  if (c.target && connected) {
    try {
      const r = await fieldGuide<{ facts: Fact[] }>("GET", `/schools/${c.target}/facts`);
      return snapshot(r.facts);
    } catch { /* local work remains available */ }
  }
  return { ...snapshot([]), available: false, connected, linked: !!c.target,
    message: !c.target ? "No verified school link. Changes stay here until you review them after linking."
      : unreachableNote("changes stay here until you review them again.") };
}

// The browser can carry the verified *read* through calculations, so trying
// different hours never needs network access. The PUT checks it again live.
export function sourceToken(c: Context, source: Source) {
  const encoded = Buffer.from(JSON.stringify(source)).toString("base64url");
  return encoded + "." + sign({ user: c.userId, school: c.key, target: c.target, stamp: c.updatedAt, encoded });
}
export function reviewedSource(c: Context, token: unknown): Source {
  if (typeof token !== "string") throw changed();
  const [encoded, mac, extra] = token.split(".");
  if (extra !== undefined || mac !== sign({ user: c.userId, school: c.key, target: c.target, stamp: c.updatedAt, encoded })) throw changed();
  return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
}

export function state(c: Context, source: Source) {
  const { values: _values, working: _working, ...status } = source;
  const pending = c.publication.pending ?? [];
  return { ...status, saved: source.available && !pending.length, pending, conflicts: c.publication.conflicts ?? [] };
}

export function initial(local: Answers, c: Context, source: Source) {
  // A saved main stays intact even if an external fact changes later.
  const answers = { ...local };
  if (!local.vision) for (const [key, value] of Object.entries(source.values)) {
    if (c.publication.pending?.includes(key)) continue;
    if (value == null) delete answers[key]; else answers[key] = value;
  }
  return answers;
}

export async function readBase(who: Person, key: string, token?: unknown) {
  const c = await asUser(who.userId, q => context(q, who, key));
  const base = await getExercises(who.userId, key);
  if (stamp(base.updatedAt) !== c.updatedAt) throw changed();
  const source = token === undefined ? await readSource(c) : reviewedSource(c, token);
  return { c, source, base, answers: initial(base.answers, c, source) };
}

export async function profile(who: Person, schoolKey: string) {
  const { c, source, base, answers } = await readBase(who, schoolKey);
  return { ...base, answers, updatedAt: c.updatedAt, sourceToken: sourceToken(c, source), canPublish: c.canPublish,
    indoorSquareFeet: indoorSquareFeet(answers), outdoorSquareFeet: outdoorSquareFeet(answers),
    preview: compute(fromExercises(answers, 0, base.facilityDraft)), fiveYear: foundingPlan(answers, 5, base.facilityDraft),
    fieldGuide: state(c, source) };
}

/** Only explicit nulls clear fields. Leave unknown historical data intact. */
export function patchAnswers(answers: Answers, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BudgetError(400, "Supply the answers you want to change.");
  const next = { ...answers };
  const clean = cleanAnswers(raw);
  for (const [k, v] of Object.entries(raw)) {
    if (!questions.some(q => q.id === k)) throw new BudgetError(400, "Choose a question from Planning.");
    if (v === null) delete next[k];
    else if (clean[k] === undefined) throw new BudgetError(400, "Check your answer or explicitly clear it.");
    else next[k] = clean[k];
  }
  return next;
}

export async function persist(q: Q, c: Context, answers: Answers, publication: Publication, name?: unknown) {
  const data = JSON.stringify(answers);
  if (Buffer.byteLength(data) > 180000) throw new BudgetError(400, "This plan is too large. Shorten long notes or tables.");
  const [row] = await q(`INSERT INTO plan_exercises(school_key, school_name, answers, updated_by, updated_at, publication)
    VALUES ($1, $2, $3, wf_me(), clock_timestamp(), $4)
    ON CONFLICT(school_key) DO UPDATE SET answers = EXCLUDED.answers, publication = EXCLUDED.publication,
      school_name = coalesce(EXCLUDED.school_name, plan_exercises.school_name),
      updated_by = wf_me(), updated_at = clock_timestamp()
    WHERE date_trunc('milliseconds', plan_exercises.updated_at) = $5::timestamptz RETURNING updated_at`,
  [c.key, typeof name === "string" ? name.trim().slice(0, 300) || null : null, data, JSON.stringify(publication), c.updatedAt]);
  if (!row) throw changed();
  c.updatedAt = stamp(row.updated_at);
  c.publication = publication;
}

/** The earlier profile and connector can patch a draft, never publish it. */
export async function saveProfile(who: Person, key: string, body: any) {
  await asUser(who.userId, async q => {
    const c = await context(q, who, key, true);
    const [row] = await q("SELECT answers FROM plan_exercises WHERE school_key = $1", [key]);
    const local = row?.answers ?? {};
    const answers = patchAnswers(local, body?.answers);
    const keys = Object.keys(body.answers);
    if (body.expectedUpdatedAt !== c.updatedAt && (!body.previous || !keys.every(k =>
      Object.hasOwn(body.previous, k) && stableJson(body.previous[k]) === stableJson(local[k])))) throw changed();
    if (local.vision && keys.some(k => k in local.vision || ["staffTeacherLeaders", "staffAssistants", "capacity", "program", "programDetails",
      "enrollmentByYear", "tuitionFull", "tuitionModerate", "tuitionReduced", "mixFull", "calendarType"].includes(k))) {
      throw new BudgetError(409, "Use the five-year worksheet to change linked answers in this plan.");
    }
    const pending = [...new Set([...(c.publication.pending ?? []), ...keys.filter(k => shared.some(v => v.id === k))])];
    await persist(q, c, answers, { pending, clears: pending.filter(k => answers[k] === undefined) }, body.schoolName);
  });
  return profile(who, key);
}

export async function publish(q: Q, who: Person, c: Context, patch: Answers, source: Source) {
  if (!c.target || !source.available || !Object.keys(patch).length) return source;
  try {
    const r = await fieldGuide<{ facts: Fact[] }>("PUT", `/schools/${c.target}/facts`, {
      body: { facts: patch, source: SOURCE }, actingFor: who.email,
      idempotencyKey: "plan-" + fingerprint([c.key, c.target, c.updatedAt, patch]),
    });
    source = snapshot(r.facts);
  } catch (e) {
    return { ...source, available: false, message: e instanceof FieldGuideError && e.status === 403
      ? "Saved here. Field Guide did not verify your teacher leader role. Review the school link."
      : "Saved here. Field Guide did not confirm these changes. Reload and review them before retrying." };
  }
  const pending = (c.publication.pending ?? []).filter(k => !Object.hasOwn(patch, k) || stableJson(source.values[k]) !== stableJson(patch[k]));
  c.publication = { ...c.publication, pending, clears: c.publication.clears?.filter(k => pending.includes(k)) };
  await q("UPDATE plan_exercises SET publication = $2 WHERE school_key = $1", [c.key, JSON.stringify(c.publication)]);
  return source;
}

/** Planning Advice applies to every shared working fact, never a local draft. */
export async function decideProfile(who: Person, key: string, body: any) {
  const settled = await asUser(who.userId, async q => {
    const c = await context(q, who, key, true);
    if (!c.target || !fieldGuideConfigured()) throw new BudgetError(409, "Verify this school's Field Guide link first.");
    if (body.confirm !== true) throw new BudgetError(400, "Confirm the current working facts before marking them decided.");
    const reviewed = reviewedSource(c, body.sourceToken);
    const fresh = await readSource(c);
    if (!fresh.available || !reviewed.available || fresh.working !== reviewed.working) throw changed();
    if (!fresh.toDecide) return 0;
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
    try {
      const r = await fieldGuide<{ settled: string[] }>("POST", `/schools/${c.target}/facts/settle`, {
        body: { status: "decided", source: SOURCE, ...(note ? { note } : {}) }, actingFor: who.email,
        idempotencyKey: "advice-" + fingerprint([c.key, c.updatedAt, fresh.working]),
      });
      return r.settled.length;
    } catch (e) {
      if (e instanceof FieldGuideError && e.status === 403) throw new BudgetError(403, "Only the school's teacher leaders can mark its answers decided.");
      throw new BudgetError(502, "Field Guide could not confirm the decision. Reload before trying again.");
    }
  });
  return { ...(await profile(who, key)), settled };
}
