// Staff (Dec 14 2026): a school's staff, current and former; who works in which classroom on which shifts;
// the people it is hiring; and which payroll system it uses. Field Guide is the database for who works at a school
// (Matt, Dec 14 2026): a staff member added here is created there, as a person with a school role (Classroom Staff,
// Fellow or Other), and their name, email, phone, role and dates are read from there. staff_members rows
// (sql/025_staff.sql, 035) keep only what is the school's own (job title, hours, payroll link, notes) against that
// person; a row with no Field Guide person is waiting to go (sent when a teacher leader next opens Staff). Teacher
// leader roles stay Wildflower's. The school's own people do everything here as themselves (RLS).

import { asUser, type Q } from "../db";
import { FieldGuideError, fieldGuide, fieldGuideConfigured } from "../fieldguide";
import { fieldGuideSchool } from "../plan/staff";

export type Person = { userId: string; email: string };
export class StaffError extends Error { constructor(public status: number, message: string) { super(message); } }

export const STAGES = ["applied", "screening", "interview", "references", "offer", "hired", "not_moving_forward"] as const;
export const STAGE_LABEL: Record<(typeof STAGES)[number], string> = {
  applied: "Applied", screening: "Screening", interview: "Interviewing", references: "Checking references",
  offer: "Offer", hired: "Hired", not_moving_forward: "Not moving forward",
};
export const PAYROLL = [
  { key: "gusto", label: "Gusto", url: "https://app.gusto.com" },
  { key: "adp", label: "ADP", url: "https://workforcenow.adp.com" },
  { key: "paychex", label: "Paychex", url: "https://myapps.paychex.com" },
  { key: "quickbooks", label: "QuickBooks Payroll", url: "https://qbo.intuit.com/app/employees" },
  { key: "rippling", label: "Rippling", url: "https://app.rippling.com" },
  { key: "other", label: "Another system", url: null },
] as const;
export const DAYS = ["mon", "tue", "wed", "thu", "fri"] as const;
const DEFAULT_SHIFTS = [
  { key: "morning", label: "Morning", start: "07:30", end: "12:30" },
  { key: "afternoon", label: "Afternoon", start: "12:30", end: "17:30" },
];

const text = (v: unknown, max: number): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) throw new StaffError(400, `Please keep that under ${max} characters.`);
  return s;
};
const day = (v: unknown): string | null => {
  const s = text(v, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new StaffError(400, "Use a date like 2027-08-15.");
  return s;
};
const email = (v: unknown): string | null => {
  const s = text(v, 320);
  if (!s) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new StaffError(400, "That email address doesn't look right.");
  return s.toLowerCase();
};
const https = (v: unknown, what: string): string | null => {
  const s = text(v, 1000);
  if (!s) return null;
  if (!/^https:\/\/\S{3,}$/.test(s)) throw new StaffError(400, `${what} needs a full web address starting with https://`);
  return s;
};
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

export async function mustBeAtSchool(q: Q, schoolKey: string) {
  const ok = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) AS ok", [schoolKey]);
  if (!ok[0]?.ok) throw new StaffError(403, "Only people at this school can see its staff.");
}

/* ---------- settings: payroll system and the schedule's shape ---------- */

export interface Payroll { system: string | null; other: string | null; url: string | null }
export interface Schedule { classrooms: string[]; shifts: Array<{ key: string; label: string; start: string; end: string }>; cells: Record<string, string[]> }

/** Where the payroll system lives: the school's own address for it, else the system's sign-in page. */
export function payrollHome(p: Payroll | null): { label: string; url: string | null } | null {
  if (!p?.system) return null;
  const sys = PAYROLL.find((x) => x.key === p.system);
  return { label: p.system === "other" ? p.other || "Payroll" : sys?.label ?? "Payroll", url: p.url || sys?.url || null };
}

async function settingsRow(q: Q, schoolKey: string) {
  const [r] = await q<{ payroll: Payroll | null; schedule: Schedule | null }>("SELECT payroll, schedule FROM staff_settings WHERE school_key = $1", [schoolKey]);
  return r ?? { payroll: null, schedule: null };
}

/** Classroom names: the schedule's own, else the programs enrollment lists. */
async function classrooms(q: Q, schoolKey: string, schedule: Schedule | null): Promise<string[]> {
  if (schedule?.classrooms?.length) return schedule.classrooms;
  const [e] = await q<{ programs: string[] | null }>("SELECT programs FROM enrollment_settings WHERE school_key = $1", [schoolKey]);
  return (e?.programs ?? []).filter(Boolean).slice(0, 12);
}

export async function getSettings(p: Person, schoolKey: string) {
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const s = await settingsRow(q, schoolKey);
    return { payroll: s.payroll, payrollHome: payrollHome(s.payroll), systems: PAYROLL };
  });
}

export async function savePayroll(p: Person, schoolKey: string, b: any) {
  const system = b.system == null || b.system === "" ? null : String(b.system);
  if (system && !PAYROLL.some((x) => x.key === system)) throw new StaffError(400, "Choose a payroll system from the list.");
  const payroll: Payroll = { system, other: system === "other" ? text(b.other, 100) : null, url: https(b.url, "The payroll address") };
  if (system === "other" && !payroll.other) throw new StaffError(400, "What is the payroll system called?");
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    await q(`INSERT INTO staff_settings(school_key, payroll) VALUES ($1, $2)
      ON CONFLICT (school_key) DO UPDATE SET payroll = EXCLUDED.payroll, updated_at = now()`, [schoolKey, JSON.stringify(payroll)]);
    return { payroll, payrollHome: payrollHome(payroll) };
  });
}

/* ---------- staff ---------- */

const MEMBER = `id, fg_person_id AS "fgPersonId", fg_role_id AS "fgRoleId", category, fg_error AS "fgError", name, role, email, phone, status,
  start_on::text AS "startOn", end_on::text AS "endOn", hours, payroll_link AS "payrollLink", notes, updated_at AS "updatedAt"`;

/** Field Guide's school roles a school keeps here (teacher leader roles are Wildflower's). */
export const CATEGORIES = ["Classroom Staff", "Fellow", "Other"] as const;
type Category = (typeof CATEGORIES)[number];

export interface StaffRow {
  id: string; fgPersonId: string | null; inFieldGuide: boolean; name: string; role: string | null; email: string | null; phone: string | null;
  status: "current" | "former"; startOn: string | null; endOn: string | null; hours: string | null; payrollLink: string | null; notes: string | null;
  /** Field Guide's school role (TL, Classroom Staff, Fellow, Other). */
  category?: string | null; teacherLeader?: boolean; fgError?: string | null;
}

/** One person as Field Guide has them at the school. /team (teacher leaders) carries contact details and dates; /staff names only. */
export interface FgStaff {
  personId: string; name: string; role: string | null; roleId?: string; email?: string | null; phone?: string | null;
  firstName?: string | null; lastName?: string | null; startedOn?: string | null; endedOn?: string | null; current?: boolean;
}

/** One row per person: their current role (a teacher leader's first), else their latest. */
function onePerPerson(rows: FgStaff[]): FgStaff[] {
  const rank = (r: FgStaff) => (r.current === false ? 0 : 2) + (r.role === "TL" ? 1 : 0);
  const best = new Map<string, FgStaff>();
  for (const r of rows) { const b = best.get(r.personId); if (!b || rank(r) > rank(b)) best.set(r.personId, r); }
  return Array.from(best.values());
}

interface FgView { connected: boolean; linked: boolean; error?: boolean; full: boolean; fgId: string | null; people: FgStaff[] }
/**
 * What Field Guide has for the school. A teacher leader reads the whole team (with contact details and past staff);
 * anyone else at the school reads the current names only, as before.
 */
async function fieldGuideStaff(p: Person, schoolKey: string): Promise<FgView> {
  if (!fieldGuideConfigured()) return { connected: false, linked: false, full: false, fgId: null, people: [] };
  const fg = await fieldGuideSchool(p.userId, schoolKey);
  if (!fg) return { connected: true, linked: false, full: false, fgId: null, people: [] };
  try {
    const r = await fieldGuide<{ team: FgStaff[] }>("GET", `/schools/${fg}/team`, { actingFor: p.email });
    return { connected: true, linked: true, full: true, fgId: fg, people: onePerPerson(r.team ?? []) };
  } catch (e) {
    if (!(e instanceof FieldGuideError && e.status === 403)) return { connected: true, linked: true, error: true, full: false, fgId: fg, people: [] };
  }
  try {
    const r = await fieldGuide<{ staff: FgStaff[] }>("GET", `/schools/${fg}/staff`);
    return { connected: true, linked: true, full: false, fgId: fg, people: r.staff ?? [] };
  } catch { return { connected: true, linked: true, error: true, full: false, fgId: fg, people: [] }; }
}

const ROLE_LABEL: Record<string, string> = { TL: "Teacher leader", "Classroom Staff": "Classroom staff", Fellow: "Fellow", Other: "Staff" };

/** Field Guide's people, with what the school keeps laid over them, then the rows not in Field Guide (yet). */
export function mergeStaff(fg: FgStaff[], rows: any[]): StaffRow[] {
  const byFg = new Map(rows.filter((r) => r.fgPersonId).map((r) => [r.fgPersonId, r]));
  const out: StaffRow[] = fg.map((p) => {
    const r = byFg.get(p.personId);
    const fromFg = {
      fgPersonId: p.personId, inFieldGuide: true, name: p.name || r?.name, category: p.role, teacherLeader: p.role === "TL",
      email: p.email !== undefined ? p.email : r?.email ?? null, phone: p.phone !== undefined ? p.phone : r?.phone ?? null,
      status: p.current === false ? "former" as const : p.current === true ? "current" as const : (r?.status ?? "current"),
      startOn: p.startedOn !== undefined ? p.startedOn : r?.startOn ?? null, endOn: p.endedOn !== undefined ? p.endedOn : r?.endOn ?? null,
    };
    return r ? { ...r, ...fromFg, role: r.role ?? (p.role ? ROLE_LABEL[p.role] ?? p.role : null), fgError: null }
      : { id: `fg:${p.personId}`, ...fromFg, role: p.role ? ROLE_LABEL[p.role] ?? p.role : null, hours: null, payrollLink: null, notes: null };
  });
  const listed = new Set(fg.map((p) => p.personId));
  for (const r of rows) if (!r.fgPersonId || !listed.has(r.fgPersonId)) out.push({ ...r, inFieldGuide: false });
  return out.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "current" ? -1 : 1));
}

const splitName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length <= 1 ? { firstName: parts[0] ?? "", lastName: "" } : { firstName: parts.slice(0, -1).join(" "), lastName: parts.at(-1)! };
};
const category = (v: unknown): Category | undefined => {
  if (v == null || v === "") return undefined;
  if (!CATEGORIES.includes(v as Category)) throw new StaffError(400, "Choose Classroom staff, Fellow or Other.");
  return v as Category;
};
const why = (e: unknown) => (e instanceof FieldGuideError ? e.message : "Field Guide couldn't be reached").slice(0, 500);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

/** Send a row that isn't in Field Guide yet: create the person and their school role, then tie the row to them. */
async function sendRow(p: Person, schoolKey: string, fgId: string, row: any): Promise<boolean> {
  try {
    const r = await fieldGuide<FgStaff & { roleId: string }>("POST", `/schools/${fgId}/team`, {
      actingFor: p.email, idempotencyKey: `staff-member:${row.id}`,
      body: { person: { ...splitName(row.name), ...(row.email ? { email: row.email } : {}), ...(row.phone ? { phone: row.phone } : {}) },
        role: row.category ?? "Classroom Staff", ...(row.startOn ? { startedOn: row.startOn } : {}) },
    });
    await asUser(p.userId, async (q) => {
      // the same person may already have the school's own row (a second row for them merges into it)
      const [dup] = await q<{ id: string }>("SELECT id FROM staff_members WHERE school_key = $1 AND fg_person_id = $2 AND id <> $3", [schoolKey, r.personId, row.id]);
      if (dup) await q("DELETE FROM staff_members WHERE id = $1", [row.id]);
      else await q("UPDATE staff_members SET fg_person_id = $2, fg_role_id = $3, fg_error = NULL, updated_at = now() WHERE id = $1", [row.id, r.personId, r.roleId]);
    });
    return true;
  } catch (e) {
    await asUser(p.userId, (q) => q("UPDATE staff_members SET fg_error = $2 WHERE id = $1", [row.id, why(e)]));
    return false;
  }
}

export async function listStaff(p: Person, schoolKey: string, { syncPending = true } = {}) {
  const read = () => asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const rows = await q(`SELECT ${MEMBER} FROM staff_members WHERE school_key = $1 ORDER BY name LIMIT 500`, [schoolKey]);
    const s = await settingsRow(q, schoolKey);
    return { rows, payroll: s.payroll };
  });
  let local = await read();
  let fg = await fieldGuideStaff(p, schoolKey);
  // A teacher leader's visit sends current staff added here that aren't in Field Guide yet (older rows, or a failed send).
  const waiting = syncPending && fg.full && fg.fgId ? local.rows.filter((r: any) => !r.fgPersonId && r.status === "current").slice(0, 10) : [];
  if (waiting.length) {
    let sent = 0;
    for (const r of waiting) if (await sendRow(p, schoolKey, fg.fgId!, r)) sent++;
    local = await read();
    if (sent) fg = await fieldGuideStaff(p, schoolKey);
  }
  return {
    fieldGuide: { connected: fg.connected, linked: fg.linked, error: !!fg.error, full: fg.full },
    staff: mergeStaff(fg.people, local.rows), payrollHome: payrollHome(local.payroll), categories: CATEGORIES,
  };
}

function memberFields(b: any) {
  const status = b.status == null ? undefined : String(b.status);
  if (status !== undefined && !["current", "former"].includes(status)) throw new StaffError(400, "Current or former?");
  const link = text(b.payrollLink, 1000);
  if (link && /^\w+:/.test(link) && !/^https:\/\//.test(link)) throw new StaffError(400, "A payroll link needs to start with https://");
  const f: Record<string, unknown> = {
    role: text(b.role, 200), email: email(b.email), phone: text(b.phone, 40), start_on: day(b.startOn), end_on: day(b.endOn),
    hours: text(b.hours, 100), payroll_link: link, notes: text(b.notes, 10000),
  };
  const c = category(b.category);
  if (c) f.category = c;
  if (status) f.status = status;
  if (b.name !== undefined) f.name = text(b.name, 200);
  return f;
}

/** Adds a staff member: in Field Guide (a person with a school role) when the school is there, with the school's own details here. */
export async function addStaff(p: Person, schoolKey: string, b: any) {
  const f = memberFields(b);
  if (!f.name) throw new StaffError(400, "Please give the person's name.");
  const row = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [r] = await q(`INSERT INTO staff_members(school_key, name, role, email, phone, status, start_on, end_on, hours, payroll_link, notes, category)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ${MEMBER}`,
      [schoolKey, f.name, f.role, f.email, f.phone, f.status ?? "current", f.start_on, f.end_on, f.hours, f.payroll_link, f.notes, f.category ?? "Classroom Staff"]);
    return r;
  });
  // Someone who worked here before stays the school's own record: Field Guide isn't given a stint without its dates.
  if (row.status !== "current" || !fieldGuideConfigured()) return row;
  const fgId = await fieldGuideSchool(p.userId, schoolKey);
  if (!fgId) return row;
  await sendRow(p, schoolKey, fgId, row);
  const [after] = await asUser(p.userId, (q) => q(`SELECT ${MEMBER} FROM staff_members WHERE school_key = $1 AND (id = $2 OR fg_person_id = (
      SELECT fg_person_id FROM staff_members WHERE id = $2)) LIMIT 1`, [schoolKey, row.id]));
  return after ?? (await asUser(p.userId, (q) => q(`SELECT ${MEMBER} FROM staff_members WHERE school_key = $1 AND name = $2 ORDER BY updated_at DESC LIMIT 1`, [schoolKey, row.name])))[0];
}

/** One person: a row id, or fg:<Field Guide person id> for someone only Field Guide lists so far. */
export async function getStaff(p: Person, schoolKey: string, id: string) {
  const all = await listStaff(p, schoolKey);
  const person = all.staff.find((s) => s.id === id || (id.startsWith("fg:") && s.fgPersonId === id.slice(3)));
  if (!person) throw new StaffError(404, "No such person on your staff.");
  const shifts = await asUser(p.userId, async (q) => {
    const s = await settingsRow(q, schoolKey);
    const keys = new Set([person.id, person.fgPersonId ? `fg:${person.fgPersonId}` : ""]);
    return Object.entries(s.schedule?.cells ?? {}).filter(([, ids]) => ids.some((x) => keys.has(x))).map(([cell]) => {
      const [classroom, shift, d] = cell.split("|");
      return { classroom, shift: s.schedule?.shifts?.find((x) => x.key === shift)?.label ?? shift, day: d };
    });
  });
  return { person, payrollHome: all.payrollHome, shifts, fieldGuide: all.fieldGuide, categories: CATEGORIES };
}

/**
 * Changes for someone in Field Guide go there: their role, start and end (marking someone former ends their role,
 * today unless an end date is given), and a name or email correction (a name goes to Wildflower's review). Teacher
 * leader roles are Wildflower's to change.
 */
async function toFieldGuide(p: Person, schoolKey: string, fgPersonId: string, f: Record<string, unknown>) {
  const view = await fieldGuideStaff(p, schoolKey);
  if (!view.full) {
    if (view.linked) throw new StaffError(403, "Only the school's teacher leaders can change who works here; Field Guide keeps it.");
    return;
  }
  const now = view.people.find((x) => x.personId === fgPersonId);
  if (!now) return;
  const leaving = f.status === "former" && now.current !== false;
  const change: Record<string, unknown> = {};
  if (f.category && f.category !== now.role) change.role = f.category;
  if (f.start_on && f.start_on !== (now.startedOn ?? null)) change.startedOn = f.start_on;
  const end = leaving ? (f.end_on ?? today()) : f.end_on;
  // an end date is set by leaving or corrected for someone who left; a blank one never reopens a role (status current does)
  if (end && end !== (now.endedOn ?? null) && (leaving || now.current === false)) change.endedOn = end;
  if (f.status === "current" && now.current === false) change.endedOn = null;
  if (Object.keys(change).length) {
    if (now.role === "TL") throw new StaffError(403, "Wildflower records teacher leaders' roles and dates. Ask through Support@ to change them.");
    try { await fieldGuide("PATCH", `/school-roles/${now.roleId}`, { actingFor: p.email, body: change }); }
    catch (e) { throw new StaffError(e instanceof FieldGuideError && e.status < 500 ? 400 : 502, `Field Guide didn't take that: ${why(e)}`); }
  }
  const person: Record<string, unknown> = {};
  const fullName = [now.firstName, now.lastName].filter(Boolean).join(" ");
  if (typeof f.name === "string" && f.name !== now.name && f.name !== fullName) Object.assign(person, splitName(f.name));
  if (typeof f.email === "string" && f.email !== (now.email ?? "").toLowerCase()) person.addEmail = f.email;
  if (Object.keys(person).length) {
    try { await fieldGuide("PATCH", `/people/${fgPersonId}`, { actingFor: p.email, body: person }); }
    catch (e) { throw new StaffError(e instanceof FieldGuideError && e.status < 500 ? 400 : 502, `Field Guide didn't take that: ${why(e)}`); }
  }
}

/** Saves details. For someone only Field Guide lists, this makes the school's own row for them. */
export async function saveStaff(p: Person, schoolKey: string, id: string, b: any) {
  const f = memberFields(b);
  await asUser(p.userId, (q) => mustBeAtSchool(q, schoolKey));
  let fgPersonId: string | null = id.startsWith("fg:") ? id.slice(3) : null;
  if (fgPersonId && !isId(fgPersonId)) throw new StaffError(404, "No such person on your staff.");
  if (!fgPersonId && isId(id)) {
    const [r] = await asUser(p.userId, (q) => q<{ fg: string | null }>("SELECT fg_person_id AS fg FROM staff_members WHERE id = $1 AND school_key = $2", [id, schoolKey]));
    fgPersonId = r?.fg ?? null;
  }
  if (fgPersonId && fieldGuideConfigured()) await toFieldGuide(p, schoolKey, fgPersonId, f);
  return asUser(p.userId, async (q) => {
    if (id.startsWith("fg:")) {
      const name = text(b.name, 200);
      if (!name) throw new StaffError(400, "Please give the person's name.");
      const [r] = await q(`INSERT INTO staff_members(school_key, fg_person_id, name, role, email, phone, status, start_on, end_on, hours, payroll_link, notes, category)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        ON CONFLICT (school_key, fg_person_id) WHERE fg_person_id IS NOT NULL DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role,
          email = EXCLUDED.email, phone = EXCLUDED.phone, status = EXCLUDED.status, start_on = EXCLUDED.start_on, end_on = EXCLUDED.end_on,
          hours = EXCLUDED.hours, payroll_link = EXCLUDED.payroll_link, notes = EXCLUDED.notes, category = coalesce(EXCLUDED.category, staff_members.category), updated_at = now()
        RETURNING ${MEMBER}`, [schoolKey, fgPersonId, name, f.role, f.email, f.phone, f.status ?? "current", f.start_on, f.end_on, f.hours, f.payroll_link, f.notes, f.category ?? null]);
      return r;
    }
    if (!isId(id)) throw new StaffError(404, "No such person on your staff.");
    if (f.name === null) throw new StaffError(400, "Please give the person's name.");
    const sets = Object.keys(f).map((k, i) => `${k} = $${i + 3}`).join(", ");
    const [r] = await q(`UPDATE staff_members SET ${sets}, updated_at = now() WHERE id = $1 AND school_key = $2 RETURNING ${MEMBER}`, [id, schoolKey, ...Object.values(f)]);
    if (!r) throw new StaffError(404, "No such person on your staff.");
    return r;
  });
}

export async function removeStaff(p: Person, schoolKey: string, id: string) {
  if (!isId(id)) throw new StaffError(400, "Only people added here can be removed. Mark Field Guide staff as former instead.");
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const r = await q(`DELETE FROM staff_members WHERE id = $1 AND school_key = $2 AND fg_person_id IS NULL RETURNING id`, [id, schoolKey]);
    if (!r.length) throw new StaffError(404, "No such person, or they are in Field Guide (mark them former instead).");
    return { removed: true };
  });
}

/* ---------- schedule ---------- */

export async function getSchedule(p: Person, schoolKey: string) {
  const staff = await listStaff(p, schoolKey);
  return asUser(p.userId, async (q) => {
    const s = await settingsRow(q, schoolKey);
    return {
      classrooms: await classrooms(q, schoolKey, s.schedule), shifts: s.schedule?.shifts?.length ? s.schedule.shifts : DEFAULT_SHIFTS,
      cells: s.schedule?.cells ?? {}, days: DAYS, staff: staff.staff.filter((x) => x.status === "current").map((x) => ({ id: x.id, name: x.name, role: x.role })),
    };
  });
}

const time = (v: unknown) => { const s = String(v ?? "").trim(); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new StaffError(400, "Use a time like 07:30."); return s; };

export function cleanSchedule(b: any): Schedule {
  const rooms = (Array.isArray(b.classrooms) ? b.classrooms : []).map((x: unknown) => text(x, 80)).filter(Boolean) as string[];
  if (new Set(rooms).size !== rooms.length) throw new StaffError(400, "Two classrooms have the same name.");
  if (rooms.length > 12) throw new StaffError(400, "Up to 12 classrooms.");
  const shifts = (Array.isArray(b.shifts) ? b.shifts : []).slice(0, 8).map((x: any, i: number) => {
    const label = text(x?.label, 60);
    if (!label) throw new StaffError(400, "Each shift needs a name.");
    const key = /^[a-z0-9_-]{1,30}$/.test(String(x?.key ?? "")) ? String(x.key) : `s${i + 1}`;
    return { key, label, start: time(x?.start), end: time(x?.end) };
  });
  if (new Set(shifts.map((s: any) => s.key)).size !== shifts.length) throw new StaffError(400, "Two shifts have the same key.");
  const cells: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(b.cells && typeof b.cells === "object" ? b.cells : {})) {
    const [room, shift, d] = k.split("|");
    if (!rooms.includes(room) || !shifts.some((s: any) => s.key === shift) || !(DAYS as readonly string[]).includes(d)) continue;
    const ids: string[] = (Array.isArray(v) ? v : []).map(String).filter((x: string) => isId(x.replace(/^fg:/, ""))).slice(0, 10);
    if (ids.length) cells[k] = Array.from(new Set(ids));
  }
  return { classrooms: rooms, shifts, cells };
}

export async function saveSchedule(p: Person, schoolKey: string, b: any) {
  const schedule = cleanSchedule(b ?? {});
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    await q(`INSERT INTO staff_settings(school_key, schedule) VALUES ($1, $2)
      ON CONFLICT (school_key) DO UPDATE SET schedule = EXCLUDED.schedule, updated_at = now()`, [schoolKey, JSON.stringify(schedule)]);
    return schedule;
  });
}

/* ---------- hiring ---------- */

const CANDIDATE = `id, name, email, phone, role, stage, source, interview_on::text AS "interviewOn", refs, notes,
  stage_changed_at AS "stageChangedAt", created_at AS "createdAt"`;

function refs(v: unknown) {
  if (!Array.isArray(v)) return [];
  if (v.length > 6) throw new StaffError(400, "Up to six references.");
  return v.map((r: any) => ({
    name: text(r?.name, 200) ?? "", relationship: text(r?.relationship, 100), phone: text(r?.phone, 60),
    done: !!r?.done, notes: text(r?.notes, 2000),
  })).filter((r) => r.name);
}

function candidateFields(b: any) {
  const f: Record<string, unknown> = {};
  if (b.name !== undefined) { f.name = text(b.name, 200); if (!f.name) throw new StaffError(400, "Please give the person's name."); }
  if (b.email !== undefined) f.email = email(b.email);
  if (b.phone !== undefined) f.phone = text(b.phone, 40);
  if (b.role !== undefined) f.role = text(b.role, 200);
  if (b.source !== undefined) f.source = text(b.source, 200);
  if (b.interviewOn !== undefined) f.interview_on = day(b.interviewOn);
  if (b.notes !== undefined) f.notes = text(b.notes, 10000);
  if (b.refs !== undefined) f.refs = JSON.stringify(refs(b.refs));
  if (b.stage !== undefined) {
    if (!(STAGES as readonly string[]).includes(String(b.stage))) throw new StaffError(400, "Unknown hiring step.");
    f.stage = String(b.stage);
  }
  return f;
}

export async function listCandidates(p: Person, schoolKey: string) {
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const candidates = await q(`SELECT ${CANDIDATE} FROM staff_candidates WHERE school_key = $1 ORDER BY stage_changed_at DESC LIMIT 500`, [schoolKey]);
    return { candidates, stages: STAGES.map((k) => ({ key: k, label: STAGE_LABEL[k] })) };
  });
}

export async function addCandidate(p: Person, schoolKey: string, b: any) {
  const f = candidateFields({ ...b, name: b.name ?? "" });
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const cols = ["school_key", ...Object.keys(f)];
    const [r] = await q(`INSERT INTO staff_candidates(${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING ${CANDIDATE}`,
      [schoolKey, ...Object.values(f)]);
    return r;
  });
}

/** Changes a candidate. Moving one to Hired also adds them to the staff list, once. */
export async function saveCandidate(p: Person, schoolKey: string, id: string, b: any) {
  if (!isId(id)) throw new StaffError(404, "No such candidate.");
  const f = candidateFields(b);
  if (!Object.keys(f).length) throw new StaffError(400, "Nothing to change.");
  const done = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [before] = await q<{ stage: string }>("SELECT stage FROM staff_candidates WHERE id = $1 AND school_key = $2", [id, schoolKey]);
    if (!before) throw new StaffError(404, "No such candidate.");
    const moved = f.stage && f.stage !== before.stage;
    const sets = Object.keys(f).map((k, i) => `${k} = $${i + 3}`).concat(moved ? ["stage_changed_at = now()"] : []).join(", ");
    const [r] = await q<any>(`UPDATE staff_candidates SET ${sets}, updated_at = now() WHERE id = $1 AND school_key = $2 RETURNING ${CANDIDATE}`, [id, schoolKey, ...Object.values(f)]);
    const [dup] = moved && f.stage === "hired"
      ? await q("SELECT id FROM staff_members WHERE school_key = $1 AND lower(name) = lower($2) AND status = 'current'", [schoolKey, r.name]) : [true];
    return { candidate: r, hire: !dup };
  });
  // Hired: they join the staff, in Field Guide too (outside the candidate's own save, which is done).
  const hired = done.hire ? await addStaff(p, schoolKey, { name: done.candidate.name, role: done.candidate.role, email: done.candidate.email, phone: done.candidate.phone, notes: "Added from Hiring." }) : null;
  return { candidate: done.candidate, hired };
}

export async function removeCandidate(p: Person, schoolKey: string, id: string) {
  if (!isId(id)) throw new StaffError(404, "No such candidate.");
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const r = await q("DELETE FROM staff_candidates WHERE id = $1 AND school_key = $2 RETURNING id", [id, schoolKey]);
    if (!r.length) throw new StaffError(404, "No such candidate.");
    return { removed: true };
  });
}
