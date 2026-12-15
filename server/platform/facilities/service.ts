// The facilities toolkit's operations. Claude's tools (../mcp/tools.ts) and the web app's routes
// (./routes.ts) both call these, so a school sees and changes the same thing on either surface.
//
// Every function takes the signed-in person's user id and runs through asUser(): Postgres decides
// what they can see and change (row-level security in ../sql/001_platform.sql). Nothing here checks
// permissions itself except to give a clearer message after the database has already said no.

import { asUser, type Q } from "../db";
import { computeAll, type Computed } from "@shared/facilities/calc";
import { applyChanges, ChangeError, normalizeState, removeRow, type Change } from "@shared/facilities/changes";
import { blankState, sampleState, type FacilitiesState } from "@shared/facilities/model";

export type Source = "web" | "claude";
export type Role = "owner" | "editor" | "viewer" | "staff";

export class FacilitiesError extends Error {
  constructor(message: string, public status: 400 | 403 | 404 | 409 | 410 = 400, public extra: Record<string, unknown> = {}) { super(message); }
}

export interface ProjectSummary {
  id: string; name: string; role: Role; version: number; shareWithWildflower: boolean;
  schoolName: string; updatedAt: string; archived: boolean;
}
export interface Project extends ProjectSummary {
  state: FacilitiesState;
  computed: Computed;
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
  if (/row-level security|permission denied/i.test(m)) throw new FacilitiesError("You don't have permission to do that on this project.", 403);
  if (/only an owner|at least one owner|cannot change/i.test(m)) throw new FacilitiesError(m.replace(/^error:\s*/i, ""), 403);
  if (/facilities_projects_name_check/.test(m)) throw new FacilitiesError("A project name needs 1 to 200 characters.");
  if (/facilities_members_email_check/.test(m)) throw new FacilitiesError("That isn't an email address.");
  throw e;
}

async function wrap<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  try { return await asUser(userId, fn); } catch (e) { dbMessage(e); }
}

const summaryOf = (r: any): ProjectSummary => ({
  id: r.id, name: r.name, role: r.role, version: r.version, shareWithWildflower: r.share_with_wildflower,
  schoolName: r.state?.prework1?.schoolName ?? "", updatedAt: new Date(r.updated_at).toISOString(), archived: !!r.archived_at,
});

async function logEvent(q: Q, userId: string, projectId: string, source: Source, action: string, detail: Record<string, unknown> = {}) {
  await q("INSERT INTO facilities_events(project_id, user_id, source, action, detail) VALUES ($1, $2, $3, $4, $5)", [projectId, userId, source, action, JSON.stringify(detail)]);
}

async function loadRow(q: Q, id: string, forUpdate = false) {
  checkId(id);
  const sql = `SELECT id, name, state, version, share_with_wildflower, updated_at, archived_at, wf_facilities_role(id) AS role FROM facilities_projects WHERE id = $1`;
  const [r] = await q(sql, [id]);
  if (!r) throw new FacilitiesError("No facilities project with that id that you can see.", 404);
  // FOR UPDATE is subject to the update policy, so lock only when this person may edit; others get a clear message later.
  if (forUpdate && (r.role === "owner" || r.role === "editor")) return (await q(sql + " FOR UPDATE", [id]))[0] ?? r;
  return r;
}

// ---------- reading ----------

export function listProjects(userId: string, opts: { includeArchived?: boolean } = {}): Promise<ProjectSummary[]> {
  return wrap(userId, async (q) => {
    const rows = await q(`SELECT id, name, state, version, share_with_wildflower, updated_at, archived_at, wf_facilities_role(id) AS role
                            FROM facilities_projects ${opts.includeArchived ? "" : "WHERE archived_at IS NULL"} ORDER BY updated_at DESC LIMIT 200`);
    return rows.map(summaryOf);
  });
}

export function getProject(userId: string, id: string): Promise<Project> {
  return wrap(userId, async (q) => {
    const r = await loadRow(q, id);
    const members = await q<{ email: string; role: any }>("SELECT email, role FROM facilities_members WHERE project_id = $1 ORDER BY role, email", [id]);
    const state = normalizeState(r.state);
    return { ...summaryOf(r), state, computed: computeAll(state, today()), members };
  });
}

export function history(userId: string, id: string, limit = 50) {
  return wrap(userId, async (q) => {
    await loadRow(q, id);
    const rows = await q("SELECT id, at, who, source, action, detail FROM wf_facilities_history($1, $2)", [id, limit]);
    return rows.map((r: any) => ({ at: new Date(r.at).toISOString(), who: r.who, source: r.source, action: r.action, detail: r.detail }));
  });
}

// ---------- changing ----------

export function createProject(userId: string, p: { name: string; sample?: boolean; schoolName?: string }, source: Source): Promise<Project> {
  return wrap(userId, async (q) => {
    const state = p.sample ? sampleState() : blankState();
    if (p.schoolName) state.prework1.schoolName = p.schoolName.slice(0, 200);
    const name = (p.name || p.schoolName || (p.sample ? "Sample Montessori (practice)" : "")).trim();
    if (!name) throw new FacilitiesError("Give the project a name, such as your school's name.");
    const [r] = await q("INSERT INTO facilities_projects(name, state, created_by) VALUES ($1, $2, wf_me()) RETURNING id", [name, JSON.stringify(state)]);
    await logEvent(q, userId, r.id, source, "created", { sample: !!p.sample });
    const row = await loadRow(q, r.id);
    const members = await q("SELECT email, role FROM facilities_members WHERE project_id = $1", [r.id]);
    return { ...summaryOf(row), state, computed: computeAll(state, today()), members };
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
    const state = applyChanges(normalizeState(r.state), changes);
    const [u] = await q("UPDATE facilities_projects SET state = $2 WHERE id = $1 RETURNING version, updated_at", [id, JSON.stringify(state)]);
    await logEvent(q, userId, id, source, "edited", {
      changes: changes.slice(0, 100).map((c) => ({ path: c.path, value: typeof c.value === "string" && c.value.length > 200 ? c.value.slice(0, 200) + "…" : c.value })),
      ...(changes.length > 100 ? { more: changes.length - 100 } : {}),
    });
    const members = await q("SELECT email, role FROM facilities_members WHERE project_id = $1 ORDER BY role, email", [id]);
    return { ...summaryOf({ ...r, state, version: u.version, updated_at: u.updated_at }), state, computed: computeAll(state, today()), members };
  });
}

export function removeProjectRow(userId: string, id: string, list: string, index: number, expectedVersion: number | null, source: Source) {
  return wrap(userId, async (q) => {
    const r = await loadRow(q, id, true);
    if (r.role !== "owner" && r.role !== "editor") throw new FacilitiesError("You can view this project but not change it.", 403);
    if (expectedVersion !== null && expectedVersion !== r.version) throw new FacilitiesError(`Someone else saved this project since you last read it (now version ${r.version}).`, 409, { currentVersion: r.version });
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
