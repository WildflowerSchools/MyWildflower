// The facilities toolkit's operations. Claude's tools (../mcp/tools.ts) and the web app's routes
// (./routes.ts) both call these, so a school sees and changes the same thing on either surface.
//
// Every function takes the signed-in person's user id and runs through asUser(): Postgres decides
// what they can see and change (row-level security in ../sql/001_platform.sql). Project access is
// separate from school access. Only current school members also see Planning.

import { asUser, type Q } from "../db";
import { isPlanningField, withPlanning, type PlanningSummary } from "@shared/facilities/planning";
import { schoolFacts } from "./planning";
import { computeAll, type Computed } from "@shared/facilities/calc";
import { applyChanges, ChangeError, normalizeState, removeRow, type Change } from "@shared/facilities/changes";
import { blankState, sampleState, type FacilitiesState } from "@shared/facilities/model";

export type Source = "web" | "claude";
export type Role = "owner" | "editor" | "viewer" | "staff";

export class FacilitiesError extends Error {
  constructor(message: string, public status: 400 | 403 | 404 | 409 | 410 | 503 = 400, public extra: Record<string, unknown> = {}) { super(message); }
}

export interface FacilitySchool { schoolKey: string; schoolName: string }
export interface ProjectSummary {
  linked: boolean; schoolKey: string | null; sample: boolean;
  id: string; name: string; role: Role; version: number; shareWithWildflower: boolean;
  schoolName: string; updatedAt: string; archived: boolean;
}
export interface Project extends ProjectSummary {
  linkedPropertyIds: string[];
  state: FacilitiesState;
  computed: Computed;
  planning: PlanningSummary | null;
  members: { email: string; role: Exclude<Role, "staff"> }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const today = () => new Date().toISOString().slice(0, 10);

function checkId(id: string) {
  if (!UUID.test(id)) throw new FacilitiesError("No facilities project with that id.", 404);
}

/** Turn database refusals into messages a person can act on. */
function dbMessage(e: any): never {
  const m = String(e?.message ?? e);
  if (e instanceof FacilitiesError || e instanceof ChangeError) throw e;
  if (/Review the shared address/.test(m)) throw new FacilitiesError("Review the shared address in Our search before changing it.", 409);
  if (/row-level security|permission denied/i.test(m)) throw new FacilitiesError("You don't have permission to do that on this project.", 403);
  if (/only an owner|at least one owner|cannot change/i.test(m)) throw new FacilitiesError(m.replace(/^error:\s*/i, ""), 403);
  if (/facilities_projects_name_check/.test(m)) throw new FacilitiesError("A project name needs 1 to 200 characters.");
  if (/facilities_members_email_check/.test(m)) throw new FacilitiesError("That isn't an email address.");
  throw e;
}

async function wrap<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  try { return await asUser(userId, fn); } catch (e) { dbMessage(e); }
}

// Use the same active relationship as Staff. Neither a project invite, global
// support access, a board seat nor a matching school name creates a link.
function schoolsFor(q: Q) {
  return q<FacilitySchool>(`SELECT school_key AS "schoolKey", max(school_name) AS "schoolName"
    FROM wf_my_menu_schools()
    WHERE school_key IN (SELECT wf_my_school_keys()) AND wf_plan_school_ok(school_key)
    GROUP BY school_key ORDER BY max(school_name), school_key`);
}
export function listSchools(userId: string) {
  return wrap(userId, schoolsFor);
}

async function verifiedSchool(q: Q, key: unknown) {
  if (typeof key !== "string" || !key.trim() || key.length > 100) throw new FacilitiesError("Choose a school from your current schools.");
  const school = (await schoolsFor(q)).find(s => s.schoolKey === key);
  if (!school) throw new FacilitiesError("You must be a current member of this school to link a project.", 403);
  return school;
}

const summaryOf = (r: any, school?: FacilitySchool): ProjectSummary => ({
  linked: !!r.school_key, schoolKey: school?.schoolKey ?? null, sample: r.sample,
  id: r.id, name: r.name, role: r.role, version: r.version, shareWithWildflower: r.share_with_wildflower,
  schoolName: r.school_key ? school?.schoolName ?? "" : r.state?.prework1?.schoolName ?? "", updatedAt: new Date(r.updated_at).toISOString(), archived: !!r.archived_at,
});

export async function logEvent(q: Q, userId: string, projectId: string, source: Source, action: string, detail: Record<string, unknown> = {}) {
  await q("INSERT INTO facilities_events(project_id, user_id, source, action, detail) VALUES ($1, $2, $3, $4, $5)", [projectId, userId, source, action, JSON.stringify(detail)]);
}

// Practice projects have always been identified by their creation event.
// An editable name or altered sample answers cannot change that identity.
const PROJECT_QUERY = `SELECT id, name, state, school_key, fg_search_school_id, fg_window_id, fg_site_links, version, share_with_wildflower, updated_at, archived_at,
     wf_facilities_role(id) AS role,
     EXISTS (SELECT FROM facilities_events e WHERE e.project_id = p.id
             AND e.action = 'created' AND e.detail->>'sample' = 'true') AS sample
   FROM facilities_projects p`;

export async function loadRow(q: Q, id: string, forUpdate = false) {
  checkId(id);
  const sql = PROJECT_QUERY + " WHERE id = $1";
  const [r] = await q(sql, [id]);
  if (!r?.role) throw new FacilitiesError("No facilities project with that id that you can see.", 404);
  // FOR UPDATE is subject to the update policy, so lock only when this person may edit; others get a clear message later.
  if (forUpdate && (r.role === "owner" || r.role === "editor")) {
    const [locked] = await q(sql + " FOR UPDATE", [id]);
    if (!locked) throw new FacilitiesError("You no longer have permission to edit this project.", 403);
    return locked;
  }
  return r;
}

// ---------- reading ----------

export function listProjects(userId: string, opts: { includeArchived?: boolean } = {}): Promise<ProjectSummary[]> {
  return wrap(userId, async (q) => {
    const rows = await q(`${PROJECT_QUERY} WHERE wf_facilities_role(id) IS NOT NULL ${opts.includeArchived ? "" : "AND archived_at IS NULL"} ORDER BY updated_at DESC LIMIT 200`);
    const schools = rows.some(r => r.school_key) ? await schoolsFor(q) : [];
    return rows.map(r => summaryOf(r, schools.find(s => s.schoolKey === r.school_key)));
  });
}

// A school link must never resolve through a project name or the first row
// of the global project list. Filter before limiting, with the same RLS and
// creation-event check as the directory. Prefer work the teacher can edit.
async function activeSearch(q: Q, schoolKey: string) {
  const [row] = await q(`SELECT * FROM (${PROJECT_QUERY}
      WHERE school_key = $1 AND archived_at IS NULL) visible
    WHERE role IS NOT NULL AND NOT sample
    ORDER BY CASE WHEN role IN ('owner','editor') THEN 0 WHEN role = 'viewer' THEN 1 ELSE 2 END,
      updated_at DESC, id
    LIMIT 1`, [schoolKey]);
  return row;
}

export function schoolWorkspace(userId: string, schoolKey: string) {
  return wrap(userId, async q => {
    const school = await verifiedSchool(q, schoolKey);
    const row = await activeSearch(q, schoolKey);
    return {
      school,
      project: row ? summaryOf(row, school) : null,
      planning: row ? null : await schoolFacts(q, schoolKey, userId),
    };
  });
}

// Reading Getting started never creates a search. When someone chooses to
// start, recheck inside the lock so a retry or second tab reopens that search.
export function startSchoolSearch(userId: string, schoolKey: string) {
  return wrap(userId, async q => {
    const school = await verifiedSchool(q, schoolKey);
    await q("SELECT pg_advisory_xact_lock(hashtext('facilities:entry'), hashtext($1))", [schoolKey]);
    const row = await activeSearch(q, schoolKey);
    if (row) return projectFor(q, userId, row);
    return insertProject(q, userId, school.schoolName, school.schoolKey, blankState(), false, "web");
  });
}

// This is a response projection only. Writes below always start from the stored
// state, so no private Planning values are copied to project JSON or history.
async function projectFor(q: Q, userId: string, r: any): Promise<Project> {
  const school = r.school_key ? (await schoolsFor(q)).find(s => s.schoolKey === r.school_key) : undefined;
  const planning = school ? await schoolFacts(q, school.schoolKey, userId) : null;
  const members = await q<Project["members"][number]>("SELECT email, role FROM facilities_members WHERE project_id = $1 ORDER BY role, email", [r.id]);
  const raw = normalizeState(r.state);
  const state = r.school_key ? withPlanning(raw, planning) : raw;
  if (r.school_key && !school) {
    state.prework1.roles = [];
    for (const marks of [state.ai.filled, state.ai.confirmed]) {
      for (const path of Object.keys(marks)) if (assignment(path)) delete marks[path];
    }
  }
  return { ...summaryOf(r, school), linkedPropertyIds: Object.keys(r.fg_site_links ?? {}), planning, state, computed: computeAll(state, today()), members };
}

export function getProject(userId: string, id: string): Promise<Project> {
  return wrap(userId, async (q) => projectFor(q, userId, await loadRow(q, id)));
}

const assignment = (path: string) => /^prework1[./]roles([./]|$)/.test(path);
function schoolManaged(path: string) {
  const field = path.replace(/^ai\.(filled|confirmed)\./, "");
  return isPlanningField(field) || assignment(field);
}

export function checkProjectChanges(linked: boolean, changes: Change[]) {
  if (!linked || !Array.isArray(changes)) return;
  for (const change of changes) {
    if (typeof change?.path === "string" && schoolManaged(change.path)) {
      throw new FacilitiesError(change.path.startsWith("prework1.roles") ? "Change school assignments in Staff." : "Change school facts in Planning.");
    }
  }
}

export function history(userId: string, id: string, limit = 50) {
  return wrap(userId, async (q) => {
    const project = await loadRow(q, id);
    const rows = await q("SELECT id, at, who, source, action, detail FROM wf_facilities_history($1, $2)", [id, limit]);
    if (project.school_key && !(await schoolsFor(q)).some(s => s.schoolKey === project.school_key)) {
      // Keep the audit trail, but omit prior manual school answers and names.
      for (const { detail } of rows) {
        if (Array.isArray(detail?.changes)) detail.changes = detail.changes.filter((c: Change) => typeof c?.path === "string" && !schoolManaged(c.path));
      }
    }
    return rows.map((r: any) => ({ at: new Date(r.at).toISOString(), who: r.who, source: r.source, action: r.action, detail: r.detail }));
  });
}

// ---------- changing ----------

export function createProject(userId: string, p: { name: string; sample?: boolean; schoolName?: string; schoolKey?: string }, source: Source): Promise<Project> {
  return wrap(userId, async (q) => {
    if (p.sample && p.schoolKey != null) throw new FacilitiesError("Practice projects stay separate from schools.");
    const school = p.schoolKey != null ? await verifiedSchool(q, p.schoolKey) : null;
    const state = p.sample ? sampleState() : blankState();
    if (!school && p.schoolName) state.prework1.schoolName = p.schoolName.slice(0, 200);
    const name = (p.name || (!school && p.schoolName) || (p.sample ? "Sample Montessori (practice)" : "")).trim();
    if (!name) throw new FacilitiesError("Give the project a name, such as your school's name.");
    return insertProject(q, userId, name, school?.schoolKey ?? null, state, !!p.sample, source);
  });
}

async function insertProject(q: Q, userId: string, name: string, schoolKey: string | null, state: FacilitiesState, sample: boolean, source: Source) {
  const [r] = await q("INSERT INTO facilities_projects(name, state, created_by, school_key) VALUES ($1, $2, wf_me(), $3) RETURNING id", [name, JSON.stringify(state), schoolKey]);
  await logEvent(q, userId, r.id, source, "created", { sample });
  return projectFor(q, userId, await loadRow(q, r.id));
}

export function linkSchool(userId: string, id: string, schoolKey: string, expectedVersion: number | null, source: Source): Promise<Project> {
  return wrap(userId, async (q) => {
    const r = await loadRow(q, id, true);
    if (r.role !== "owner") throw new FacilitiesError("Only an owner can link a project to a school.", 403);
    if (r.archived_at) throw new FacilitiesError("Restore this project before linking it.", 409);
    if (r.sample) throw new FacilitiesError("Practice projects stay separate from schools.");
    const school = await verifiedSchool(q, schoolKey);
    if (r.school_key === school.schoolKey) return projectFor(q, userId, r);
    if (r.school_key) throw new FacilitiesError("This project already belongs to a different school.", 409);
    if (expectedVersion !== r.version) throw new FacilitiesError("Reload the project before linking it to a school.", 409, { currentVersion: r.version });
    await q("UPDATE facilities_projects SET school_key = $2 WHERE id = $1", [id, school.schoolKey]);
    await logEvent(q, userId, id, source, "linked school");
    return projectFor(q, userId, await loadRow(q, id));
  });
}

/**
 * Apply field changes. expectedVersion guards against two people (or a person and Claude) overwriting
 * each other: if someone else saved first, nothing is written and the caller gets the current version.
 */
export function updateProject(userId: string, id: string, changes: Change[], expectedVersion: number | null, source: Source): Promise<Project> {
  return wrap(userId, async (q) => {
    const r = await loadRow(q, id, true);
    if (r.role !== "owner" && r.role !== "editor") throw new FacilitiesError(r.role === "staff" ? "Wildflower staff can see this project but not change it." : "You can view this project but not change it. Ask an owner to make you an editor.", 403);
    if (r.archived_at) throw new FacilitiesError("This project is archived. Restore it before changing it.", 409);
    if (expectedVersion !== null && expectedVersion !== r.version) {
      throw new FacilitiesError(`Someone else saved this project since you last read it (you had version ${expectedVersion}, it is now ${r.version}). Read it again and reapply your change.`, 409, { currentVersion: r.version });
    }
    checkProjectChanges(!!r.school_key, changes);
    const state = applyChanges(normalizeState(r.state), changes);
    const [u] = await q("UPDATE facilities_projects SET state = $2 WHERE id = $1 RETURNING version, updated_at", [id, JSON.stringify(state)]);
    await logEvent(q, userId, id, source, "edited", {
      changes: changes.slice(0, 100).map((c) => ({ path: c.path, value: typeof c.value === "string" && c.value.length > 200 ? c.value.slice(0, 200) + "…" : c.value })),
      ...(changes.length > 100 ? { more: changes.length - 100 } : {}),
    });
    return projectFor(q, userId, { ...r, state, version: u.version, updated_at: u.updated_at });
  });
}

export function removeProjectRow(userId: string, id: string, list: string, index: number, expectedVersion: number | null, source: Source) {
  return wrap(userId, async (q) => {
    const r = await loadRow(q, id, true);
    if (r.role !== "owner" && r.role !== "editor") throw new FacilitiesError("You can view this project but not change it.", 403);
    if (expectedVersion !== null && expectedVersion !== r.version) throw new FacilitiesError(`Someone else saved this project since you last read it (now version ${r.version}).`, 409, { currentVersion: r.version });
    if (r.archived_at) throw new FacilitiesError("This project is archived. Restore it before changing it.", 409);
    checkProjectChanges(!!r.school_key, [{ path: list, value: null }]);
    const state = removeRow(normalizeState(r.state), list, index);
    const [u] = await q("UPDATE facilities_projects SET state = $2 WHERE id = $1 RETURNING version", [id, JSON.stringify(state)]);
    if (!u) throw new FacilitiesError("You can view this project but not change it.", 403);
    await logEvent(q, userId, id, source, "removed row", { list, index });
    return { version: u.version as number };
  });
}

export function renameProject(userId: string, id: string, name: string, source: Source) {
  return wrap(userId, async (q) => {
    await loadRow(q, id);
    const [u] = await q("UPDATE facilities_projects SET name = $2 WHERE id = $1 RETURNING version", [id, name.trim()]);
    if (!u) throw new FacilitiesError("Only owners and editors can rename a project.", 403);
    await logEvent(q, userId, id, source, "renamed", { name: name.trim() });
    return { version: u.version as number };
  });
}

export function setArchived(userId: string, id: string, archived: boolean, source: Source) {
  return wrap(userId, async (q) => {
    const r = await loadRow(q, id);
    if (r.role !== "owner") throw new FacilitiesError("Only an owner can archive or restore a project.", 403);
    await q(`UPDATE facilities_projects SET archived_at = ${archived ? "now()" : "NULL"} WHERE id = $1`, [id]);
    await logEvent(q, userId, id, source, archived ? "archived" : "restored");
    return { archived };
  });
}

export function setWildflowerSharing(userId: string, id: string, share: boolean, source: Source) {
  return wrap(userId, async (q) => {
    await loadRow(q, id);
    const [u] = await q("UPDATE facilities_projects SET share_with_wildflower = $2 WHERE id = $1 RETURNING version", [id, share]);
    if (!u) throw new FacilitiesError("Only an owner can change sharing with Wildflower.", 403);
    await logEvent(q, userId, id, source, share ? "shared with Wildflower" : "stopped sharing with Wildflower");
    return { shareWithWildflower: share };
  });
}

export function addMember(userId: string, id: string, email: string, role: "owner" | "editor" | "viewer", source: Source) {
  return wrap(userId, async (q) => {
    const e = email.trim().toLowerCase();
    if (!EMAIL.test(e)) throw new FacilitiesError("That isn't an email address.");
    if (!["owner", "editor", "viewer"].includes(role)) throw new FacilitiesError("Role is owner, editor or viewer.");
    const r = await loadRow(q, id);
    if (r.role !== "owner") throw new FacilitiesError("Only an owner can share the project with other people.", 403);
    await q(`INSERT INTO facilities_members(project_id, email, role, added_by) VALUES ($1, $2, $3, wf_me())
             ON CONFLICT (project_id, email) DO UPDATE SET role = EXCLUDED.role`, [id, e, role]);
    await logEvent(q, userId, id, source, "shared", { email: e, role });
    return q<{ email: string; role: string }>("SELECT email, role FROM facilities_members WHERE project_id = $1 ORDER BY role, email", [id]);
  });
}

export function removeMember(userId: string, id: string, email: string, source: Source) {
  return wrap(userId, async (q) => {
    const e = email.trim().toLowerCase();
    const r = await loadRow(q, id);
    if (r.role !== "owner") throw new FacilitiesError("Only an owner can remove people from the project.", 403);
    const members = await q<{ email: string; role: string }>("SELECT email, role FROM facilities_members WHERE project_id = $1", [id]);
    const target = members.find((m) => m.email === e);
    if (!target) throw new FacilitiesError(`${e} isn't on this project.`, 404);
    if (target.role === "owner" && members.filter((m) => m.role === "owner").length === 1) throw new FacilitiesError("A project must keep at least one owner. Make someone else an owner first.", 409);
    // Log first: someone removing themselves can no longer write to the project's history afterwards.
    await logEvent(q, userId, id, source, "unshared", { email: e });
    await q("DELETE FROM facilities_members WHERE project_id = $1 AND email = $2", [id, e]);
    if (!(await q("SELECT wf_facilities_role($1) AS r", [id]))[0]?.r) return [];
    return q<{ email: string; role: string }>("SELECT email, role FROM facilities_members WHERE project_id = $1 ORDER BY role, email", [id]);
  });
}
