// The facilities toolkit's operations. Claude's tools (../mcp/tools.ts) and the web app's routes
// (./routes.ts) both call these, so a school sees and changes the same thing on either surface.
//
// Every function takes the signed-in person's user id and runs through asUser(): Postgres decides
// what they can see and change (row-level security in ../sql/001_platform.sql). Only current Teacher Leaders can
// read search data. Field Guide verifies their school again before returning it.

import { randomUUID } from "node:crypto";
import { asUser, type Q } from "../db";
import { isPlanningField, withPlanning, type PlanningSummary } from "@shared/facilities/planning";
import { schoolFacts } from "./planning";
import { computeAll, type Computed } from "@shared/facilities/calc";
import { applyChanges, ChangeError, normalizeState, removeRow, type Change } from "@shared/facilities/changes";
import { blankState, type FacilitiesState } from "@shared/facilities/model";
import type { SharedSearch } from "@shared/facilities/sharedSearch";
import { propertyId } from "@shared/facilities/property";
import { withZoningRefs } from "@shared/facilities/jurisdiction";
import { fingerprint } from "../confirm";
import { allocateSlots, enterWindow, exchange, snapshot, stale, targetFor, type Target, type Remote } from "./fieldGuideSearch";

import { FacilitiesError } from "./error";
import { storedAnalysis } from "./storedAnalysis";
export { FacilitiesError };
export type Source = "web" | "claude";
export type Role = "owner" | "editor" | "viewer" | "staff";


export interface FacilitySchool { schoolKey: string; schoolName: string }
export interface ProjectSummary {
  linked: boolean; schoolKey: string | null; sample: boolean;
  id: string; name: string; role: Role; version: number; shareWithWildflower: boolean;
  schoolName: string; updatedAt: string; archived: boolean;
}
export interface Project extends ProjectSummary {
  linkedPropertyIds: string[];
  search: SharedSearch;
  state: FacilitiesState;
  computed: Computed;
  planning: PlanningSummary | null;
  members: { email: string; role: Exclude<Role, "staff"> }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Date().toISOString().slice(0, 10);

function checkId(id: string) {
  if (!UUID.test(id)) throw new FacilitiesError("No facilities project with that id.", 404);
}

/** Turn database refusals into messages a person can act on. */
function dbMessage(e: any): never {
  const m = String(e?.message ?? e);
  if (e instanceof FacilitiesError || e instanceof ChangeError) throw e;
  if (/Locations and addresses/.test(m)) throw new FacilitiesError("Edit the listing in Our search.", 409);
  if (/row-level security|permission denied/i.test(m)) throw new FacilitiesError("You don't have permission to do that on this project.", 403);
  if (/only an owner|at least one owner|cannot change/i.test(m)) throw new FacilitiesError(m.replace(/^error:\s*/i, ""), 403);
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
    WHERE school_key IN (SELECT wf_my_school_keys()) AND wf_plan_school_ok(school_key) AND wf_facility_plan_tl(school_key)
    GROUP BY school_key ORDER BY max(school_name), school_key`);
}
export function listSchools(userId: string) {
  return wrap(userId, schoolsFor);
}

async function verifiedSchool(q: Q, key: unknown) {
  if (typeof key !== "string" || !key.trim() || key.length > 100) throw new FacilitiesError("Choose a school from your current schools.");
  const school = (await schoolsFor(q)).find(s => s.schoolKey === key);
  if (!school) throw new FacilitiesError("Choose a school where you are a current Teacher Leader.", 403);
  return school;
}

interface AnalysisRow {
  id: string; state: FacilitiesState; role: Role; school_key: string;
  fg_search_school_id: string; fg_window_id: string; fg_site_links: Record<string, string>;
  version: number; share_with_wildflower: boolean; updated_at: Date; archived_at: Date | null;
}
type HydratedAnalysis = AnalysisRow & { name: string; search: SharedSearch };

const summaryOf = (r: AnalysisRow, school: FacilitySchool): ProjectSummary => ({
  linked: true, schoolKey: school.schoolKey, sample: false,
  id: r.id, name: school.schoolName, role: r.role, version: r.version, shareWithWildflower: r.share_with_wildflower,
  schoolName: school.schoolName, updatedAt: new Date(r.updated_at).toISOString(), archived: !!r.archived_at,
});

export async function logEvent(q: Q, userId: string, projectId: string, source: Source, action: string, detail: Record<string, unknown> = {}) {
  await q("INSERT INTO facilities_events(project_id, user_id, source, action, detail) VALUES ($1, $2, $3, $4, $5)", [projectId, userId, source, action, JSON.stringify(detail)]);
}

// Identify an analysis by the verified school and window, never a name.
const PROJECT_QUERY = `SELECT id, state, school_key, fg_search_school_id, fg_window_id, fg_site_links, version,
    share_with_wildflower, updated_at, archived_at, wf_facilities_role(id) AS role
  FROM facilities_projects WHERE fg_window_id IS NOT NULL AND archived_at IS NULL`;

export async function loadRow(q: Q, id: string, forUpdate = false) {
  checkId(id);
  const sql = PROJECT_QUERY + " AND id = $1";
  const [r] = await q<AnalysisRow>(sql, [id]);
  if (!r?.role) throw new FacilitiesError("No facilities project with that id that you can see.", 404);
  // FOR UPDATE is subject to the update policy, so lock only when this person may edit; others get a clear message later.
  if (forUpdate && (r.role === "owner" || r.role === "editor")) {
    const [locked] = await q<AnalysisRow>(sql + " FOR UPDATE", [id]);
    if (!locked) throw new FacilitiesError("You no longer have permission to edit this project.", 403);
    return locked;
  }
  return r;
}

// Read only the window Field Guide currently returns for the exact school.
async function activeSearch(q: Q, key: string, schoolId: string, windowId: string) {
  const [r] = await q<AnalysisRow>(PROJECT_QUERY + " AND school_key=$1 AND fg_search_school_id=$2 AND fg_window_id=$3", [key, schoolId, windowId]);
  return r?.role ? r : null;
}

export function listProjects(userId: string, _opts: { includeArchived?: boolean } = {}): Promise<ProjectSummary[]> {
  return wrap(userId, async q => {
    const rows = await q<AnalysisRow>(PROJECT_QUERY + " AND wf_facilities_role(id) IN ('owner','editor') ORDER BY updated_at DESC");
    const result: ProjectSummary[] = [];
    const checked = new Set<string>();
    for (const row of rows) {
      if (checked.has(row.school_key)) continue;
      checked.add(row.school_key);
      const target = await targetFor(q, row.school_key);
      const remote = await exchange(target);
      const current = rows.find(r => r.school_key === row.school_key && r.fg_search_school_id === target.school_id && r.fg_window_id === remote.window?.id);
      if (current) result.push(summaryOf(current, {schoolKey: row.school_key, schoolName: target.school_name ?? ""}));
    }
    return result;
  });
}

export function schoolWorkspace(userId: string, schoolKey: string) {
  return wrap(userId, async q => {
    const school = await verifiedSchool(q, schoolKey);
    let row;
    try {
      const target = await targetFor(q, schoolKey);
      const remote = await exchange(target);
      if (remote.window) row = await activeSearch(q, schoolKey, target.school_id, remote.window.id);
    } catch (e) {
      // The school can still see Getting started. Its search panel reports the
      // connection error and offers retry, with no local creation path.
      if (!(e instanceof FacilitiesError) || ![403,409,503].includes(e.status)) throw e;
    }
    return { school, project: row ? summaryOf(row, school) : null, planning: row ? null : await schoolFacts(q, schoolKey, userId) };
  });
}

// Open in Field Guide first. If its response is lost, re-entering discovers
// the existing window before attempting another open. One local analysis per
// window, even when both teachers start it at the same time.
export function startSchoolSearch(userId: string, schoolKey: string, source: Source = "web",
  expectedWindowId?: string | null, expectedSchoolRef?: string) {
  return wrap(userId, async q => {
    const school = await verifiedSchool(q, schoolKey);
    await q("SELECT pg_advisory_xact_lock(hashtext('facilities:entry'), hashtext($1))", [schoolKey]);
    const target = await targetFor(q, schoolKey);
    const remote = await enterWindow(target, expectedWindowId, expectedSchoolRef);
    const windowId = remote.window!.id;
    let row = await activeSearch(q, schoolKey, target.school_id, windowId);
    if (!row) {
      const id = randomUUID(), state = blankState();
      const links = allocateSlots(state, {}, remote);
      await q("SELECT set_config('app.reviewed_facilities_project', $1, true)", [id]);
      await q(`INSERT INTO facilities_projects(id,state,created_by,school_key,fg_search_school_id,fg_window_id,fg_site_links)
        VALUES ($1,$2,wf_me(),$3,$4,$5,$6)`,
        [id, JSON.stringify(storedAnalysis(state)), schoolKey, target.school_id, windowId, JSON.stringify(links)]);
      await logEvent(q, userId, id, source, "created", { windowId });
      row = await loadRow(q, id);
    }
    return projectFor(q, userId, await hydrate(q, row, target, remote));
  });
}

// Reserve a stable foreign ID before a new staff-added space can receive a
// note, document or calculation. This is the only read-time bookkeeping.
// Never copy a name, address, status or staff notes into the analysis.
async function hydrate(q: Q, row: AnalysisRow, target: Target, remote: Remote): Promise<HydratedAnalysis> {
  if (target.school_id !== row.fg_search_school_id || remote.window?.id !== row.fg_window_id) {
    stale("This search is no longer current. Open Facilities from the school menu.");
  }
  const state = normalizeState(row.state);
  const links = allocateSlots(state, row.fg_site_links, remote);
  if (Object.keys(links).length !== Object.keys(row.fg_site_links).length) {
    await q("SELECT set_config('app.reviewed_facilities_project', $1, true)", [row.id]);
    const [saved] = await q(`UPDATE facilities_projects SET fg_site_links=$2
      WHERE id=$1 AND version=$3 RETURNING version, updated_at`, [row.id, JSON.stringify(links), row.version]);
    if (!saved) stale();
    row = { ...row, ...saved, fg_site_links: links };
  }
  const search = snapshot(target, remote, links, true);
  const byId = new Map(remote.candidates.map(c => [c.id, c]));
  state.spaces.forEach((sp, i) => { sp.address = byId.get(links[propertyId(state, i)])?.name ?? ""; });
  return { ...row, name: target.school_name ?? "", state: withZoningRefs(state, search, fingerprint), search };
}

export async function readAnalysis(q: Q, projectId: string, forUpdate = false) {
  const row = await loadRow(q, projectId, forUpdate);
  const target = await targetFor(q, row.school_key);
  if (row.fg_search_school_id !== target.school_id) stale();
  return hydrate(q, row, target, await exchange(target));
}

// Strip the read projection before storing private fields, including on
// autosave, row removal and bulk changes made through the connector.
export function privateState(state: FacilitiesState): FacilitiesState {
  const raw = normalizeState(state);
  raw.spaces.forEach(sp => { sp.address = ""; });
  return raw;
}

async function projectFor(q: Q, userId: string, r: HydratedAnalysis): Promise<Project> {
  const school = await verifiedSchool(q, r.school_key);
  const planning = await schoolFacts(q, school.schoolKey, userId);
  const state = withPlanning(r.state, planning);
  return { ...summaryOf(r, school), search: r.search, linkedPropertyIds: Object.keys(r.search.links),
    planning, state, computed: computeAll(state, today()), members: [] };
}

export function getProject(userId: string, id: string): Promise<Project> {
  return wrap(userId, async q => projectFor(q, userId, await readAnalysis(q, id)));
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
    await readAnalysis(q, id);
    const rows = await q("SELECT id, at, who, source, action, detail FROM wf_facilities_history($1, $2)", [id, limit]);
    return rows.map((r: any) => ({ at: new Date(r.at).toISOString(), who: r.who, source: r.source, action: r.action, detail: r.detail }));
  });
}

// ---------- changing ----------

// Keep explicit refusals for old clients and bookmarked practice links.
export async function createProject(_userId: string, _args: { name: string; sample?: boolean; schoolName?: string; schoolKey?: string }, _source: Source): Promise<Project> {
  throw new FacilitiesError("Open Facilities from your school to start or resume its Field Guide search.", 410);
}
export async function linkSchool(_userId: string, _id: string, _schoolKey: string, _version: number | null, _source: Source): Promise<Project> {
  throw new FacilitiesError("A search stays with its school in Field Guide.", 410);
}

// Reject an address in any form, including a whole row or an AI marker.
// Also refuse writes to empty or withdrawn rows, even from stale tabs.
export function verifyAnalysisChanges(state: FacilitiesState, changes: Change[]) {
  let selected = state.afford.selected - 1;
  for (const change of changes) {
    if (typeof change?.path !== "string") continue;
    const match = /^property\.(space-\d+-\d+)\.(.+)$/.exec(change.path);
    const field = (match?.[2] ?? change.path).replace(/^ai\.(filled|confirmed)\./, "").replaceAll("/", ".");
    const slot = /^spaces\.(\d+)(?:\.(.*))?$/.exec(field);
    if (slot && (!slot[2] || slot[2] === "address" || slot[2] === "link")) throw new FacilitiesError("Edit listings in Our search. Field Guide stores the name and address. Listing links are used only for lookup.");
    if (field === "afford.selected") selected = Number(change.value) - 1;
    const index = slot ? Number(slot[1]) : match ? state.spaces.findIndex((_,i) => propertyId(state,i) === match[1])
      : /^(afford|reno|loi|lease|after)\./.test(field) ? selected : null;
    if (index !== null && !state.spaces[index]?.address.trim()) stale("Choose an existing space in the school’s current Field Guide search.");
  }
}

/**
 * Apply field changes. expectedVersion guards against two people (or a person and Claude) overwriting
 * each other: if someone else saved first, nothing is written and the caller gets the current version.
 */
export function updateProject(userId: string, id: string, changes: Change[], expectedVersion: number | null, source: Source): Promise<Project> {
  return wrap(userId, async (q) => {
    const r = await readAnalysis(q, id, true);
    if (r.role !== "owner" && r.role !== "editor") throw new FacilitiesError("A current Teacher Leader can change the analysis.", 403);
    if (expectedVersion !== null && expectedVersion !== r.version) {
      throw new FacilitiesError(`Someone else saved this project since you last read it (you had version ${expectedVersion}, it is now ${r.version}). Read it again and reapply your change.`, 409, { currentVersion: r.version });
    }
    checkProjectChanges(!!r.school_key, changes);
    if (Array.isArray(changes)) verifyAnalysisChanges(r.state, changes);
    const state = applyChanges(r.state, changes);
    const [u] = await q("UPDATE facilities_projects SET state = $2 WHERE id = $1 RETURNING version, updated_at", [id, JSON.stringify(storedAnalysis(state))]);
    await logEvent(q, userId, id, source, "edited", {
      // The source of a suggestion can include pasted listing text or a URL.
      changes: changes.slice(0, 100).map(c => /(^|\.)ai\.(filled|confirmed)\./.test(c.path)
        ? { path: c.path }
        : { path: c.path, value: typeof c.value === "string" && c.value.length > 200 ? c.value.slice(0, 200) + "…" : c.value }),
      ...(changes.length > 100 ? { more: changes.length - 100 } : {}),
    });
    return projectFor(q, userId, { ...r, state: withZoningRefs(state, r.search, fingerprint), version: u.version, updated_at: u.updated_at });
  });
}

export function removeProjectRow(userId: string, id: string, list: string, index: number, expectedVersion: number | null, source: Source) {
  return wrap(userId, async (q) => {
    const r = await readAnalysis(q, id, true);
    if (r.role !== "owner" && r.role !== "editor") throw new FacilitiesError("A current Teacher Leader can change the analysis.", 403);
    if (expectedVersion !== null && expectedVersion !== r.version) throw new FacilitiesError(`Someone else saved this project since you last read it (now version ${r.version}).`, 409, { currentVersion: r.version });
    checkProjectChanges(!!r.school_key, [{ path: list, value: null }]);
    verifyAnalysisChanges(r.state, [{ path: list, value: null }]);
    const state = removeRow(r.state, list, index);
    const [u] = await q("UPDATE facilities_projects SET state = $2 WHERE id = $1 RETURNING version", [id, JSON.stringify(storedAnalysis(state))]);
    if (!u) throw new FacilitiesError("A current Teacher Leader can change the analysis.", 403);
    await logEvent(q, userId, id, source, "removed row", { list, index });
    return { version: u.version as number };
  });
}

// Sending a letter or lease is the only way to grant support access. Either
// current Teacher Leader can stop it. This never edits the Field Guide search.
export function revokeSupport(userId: string, id: string, source: Source) {
  return wrap(userId, async q => {
    const row = await readAnalysis(q, id, true);
    if (row.share_with_wildflower) {
      await q("UPDATE facilities_projects SET share_with_wildflower=false WHERE id=$1", [id]);
      await logEvent(q, userId, id, source, "stopped sharing with Wildflower");
    }
    return { shareWithWildflower: false };
  });
}
