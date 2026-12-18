// The school profile's answers are school facts, and Field Guide is their home (Matt, Dec 13 2026: "we want all data on
// schools in Field Guide"). Each fact there is working (being worked out), decided (settled and treated as final for
// now, usually at the end of the Planning Advice Process) or ratified (the board approved it). MyWildflower keeps its own
// copy of the answers too (plan_exercises), so the profile still works when Field Guide can't be reached or the school
// isn't linked to Field Guide yet; when Field Guide answers, its values are the ones shown.
//
// Field Guide takes changes to a school's facts only from the school's current teacher leaders (by their email); for
// anyone else the answers are saved here only, and the page says so.

import { fieldGuide, fieldGuideConfigured, FieldGuideError, unreachableNote } from "../fieldguide";
import { EXERCISES, compute, fromExercises, indoorSquareFeet, outdoorSquareFeet } from "./model";
import { foundingPlan } from "./founding";
import { BudgetError, getExercises, saveExercises, type Person } from "./service";
import { fieldGuideSchool } from "./staff";

const SOURCE = "MyWildflower School profile";
// Questions marked local are kept here only: Field Guide takes only the facts on its own list.
const KEYS = EXERCISES.flatMap((s) => s.questions.filter((q) => !q.local).map((q) => q.id));

type FactStatus = "working" | "decided" | "ratified";
interface Fact { key: string; inForce: { value: unknown; status: FactStatus; effectiveFrom: string | null } | null; working: { value: unknown } | null }
export interface FactState { status: FactStatus | null; changed: boolean; decidedOn: string | null }
export interface FieldGuideProfile { connected: boolean; linked: boolean; saved: boolean; facts: Record<string, FactState>; toDecide: number; message: string | null }

type Base = Awaited<ReturnType<typeof getExercises>>;

/** The answers as Field Guide has them (a working value wins over the one in force), over MyWildflower's own copy. */
function overlay(base: Base, facts: Fact[], saved: boolean, message: string | null = null) {
  const answers: Record<string, unknown> = { ...base.answers };
  const states: Record<string, FactState> = {};
  let toDecide = 0;
  for (const f of facts) {
    if (!KEYS.includes(f.key) || (!f.working && !f.inForce)) continue;
    let value = f.working ? f.working.value : f.inForce!.value;
    // Field Guide kept the program as one choice before schools could pick several.
    if (f.key === "program" && typeof value === "string") value = [value];
    if (value === null || value === undefined) delete answers[f.key]; else answers[f.key] = value;
    if (f.working) toDecide++;
    states[f.key] = { status: f.working ? "working" : f.inForce!.status, changed: !!(f.working && f.inForce), decidedOn: f.inForce?.effectiveFrom ?? null };
  }
  const fg: FieldGuideProfile = { connected: true, linked: true, saved, facts: states, toDecide, message };
  return { ...base, answers, indoorSquareFeet: indoorSquareFeet(answers), outdoorSquareFeet: outdoorSquareFeet(answers), preview: compute(fromExercises(answers, 0, base.facilityDraft)), fiveYear: foundingPlan(answers, 5, base.facilityDraft), fieldGuide: fg };
}

const alone = (base: Base, connected: boolean, linked: boolean, message: string | null = null) =>
  ({ ...base, fieldGuide: { connected, linked, saved: false, facts: {}, toDecide: 0, message } satisfies FieldGuideProfile });

async function link(who: Person, schoolKey: string): Promise<string | null> {
  if (!fieldGuideConfigured()) return null;
  return fieldGuideSchool(who.userId, schoolKey);
}

function why(e: unknown): string {
  if (e instanceof FieldGuideError && e.status === 403) {
    return "Saved in MyWildflower. Field Guide takes a school's facts only from its teacher leaders, so it wasn't changed there.";
  }
  if (e instanceof FieldGuideError && e.status === 400) return `Saved in MyWildflower, but Field Guide didn't take it: ${e.message}`;
  return "Saved in MyWildflower. Field Guide couldn't be reached, so it gets these answers the next time you save.";
}

/** The profile, with Field Guide's values and each fact's status when the school is linked. */
export async function profile(who: Person, schoolKey: string) {
  const base = await getExercises(who.userId, schoolKey);
  if (!fieldGuideConfigured()) return alone(base, false, false);
  const fg = await fieldGuideSchool(who.userId, schoolKey);
  if (!fg) return alone(base, true, false);
  try {
    const r = await fieldGuide<{ facts: Fact[] }>("GET", `/schools/${fg}/facts`);
    // Nothing in Field Guide yet: show the answers kept here; the next save sends them.
    if (!r.facts.some((f) => f.working || f.inForce)) return alone(base, true, true);
    return overlay(base, r.facts, true);
  } catch {
    return alone(base, true, true, unreachableNote("this shows the answers saved in MyWildflower."));
  }
}

/** Saves the answers here, then as working values in Field Guide (every question, so a cleared answer clears there too). */
export async function saveProfile(who: Person, schoolKey: string, body: any) {
  const base = await saveExercises(who, schoolKey, body);
  const fg = await link(who, schoolKey);
  if (!fg) return alone(base, fieldGuideConfigured(), false);
  const facts = Object.fromEntries(KEYS.map((k) => [k, base.answers[k] ?? null]));
  try {
    const r = await fieldGuide<{ facts: Fact[] }>("PUT", `/schools/${fg}/facts`, { body: { facts, source: SOURCE }, actingFor: who.email });
    return overlay(base, r.facts, true);
  } catch (e) {
    return alone(base, true, true, why(e));
  }
}

/** Marks every answer still being worked out as decided in Field Guide, from today. */
export async function decideProfile(who: Person, schoolKey: string, body: any) {
  const fg = await link(who, schoolKey);
  if (!fg) throw new BudgetError(409, "This school isn't linked to Field Guide yet, so its answers can't be marked decided.");
  const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim().slice(0, 1000) : undefined;
  let r: { facts: Fact[]; settled: string[] };
  try {
    r = await fieldGuide("POST", `/schools/${fg}/facts/settle`, { body: { status: "decided", source: SOURCE, ...(note ? { note } : {}) }, actingFor: who.email });
  } catch (e) {
    if (e instanceof FieldGuideError && e.status === 403) throw new BudgetError(403, "Only the school's teacher leaders can mark its answers decided.");
    if (e instanceof FieldGuideError && (e.status === 400 || e.status === 409)) throw new BudgetError(e.status, e.message);
    throw new BudgetError(502, "Field Guide isn't answering right now. Please try again in a few minutes.");
  }
  return { ...overlay(await getExercises(who.userId, schoolKey), r.facts, true), settled: r.settled.length };
}
