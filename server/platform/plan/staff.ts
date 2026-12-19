// The annual plan's staffing, checked against the state's rules in Field Guide (Matt, Dec 13 2026: "people should have
// their qualifications in as credentials beyond just montessori credentials, so that they can be checked for the plan").
//
// Field Guide holds each state's staffing rules (age groups, children per adult, largest group, and the ways to qualify
// for each role) and each person's qualifications. A position in the plan can name the actual person in the job; the
// check asks Field Guide whether that person meets the state's rules for the licensed role, and which certificates
// (first aid and CPR, most often) have expired or expire soon. A teacher leader reports their own qualifications here;
// Field Guide keeps them as self-reported, and Wildflower staff can correct them there.

import { asUser } from "../db";
import { fieldGuide, fieldGuideConfigured, FieldGuideError } from "../fieldguide";
import { menuFor } from "../menu/service";
import { BudgetError, type Person } from "./service";
import { type AgeGroup, type Inputs } from "./model";

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const stateCode = (v: unknown) => { const s = String(v ?? "").trim().toUpperCase(); if (!/^[A-Z]{2}$/.test(s)) throw new BudgetError(400, "Which state?"); return s; };

/** Turns a Field Guide failure into a plain message; an unset connection is not an error, just "not connected". */
function plain(e: unknown): never {
  if (e instanceof FieldGuideError) {
    if (e.status === 404) throw new BudgetError(404, e.message);
    if (e.status === 400 || e.status === 409) throw new BudgetError(e.status, e.message);
    throw new BudgetError(502, "Field Guide isn't answering right now. Please try again in a few minutes.");
  }
  throw e;
}

/* ---------- the state's rules ---------- */

export interface StateRules {
  connected: boolean; state: string;
  entry: { title: string; researchStatus: string | null; sourceUrl: string | null; retrievedDate: string | null } | null;
  ageGroups: Array<{ key: string; name: string; fromMonths: number; toMonths: number }>;
  ratios: Array<{ key: string; childrenPerAdult: number; maxGroup: number | null }>;
  options: Array<{ role: string; words: string }>;
}
const cache = new Map<string, { at: number; rules: StateRules }>();
const TEN_MINUTES = 10 * 60 * 1000;

export async function stateRules(state: unknown): Promise<StateRules> {
  const s = stateCode(state);
  if (!fieldGuideConfigured()) return { connected: false, state: s, entry: null, ageGroups: [], ratios: [], options: [] };
  const hit = cache.get(s);
  if (hit && Date.now() - hit.at < TEN_MINUTES) return hit.rules;
  let r: any;
  try { r = await fieldGuide("GET", `/staffing-rules/${s}`); } catch (e) { plain(e); }
  const rules: StateRules = {
    connected: true, state: s,
    entry: r.entry ? { title: r.entry.title, researchStatus: r.entry.researchStatus ?? null, sourceUrl: r.entry.sourceUrl ?? null, retrievedDate: r.entry.retrievedDate ?? null } : null,
    ageGroups: r.ageGroups ?? [], ratios: r.ratios ?? [], options: (r.options ?? []).map((o: any) => ({ role: o.role, words: o.words })),
  };
  cache.set(s, { at: Date.now(), rules });
  return rules;
}

/** The state's ratios in the plan's own shape, for the age groups the plan uses (unknown keys are left out). */
export function ratiosFromRules(rules: StateRules): Inputs["ratios"] {
  const known: AgeGroup[] = ["infant", "toddler", "twos", "preschool", "schoolage"];
  return rules.ratios.filter((r) => known.includes(r.key as AgeGroup))
    .map((r) => ({ ageGroup: r.key as AgeGroup, childrenPerAdult: r.childrenPerAdult, maxGroup: r.maxGroup ?? 0 }));
}

/* ---------- the school's people ---------- */

/** The school's Field Guide id, from the board that the school's approvals go to. */
export async function fieldGuideSchool(userId: string, schoolKey: string): Promise<string | null> {
  let boardId: string | null = null;
  try { boardId = (await menuFor(userId)).schools.find((s) => s.key === schoolKey)?.boardId ?? null; } catch { boardId = null; }
  if (!boardId) return null;
  const [row] = await asUser(userId, (q) => q<{ fg_school_id: string | null }>("SELECT fg_school_id FROM board_boards WHERE id = $1", [boardId]));
  return row?.fg_school_id ?? null;
}

/** Resolve the verified relationship directly, including schools without a board. */
export async function planningTarget(userId: string, schoolKey: string): Promise<string | null> {
  const [row] = await asUser(userId, q => q("SELECT wf_plan_target($1) AS target", [schoolKey]));
  return row?.target ?? null;
}

async function mustSee(userId: string, schoolKey: string) {
  const [r] = await asUser(userId, (q) => q<{ ok: boolean }>("SELECT wf_plan_details($1) AS ok", [schoolKey]));
  if (!r?.ok) throw new BudgetError(403, "You can only see your own school's plans.");
}

export interface SchoolPeople { connected: boolean; linked: boolean; people: Array<{ personId: string; name: string; role: string | null }> }

/** The people Field Guide has at the school now (names and roles only), to pick from for each position. */
export async function schoolPeople(userId: string, schoolKey: string): Promise<SchoolPeople> {
  await mustSee(userId, schoolKey);
  if (!fieldGuideConfigured()) return { connected: false, linked: false, people: [] };
  const fg = await planningTarget(userId, schoolKey);
  if (!fg) return { connected: true, linked: false, people: [] };
  try {
    const r = await fieldGuide<{ staff: Array<{ personId: string; name: string; role: string | null }> }>("GET", `/schools/${fg}/staff`);
    return { connected: true, linked: true, people: r.staff.map((p) => ({ personId: p.personId, name: p.name, role: p.role })) };
  } catch (e) { plain(e); }
}

/* ---------- the check ---------- */

export interface StaffCheck {
  connected: boolean; linked: boolean; state: string | null; rulesFound: boolean;
  people: Array<{
    personId: string; name: string; licensedRole: string; qualified: boolean | null;
    met: string | null; missing: string[]; closest: string | null;
    expiring: Array<{ title: string; expiresOn: string; expired: boolean }>; hasFirstAidCpr: boolean; note: string | null;
  }>;
}

/**
 * Checks the named people in a plan's staffing against the state's rules. Only people Field Guide has at this school
 * are checked, so the plan can't be used to look up anyone else's qualifications.
 */
export async function checkStaff(userId: string, schoolKey: string, inputs: Inputs): Promise<StaffCheck> {
  const named = inputs.staffing.positions.filter((p) => p.personId && p.licensedRole);
  const state = inputs.state ? String(inputs.state).toUpperCase() : null;
  const none: StaffCheck = { connected: fieldGuideConfigured(), linked: false, state, rulesFound: false, people: [] };
  if (!none.connected || !named.length || !state) return none;
  const school = await schoolPeople(userId, schoolKey);
  if (!school.linked) return { ...none, linked: false };
  const here = new Map(school.people.map((p) => [p.personId, p.name]));
  const staff = named.filter((p) => here.has(p.personId!)).map((p) => ({ personId: p.personId!, role: p.licensedRole! }));
  const notHere = named.filter((p) => !here.has(p.personId!));
  let r: any = { rules: null, results: [] };
  if (staff.length) {
    try { r = await fieldGuide("POST", "/staffing-check", { body: { state, staff } }); } catch (e) { plain(e); }
  }
  const people: StaffCheck["people"] = r.results.map((x: any) => ({
    personId: x.personId, name: here.get(x.personId) ?? "", licensedRole: x.role,
    qualified: x.found === false || x.noRules ? null : !!x.qualified,
    met: x.qualified ? x.best?.words ?? null : null,
    missing: x.qualified ? [] : x.best?.missing ?? [], closest: x.qualified ? null : x.best?.words ?? null,
    expiring: x.expiring ?? [], hasFirstAidCpr: !!x.hasFirstAidCpr,
    note: x.found === false ? "Field Guide doesn't have this person." : x.noRules ? "The state's rules for this role aren't in Field Guide yet." : null,
  }));
  for (const p of notHere) people.push({ personId: p.personId!, name: p.personName || "", licensedRole: p.licensedRole!, qualified: null, met: null, missing: [], closest: null, expiring: [], hasFirstAidCpr: false, note: "Field Guide doesn't list this person at your school, so they weren't checked." });
  return { connected: true, linked: true, state, rulesFound: !!r.rules, people };
}

/* ---------- your own qualifications ---------- */

async function myFieldGuideId(who: Person): Promise<string | null> {
  try { return (await fieldGuide<{ id: string }>("POST", "/people/lookup", { body: { email: who.email } })).id; }
  catch (e) { if (e instanceof FieldGuideError && e.status === 404) return null; if (e instanceof FieldGuideError && e.status === 409) throw new BudgetError(409, "Field Guide has more than one person with your email. Ask support@ to sort it out."); plain(e); }
}

export async function myQualifications(who: Person) {
  if (!fieldGuideConfigured()) return { connected: false, found: false, montessori: [], qualifications: [] };
  const id = await myFieldGuideId(who);
  if (!id) return { connected: true, found: false, montessori: [], qualifications: [] };
  try {
    const r = await fieldGuide("GET", `/people/${id}/qualifications`);
    return { connected: true, found: true, hasBirthDate: r.hasBirthDate, montessori: r.montessori, qualifications: r.qualifications };
  } catch (e) { plain(e); }
}

export async function addMyQualification(who: Person, body: any) {
  const id = await mine(who);
  try { return await fieldGuide("POST", `/people/${id}/qualifications`, { body, actingFor: who.email }); } catch (e) { plain(e); }
}
export async function editMyQualification(who: Person, qid: string, body: any) {
  if (!isId(qid)) throw new BudgetError(404, "No such qualification.");
  const id = await mine(who);
  try { return await fieldGuide("PATCH", `/people/${id}/qualifications/${qid}`, { body, actingFor: who.email }); } catch (e) { plain(e); }
}
export async function archiveMyQualification(who: Person, qid: string) {
  if (!isId(qid)) throw new BudgetError(404, "No such qualification.");
  const id = await mine(who);
  try { return await fieldGuide("POST", `/people/${id}/qualifications/${qid}/archive`, { body: {}, actingFor: who.email }); } catch (e) { plain(e); }
}
async function mine(who: Person): Promise<string> {
  if (!fieldGuideConfigured()) throw new BudgetError(503, "MyWildflower isn't connected to Field Guide yet.");
  const id = await myFieldGuideId(who);
  if (!id) throw new BudgetError(404, "Field Guide doesn't have a record with your email yet. Ask support@ to add you.");
  return id;
}

/**
 * The month the school's fiscal year ends (1 to 12), from its legal entity in Field Guide. June (6) when Field Guide
 * isn't connected, the school isn't linked, or the entity has no fiscal year end recorded; source says which.
 */
export async function fiscalYearEnd(userId: string, schoolKey: string): Promise<{ month: number; source: "fieldguide" | "default" }> {
  await mustSee(userId, schoolKey);
  const dflt = { month: 6, source: "default" as const };
  if (!fieldGuideConfigured()) return dflt;
  const fg = await planningTarget(userId, schoolKey);
  if (!fg) return dflt;
  try {
    const d = await fieldGuide<{ school: { legalEntity: { fiscalYearEndMonth: number | null } | null } }>("GET", `/schools/${fg}`);
    const m = Number(d.school?.legalEntity?.fiscalYearEndMonth);
    return Number.isInteger(m) && m >= 1 && m <= 12 ? { month: m, source: "fieldguide" } : dflt;
  } catch {
    return dflt;
  }
}
