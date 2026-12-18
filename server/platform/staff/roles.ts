// Roles (Dec 14 2026): how a school's teacher leaders divide the work of running the school, following Wildflower's
// roles and responsibilities practice: start from Wildflower's list of common roles, each person says how much they
// want each role (want it, glad to, want to grow into it, rather not), the team settles one holder per role and the
// people who support them, and writes down how the holder keeps the others involved. The team reviews the whole set
// every year and whenever someone joins or leaves. Tables: sql/028_roles.sql. People are the Staff section's people.

import { asUser, type Q } from "../db";
import { listStaff, StaffError, type Person } from "./service";
import { ROLE_CATALOG, type Frequency } from "./rolesCatalog";
import { facilityView, isFacility, keepSearch, searchAccountability, searchEntry, type Assignments } from "./facility";

export const ROLE_NAMES = ROLE_CATALOG.map((c) => c.name);
export const FREQUENCIES: Frequency[] = ["weekly", "monthly", "quarterly", "annual", "ongoing"];
export const RATINGS = ["want", "glad", "grow", "rather_not"] as const;
export type Rating = (typeof RATINGS)[number];
export const RATING_LABEL: Record<Rating, string> = { want: "Want it", glad: "Glad to", grow: "Want to grow into it", rather_not: "Rather not" };
/** How much each accountability weighs in a person's load: weekly work counts most, yearly work least. */
export const WEIGHT: Record<Frequency, number> = { weekly: 4, ongoing: 2, monthly: 1, quarterly: 0.5, annual: 0.25 };

interface Who { key: string; name: string }
export interface Role {
  id: string; name: string; purpose: string | null; accountabilities: Array<{ text: string; frequency: Frequency; facilitySearch?: Assignments }>;
  holder: Who | null; supporters: Who[]; involve: string | null; heldSince: string | null; notes: string | null;
  prefs: Record<string, Rating>; sort: number; updatedAt?: string;
}

const text = (v: unknown, max: number, what = "That"): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) throw new StaffError(400, `${what} is too long: please keep it under ${max} characters.`);
  return s;
};
const day = (v: unknown): string | null => {
  const s = text(v, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new StaffError(400, "Use a date like 2027-08-15.");
  return s;
};
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const isKey = (v: unknown): v is string => typeof v === "string" && isId(v.replace(/^fg:/, ""));
const today = () => new Date().toISOString().slice(0, 10);

async function mustBeAtSchool(q: Q, schoolKey: string) {
  const ok = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) AS ok", [schoolKey]);
  if (!ok[0]?.ok) throw new StaffError(403, "Only people at this school can see its roles.");
}

const ROLE = `id, name, purpose, accountabilities, holder, supporters, involve, held_since::text AS "heldSince", notes, prefs, sort,
  updated_at AS "updatedAt"`;

/* ---------- pure helpers (tested directly) ---------- */

export function cleanAccountabilities(v: unknown): Role["accountabilities"] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new StaffError(400, "Accountabilities should be a list.");
  if (v.length > 40) throw new StaffError(400, "Up to 40 accountabilities for one role. Could it be two roles?");
  return v.map((a: any) => ({
    text: text(a?.text, 300, "An accountability") ?? "",
    frequency: (FREQUENCIES as string[]).includes(a?.frequency) ? a.frequency : "ongoing",
  })).filter((a) => a.text) as Role["accountabilities"];
}

/** A person picked for a role must be on the school's current staff list; their name comes from that list. */
function person(v: unknown, staff: Map<string, string>): Who | null {
  if (v == null || v === "") return null;
  const key = typeof v === "object" ? (v as any).key : v;
  if (!isKey(key)) throw new StaffError(400, "Choose someone from your staff list.");
  const name = staff.get(key);
  if (!name) throw new StaffError(400, "That person isn't on your current staff list. Add them under Staff first.");
  return { key, name };
}

/** Each person's share of the work: roles held, roles supported, and a load number from the accountabilities' frequencies. */
export function loads(roles: Role[], people: Who[]) {
  return people.map((p) => {
    const held = roles.filter((r) => r.holder?.key === p.key);
    const supporting = roles.filter((r) => r.supporters.some((s) => s.key === p.key));
    const count: Record<Frequency, number> = { weekly: 0, monthly: 0, quarterly: 0, annual: 0, ongoing: 0 };
    let load = 0;
    for (const r of held) for (const a of r.accountabilities) { count[a.frequency]++; load += WEIGHT[a.frequency]; }
    // Supporting is real work too, but less than holding: a quarter of the role's weight.
    for (const r of supporting) for (const a of r.accountabilities) load += WEIGHT[a.frequency] / 4;
    const longHeld = held.filter((r) => r.heldSince && Date.now() - Date.parse(r.heldSince) > 2 * 365 * 864e5).map((r) => r.name);
    return { key: p.key, name: p.name, held: held.map((r) => r.id), supporting: supporting.map((r) => r.id), count, load: Math.round(load * 10) / 10, longHeld };
  });
}

/**
 * Suggests a holder for each role that has none (or for every role, with all). Highest wish first (want, grow, glad);
 * among equal wishes, whoever has the lightest load so far; "rather not" only when nobody else said anything better,
 * and never when someone hasn't rated it at all. Roles are placed heaviest first, so the big ones spread out.
 */
export function suggest(roles: Role[], people: Who[], all = false) {
  if (!people.length) return [];
  const rank: Record<string, number> = { want: 3, grow: 2, glad: 1.5, rather_not: -1 };
  const weight = (r: Role) => r.accountabilities.reduce((t, a) => t + WEIGHT[a.frequency], 0) || 1;
  const load = new Map(people.map((p) => [p.key, 0]));
  for (const r of roles) if (r.holder && !all && load.has(r.holder.key)) load.set(r.holder.key, load.get(r.holder.key)! + weight(r));
  const open = roles.filter((r) => all || !r.holder).sort((a, b) => weight(b) - weight(a) || a.sort - b.sort);
  const out: Array<{ roleId: string; role: string; person: Who; why: string }> = [];
  for (const r of open) {
    const scored = people.map((p) => ({ p, s: rank[r.prefs[p.key] ?? ""] ?? 0 }));
    const best = Math.max(...scored.map((x) => x.s));
    const pick = scored.filter((x) => x.s === best).sort((a, b) => load.get(a.p.key)! - load.get(b.p.key)! || a.p.name.localeCompare(b.p.name))[0];
    load.set(pick.p.key, load.get(pick.p.key)! + weight(r));
    const pref = r.prefs[pick.p.key] as Rating | undefined;
    const tied = scored.filter((x) => x.s === best).length > 1;
    out.push({
      roleId: r.id, role: r.name, person: pick.p,
      why: pref === "rather_not" ? "Nobody wanted it; they have the lightest load. Worth talking through."
        : pref ? `${RATING_LABEL[pref]}${tied ? ", and the lightest load of those who said so" : ""}`
        : tied ? "Nobody has said yet; they have the lightest load" : "Nobody has said yet",
    });
  }
  return out;
}

/** Why the roles are due for a review: a year since the last one, or someone joined or left since. */
export function reviewDue(reviewedOn: string | null, staff: Array<{ name: string; status: string; startOn: string | null; endOn: string | null }>, now = new Date()) {
  if (!reviewedOn) return { due: true, reason: "You haven't reviewed your roles here yet." };
  const yearOn = new Date(Date.parse(reviewedOn) + 365 * 864e5);
  if (now >= yearOn) return { due: true, reason: "It's been a year since your last review." };
  const joined = staff.filter((s) => s.status === "current" && s.startOn && s.startOn > reviewedOn).map((s) => s.name);
  const left = staff.filter((s) => s.status === "former" && s.endOn && s.endOn > reviewedOn).map((s) => s.name);
  if (joined.length || left.length) {
    const parts = [joined.length ? `${joined.join(", ")} joined` : "", left.length ? `${left.join(", ")} left` : ""].filter(Boolean);
    return { due: true, reason: `${parts.join(" and ")} since your last review.` };
  }
  return { due: false, reason: `Next review by ${yearOn.toISOString().slice(0, 10)}, or sooner if someone joins or leaves.` };
}

/** Teacher leaders first: when nobody has chosen who divides the roles, the staff whose role says teacher leader. */
export function defaultPeople(staff: Array<{ id: string; name: string; role: string | null; status: string }>): Who[] {
  const current = staff.filter((s) => s.status === "current");
  const tls = current.filter((s) => /teacher[\s-]*leader|\bTL\b|head of school/i.test(s.role ?? ""));
  return tls.map((s) => ({ key: s.id, name: s.name }));
}

/* ---------- reading ---------- */

async function context(p: Person, schoolKey: string) {
  const all = await listStaff(p, schoolKey, { syncPending: false }); // checks the person is at the school
  const current = all.staff.filter((s) => s.status === "current");
  return { all, current, byKey: new Map(current.map((s) => [s.id, s.name])) };
}

export async function getRoles(p: Person, schoolKey: string) {
  const { all, current } = await context(p, schoolKey);
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const roles = await q<Role>(`SELECT ${ROLE} FROM school_roles WHERE school_key = $1 ORDER BY sort, name LIMIT 200`, [schoolKey]);
    const [st] = await q<{ people: Who[]; reviewedOn: string | null; reviewNotes: string | null }>(
      `SELECT people, reviewed_on::text AS "reviewedOn", review_notes AS "reviewNotes" FROM school_roles_settings WHERE school_key = $1`, [schoolKey]);
    const chosen = st?.people?.length ? st.people : defaultPeople(all.staff);
    // Names follow the staff list; someone who has left stays listed until the team changes who divides the roles.
    const names = new Map(current.map((s) => [s.id, s.name]));
    const people = chosen.map((x) => ({ ...x, name: names.get(x.key) ?? x.name, left: !names.has(x.key) }));
    const have = new Set(roles.map((r) => r.name.toLowerCase()));
    const facilities = roles.filter(isFacility);
    if (facilities.length) have.add("facility");
    return {
      // Keep the general role editor usable if a legacy school has ambiguous duplicate roles.
      facility: facilities.length > 1 ? null : facilityView(facilities, all.staff, all.fieldGuide.error),
      roles, people, peopleChosen: !!st?.people?.length,
      staff: current.map((s) => ({ key: s.id, name: s.name, role: s.role })),
      loads: loads(roles, people),
      review: { reviewedOn: st?.reviewedOn ?? null, notes: st?.reviewNotes ?? null, ...reviewDue(st?.reviewedOn ?? null, all.staff) },
      catalog: ROLE_CATALOG.map((c) => ({ name: c.name, purpose: c.purpose, count: c.accountabilities.length, added: have.has(c.name.toLowerCase()) })),
      frequencies: FREQUENCIES, ratings: RATINGS.map((k) => ({ key: k, label: RATING_LABEL[k] })),
      fieldGuide: all.fieldGuide,
    };
  });
}

/* ---------- changing ---------- */

/** Adds roles from Wildflower's list by name (startup tasks too, for a school still opening), or one role of the school's own. */
export async function addRoles(p: Person, schoolKey: string, b: any) {
  const { byKey } = await context(p, schoolKey);
  const out = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    // The schema predates unique role names. Serialize imports and renames per school.
    await q("SELECT pg_advisory_xact_lock(hashtext('school_roles'), hashtext($1))", [schoolKey]);
    const rows = await q<Pick<Role, "id" | "name" | "accountabilities" | "sort">>(
      "SELECT id, name, accountabilities, sort FROM school_roles WHERE school_key = $1 FOR UPDATE", [schoolKey]);
    const existing = new Set(rows.map((r) => r.name.toLowerCase()));
    const facilities = rows.filter(isFacility);
    if (facilities.length) existing.add("facility");
    const n = rows.length;
    let sort = n ? Math.max(...rows.map((r) => r.sort)) : 0;
    if (Array.isArray(b.fromCatalog)) {
      const picked = ROLE_CATALOG.filter((c) => b.fromCatalog.includes(c.name) && !existing.has(c.name.toLowerCase()));
      if (n + picked.length > 200) throw new StaffError(400, "Up to 200 roles.");
      const added: Role[] = [];
      if (b.startup === true && b.fromCatalog.includes("Facility") && facilities.length) {
        if (facilities.length > 1) throw new StaffError(409, "Review the duplicate Facility roles in Staff first.");
        const role = facilities[0];
        if (!searchEntry(role)) {
          if (role.accountabilities.length >= 40) throw new StaffError(400, "Make space for the search in the Facility role first.");
          await q("UPDATE school_roles SET accountabilities = $3, updated_at = now() WHERE school_key = $1 AND id = $2",
            [schoolKey, role.id, JSON.stringify([searchAccountability(), ...role.accountabilities])]);
        }
      }
      for (const c of picked) {
        const acc: Role["accountabilities"] = [...(b.startup ? c.startup ?? [] : []), ...c.accountabilities].map(([t, f]) => ({ text: t, frequency: f }));
        if (c.name === "Facility" && b.startup) acc[0] = searchAccountability();
        const [r] = await q<Role>(`INSERT INTO school_roles(school_key, name, purpose, accountabilities, sort) VALUES ($1, $2, $3, $4, $5) RETURNING ${ROLE}`,
          [schoolKey, c.name, c.purpose, JSON.stringify(acc), (sort += 10)]);
        added.push(r);
      }
      return { added };
    }
    const name = text(b.name, 120, "The role's name");
    if (!name) throw new StaffError(400, "Please give the role a name.");
    if (existing.has(name.toLowerCase())) throw new StaffError(400, "You already have a role with that name.");
    if (n >= 200) throw new StaffError(400, "Up to 200 roles.");
    const holder = person(b.holder, byKey);
    const [r] = await q<Role>(`INSERT INTO school_roles(school_key, name, purpose, accountabilities, holder, held_since, sort)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${ROLE}`,
      [schoolKey, name, text(b.purpose, 1000, "The purpose"), JSON.stringify(cleanAccountabilities(b.accountabilities)),
        holder ? JSON.stringify(holder) : null, holder ? day(b.heldSince) ?? today() : null, sort + 10]);
    return { added: [r] };
  });
  // The rest of a new role of the school's own (supporters, how they stay involved, notes) saves like an edit.
  const rest = Object.fromEntries(["supporters", "involve", "notes"].filter((k) => b[k] !== undefined && !Array.isArray(b.fromCatalog)).map((k) => [k, b[k]]));
  if (Object.keys(rest).length) out.added[0] = await saveRole(p, schoolKey, out.added[0].id, rest);
  return out;
}

/** Saves a role. Changing the holder restarts "held since" at today unless a date comes with it. */
export async function saveRole(p: Person, schoolKey: string, id: string, b: any) {
  if (!isId(id)) throw new StaffError(404, "No such role.");
  const { byKey } = await context(p, schoolKey);
  const f: Record<string, unknown> = {};
  if (b.name !== undefined) { f.name = text(b.name, 120, "The role's name"); if (!f.name) throw new StaffError(400, "Please give the role a name."); }
  if (b.purpose !== undefined) f.purpose = text(b.purpose, 1000, "The purpose");
  const cleaned = b.accountabilities !== undefined ? cleanAccountabilities(b.accountabilities) : undefined;
  if (b.involve !== undefined) f.involve = text(b.involve, 2000, "That");
  if (b.notes !== undefined) f.notes = text(b.notes, 5000, "The notes");
  if (b.heldSince !== undefined) f.held_since = day(b.heldSince);
  if (b.sort !== undefined) f.sort = Number.isFinite(Number(b.sort)) ? Math.round(Number(b.sort)) : 0;
  let holder: Who | null | undefined;
  if (b.holder !== undefined) holder = person(b.holder, byKey);
  if (b.supporters !== undefined) {
    if (!Array.isArray(b.supporters) || b.supporters.length > 10) throw new StaffError(400, "Up to 10 supporters.");
    const list = b.supporters.map((x: unknown) => person(x, byKey)).filter(Boolean) as Who[];
    f.supporters = JSON.stringify(list.filter((x, i) => list.findIndex((y) => y.key === x.key) === i));
  }
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    if (f.name) await q("SELECT pg_advisory_xact_lock(hashtext('school_roles'), hashtext($1))", [schoolKey]);
    const [before] = await q<Role>(`SELECT ${ROLE} FROM school_roles WHERE id = $1 AND school_key = $2 FOR UPDATE`, [id, schoolKey]);
    if (!before) throw new StaffError(404, "No such role.");
    if (cleaned) f.accountabilities = JSON.stringify(keepSearch(before, cleaned, b.accountabilities ?? []));
    if (f.name && String(f.name).toLowerCase() !== before.name.toLowerCase()) {
      const [dup] = await q(`SELECT 1 FROM school_roles WHERE school_key = $1 AND id <> $3 AND
        (lower(name) = lower($2) OR (lower($2) = 'facility' AND accountabilities @> '[{"facilitySearch":{}}]'::jsonb))`, [schoolKey, f.name, id]);
      if (dup) throw new StaffError(400, "You already have a role with that name.");
    }
    if (holder !== undefined) {
      f.holder = holder ? JSON.stringify(holder) : null;
      if ((holder?.key ?? null) !== (before.holder?.key ?? null) && b.heldSince === undefined) f.held_since = holder ? today() : null;
    }
    // The holder isn't also their own supporter.
    const hk = holder !== undefined ? holder?.key : before.holder?.key;
    if (hk) {
      const sup: Who[] = f.supporters ? JSON.parse(String(f.supporters)) : before.supporters;
      if (sup.some((s) => s.key === hk)) f.supporters = JSON.stringify(sup.filter((s) => s.key !== hk));
    }
    if (!Object.keys(f).length) return before;
    const sets = Object.keys(f).map((k, i) => `${k} = $${i + 3}`).join(", ");
    const [r] = await q<Role>(`UPDATE school_roles SET ${sets}, updated_at = now() WHERE id = $1 AND school_key = $2 RETURNING ${ROLE}`, [id, schoolKey, ...Object.values(f)]);
    return r;
  });
}

export async function removeRole(p: Person, schoolKey: string, id: string) {
  if (!isId(id)) throw new StaffError(404, "No such role.");
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const r = await q("DELETE FROM school_roles WHERE id = $1 AND school_key = $2 RETURNING id", [id, schoolKey]);
    if (!r.length) throw new StaffError(404, "No such role.");
    return { removed: true };
  });
}

/** One person's wish for one role (one cell at a time, so two people rating at once don't overwrite each other). */
export async function setPref(p: Person, schoolKey: string, id: string, b: any) {
  if (!isId(id)) throw new StaffError(404, "No such role.");
  if (!isKey(b.personKey)) throw new StaffError(400, "Whose answer is this?");
  const rating = b.rating == null || b.rating === "" ? null : String(b.rating);
  if (rating && !(RATINGS as readonly string[]).includes(rating)) throw new StaffError(400, "Choose want it, glad to, want to grow into it, or rather not.");
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const [r] = await q<Role>(rating
      ? `UPDATE school_roles SET prefs = prefs || jsonb_build_object($3::text, $4::text), updated_at = now() WHERE id = $1 AND school_key = $2 RETURNING ${ROLE}`
      : `UPDATE school_roles SET prefs = prefs - $3::text, updated_at = now() WHERE id = $1 AND school_key = $2 RETURNING ${ROLE}`,
      rating ? [id, schoolKey, b.personKey, rating] : [id, schoolKey, b.personKey]);
    if (!r) throw new StaffError(404, "No such role.");
    return r;
  });
}

/** Suggested holders, from everyone's wishes and the load each would carry. Changes nothing. */
export async function suggestHolders(p: Person, schoolKey: string, b: any) {
  const r = await getRoles(p, schoolKey);
  const people = r.people.filter((x) => !x.left);
  if (!people.length) throw new StaffError(400, "Choose who is dividing the roles first.");
  return { suggestions: suggest(r.roles, people, !!b?.all) };
}

/** Sets several holders at once (accepting suggestions). */
export async function assign(p: Person, schoolKey: string, b: any) {
  const list = Array.isArray(b?.assignments) ? b.assignments : null;
  if (!list?.length || list.length > 200) throw new StaffError(400, "Nothing to assign.");
  const out: Role[] = [];
  for (const a of list) out.push(await saveRole(p, schoolKey, String(a?.roleId), { holder: a?.personKey ?? null }));
  return { roles: out };
}

/** Who divides the roles, and marking a review done. */
export async function saveSettings(p: Person, schoolKey: string, b: any) {
  const { byKey } = await context(p, schoolKey);
  const f: Record<string, unknown> = {};
  if (b.people !== undefined) {
    if (!Array.isArray(b.people) || b.people.length > 12) throw new StaffError(400, "Up to 12 people.");
    const list = b.people.map((x: unknown) => person(x, byKey)).filter(Boolean) as Who[];
    f.people = JSON.stringify(list.filter((x, i) => list.findIndex((y) => y.key === x.key) === i));
  }
  if (b.reviewed === true) f.reviewed_on = today();
  else if (b.reviewedOn !== undefined) f.reviewed_on = day(b.reviewedOn);
  if (b.reviewNotes !== undefined) f.review_notes = text(b.reviewNotes, 5000, "The notes");
  if (!Object.keys(f).length) throw new StaffError(400, "Nothing to change.");
  return asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, schoolKey);
    const cols = Object.keys(f);
    await q(`INSERT INTO school_roles_settings(school_key, ${cols.join(", ")}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")})
      ON CONFLICT (school_key) DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}, updated_at = now()`, [schoolKey, ...Object.values(f)]);
    return { saved: true };
  });
}
