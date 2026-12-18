// A search is one accountability of the school's Facility role. Its optional assignments live on
// that accountability (028_roles.sql), so editing a project or restoring a plan cannot change them.
import { DUTIES, responsibilities, type Duty, type FacilityResponsibilities, type StaffPerson } from "../../../shared/facilities/responsibilities";
import { asUser, type Q } from "../db";
import { listStaff, mustBeAtSchool, StaffError, type Person, type StaffRow } from "./service";
import type { Role } from "./roles";
import { ROLE_CATALOG } from "./rolesCatalog";

export type Assignments = Partial<Record<Duty, {
  assignee: StaffPerson | null; revision: number; updatedBy: string; updatedAt: string;
}>>;
type Entry = Role["accountabilities"][number];
type Facility = Pick<Role, "id" | "name" | "accountabilities" | "holder">;
const [text, frequency] = ROLE_CATALOG.find((r) => r.name === "Facility")!.startup![0];
export const searchAccountability = (): Entry => ({ text, frequency, facilitySearch: {} });
export const isFacility = (r: Pick<Role, "name" | "accountabilities">) =>
  r.name.toLowerCase() === "facility" || r.accountabilities.some((a) => a.facilitySearch);
export const searchEntry = (r: Pick<Role, "accountabilities">) =>
  r.accountabilities.find((a) => a.facilitySearch) ?? r.accountabilities.find((a) => a.text === text);

// Editors, including old clients, can send a stale copy of every accountability. Only the
// one-assignment operation can change assignments. Never accept a client's copy of them.
export function keepSearch(before: Facility, cleaned: Entry[], incoming: Entry[]): Entry[] {
  if (!isFacility(before)) return cleaned;
  const old = searchEntry(before);
  const saved = old?.facilitySearch ?? {};
  const marked = incoming.find((a) => a?.facilitySearch);
  const same = old && cleaned.find((a) => a.text === old.text);
  const next = same || (old && marked && cleaned.find((a) => a.text === String(marked.text).trim())) || searchEntry({ accountabilities: cleaned });
  if (next) next.facilitySearch = saved;
  else if (Object.values(saved).some((a) => a.assignee)) {
    throw new StaffError(409, "Clear the search assignments in Staff before removing this responsibility.");
  }
  return cleaned;
}

// A linked Field Guide person can acquire a local Staff row. Recognize either identity on read.
export function facilityView(roles: Facility[], people: StaffRow[], rosterUnavailable: boolean): FacilityResponsibilities {
  const [role, duplicate] = roles.filter(isFacility);
  if (duplicate) throw new StaffError(409, "There is more than one Facility role. Review them in Staff first.");
  const search = role && searchEntry(role);
  const current = people.filter((s) => s.status === "current" && (!s.fgPersonId || s.inFieldGuide));
  const staff = current.map((s) => ({ key: s.id, name: s.name }));
  const resolve = (who?: StaffPerson | null): StaffPerson | null => {
    if (!who) return null;
    const i = current.findIndex((s) => s.id === who.key || (s.fgPersonId && who.key === "fg:" + s.fgPersonId));
    return i < 0 ? { ...who, unavailable: true } : staff[i];
  };
  return {
    roleId: role?.id ?? null, holder: resolve(role?.holder), ready: !!search, rosterUnavailable,
    staff: search && !rosterUnavailable ? staff : [],
    items: responsibilities.map((item) => {
      const value = search?.facilitySearch?.[item.key];
      return { ...item, revision: value?.revision ?? 0, assignee: resolve(value?.assignee) };
    }),
  };
}

async function readRoles(q: Q, school: string, lock: boolean) {
  await mustBeAtSchool(q, school);
  return q<Facility>(`SELECT id, name, holder, accountabilities FROM school_roles WHERE school_key = $1
    AND (lower(name) = 'facility' OR accountabilities @> '[{"facilitySearch":{}}]'::jsonb) ${lock ? "FOR UPDATE" : ""}`, [school]);
}

export async function getFacility(p: Person, school: string) {
  const roster = await listStaff(p, school, { syncPending: false });
  return asUser(p.userId, async (q) => facilityView(await readRoles(q, school, false), roster.staff, roster.fieldGuide.error));
}

export async function assignFacility(p: Person, school: string, b: {
  roleId: string; duty: Duty; personKey: string | null; expectedRevision: number;
}) {
  if (!DUTIES.includes(b.duty) || !Number.isSafeInteger(b.expectedRevision) || b.expectedRevision < 0 ||
      (b.personKey !== null && typeof b.personKey !== "string") || typeof b.roleId !== "string") {
    throw new StaffError(400, "Choose a responsibility, its current revision and a staff member or Unassigned.");
  }
  const roster = await listStaff(p, school, { syncPending: false });
  if (roster.fieldGuide.error) throw new StaffError(503, "We couldn't confirm the current staff list. Try again in a moment.");
  return asUser(p.userId, async (q) => {
    const rows = await readRoles(q, school, true);
    const view = facilityView(rows, roster.staff, false);
    const entry = rows[0] && searchEntry(rows[0]);
    if (!entry || b.roleId !== view.roleId) throw new StaffError(409, "The Facility role changed. Check it in Staff first.");
    const revision = entry.facilitySearch?.[b.duty]?.revision ?? 0;
    if (revision !== b.expectedRevision) throw new StaffError(409, "Someone changed this assignment. Check the newer choice before replacing it.");
    const assignee = view.staff.find((s) => s.key === b.personKey) ?? null;
    if (b.personKey !== null && !assignee) throw new StaffError(400, "Choose someone on this school's current staff list.");
    if (assignee && !assignee.key.startsWith("fg:")) {
      const [active] = await q("SELECT 1 FROM staff_members WHERE school_key = $1 AND id = $2 AND status = 'current' FOR SHARE", [school, assignee.key]);
      if (!active) throw new StaffError(409, "The staff list changed. Check it in Staff first.");
    }
    entry.facilitySearch ??= {};
    entry.facilitySearch[b.duty] = { assignee, revision: revision + 1, updatedBy: p.userId, updatedAt: new Date().toISOString() };
    await q("UPDATE school_roles SET accountabilities = $3, updated_at = now() WHERE school_key = $1 AND id = $2",
      [school, view.roleId, JSON.stringify(rows[0].accountabilities)]);
    return facilityView(rows, roster.staff, false);
  });
}
