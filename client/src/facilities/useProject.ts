// One queue per project. A save acknowledges only the changes it sent. The next batch is
// replayed over the server response, including its latest read-only Planning projection.
import { useEffect, useMemo, useSyncExternalStore, type SetStateAction } from "react";
import { aiFieldName } from "@shared/facilities/aiMarks";
import { CONTENT } from "@shared/facilities/content";
import { computeAll } from "@shared/facilities/calc";
import { applyChanges, type Change } from "@shared/facilities/changes";
import type { FacilitiesState } from "@shared/facilities/model";
import { isPlanningField, withPlanning } from "@shared/facilities/planning";
import { propertyIndex, propertyView, scopeChanges } from "@shared/facilities/property";
import { answerPath, detailPath, priorityResult, priorityRows, priorityText, walkResult } from "@shared/facilities/priorities";
import { api, ApiError, type Project } from "./api";

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";
interface Conflict { path: string; label: string; mine: string; theirs: string; canKeepMine: boolean; changes: Change[] }
interface Snapshot {
  project: Project | null; state: FacilitiesState | null; status: SaveStatus;
  message: string | null; loadError: string | null; conflicts: Conflict[]; removing: boolean;
}

const editable = (p: Project | null) => !!p && (p.role === "owner" || p.role === "editor") && !p.archived;
const projectState = (p: Project) => p.linked ? withPlanning(p.state, p.planning) : p.state;
const shown = (v: unknown) => (v === null || v === undefined || v === "" ? "(blank)" : typeof v === "object" ? JSON.stringify(v) : String(v));
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const at = (s: unknown, path: string): unknown => path.split(".").reduce<any>((v, k) => v?.[k], s);
const managed = (path: string) => isPlanningField(path) || /^prework1\.roles(\.|$)/.test(path);
const field = (path: string) => path.replace(/(^|\.)ai\.(filled|confirmed)\.(.*)$/, (_, prefix, kind, key) => prefix + key.replaceAll("/", "."));

function linkedAddress(p: Project, path: string) {
  const match = /^property\.(space-\d+-\d+)\.spaces\.\d+\.address$/.exec(path);
  return !!match && p.linkedPropertyIds?.includes(match[1]);
}

function fieldLabel(s: FacilitiesState, path: string) {
  const [root, op, ref, index, last] = path.split(".");
  const id = root === "property" ? op : root === "priorities" ? ref : "";
  const slot = propertyIndex(s, id);
  const site = slot >= 0 ? s.spaces[slot].address || `Space ${slot + 1}` : "";
  if (root === "priorities") {
    if (op === "list") return "Must-haves and wish list";
    if (op === "walk") return [site, CONTENT.visit.checks[+index]?.label || "Visit notes"].filter(Boolean).join(" · ");
    const q = priorityRows(s).find(r => r.id === (op === "answer" ? index : ref));
    return [site, q?.name || "School priority", op === "item" && (last === "sqft" ? "Square feet" : "Notes")].filter(Boolean).join(" · ");
  }
  if (root === "prework1" && op === "team") return [s.prework1.team[+ref]?.role || "People to call", index].filter(Boolean).join(" · ");
  const local = path.replace(/^property\.[^.]+\./, "");
  const label = local.startsWith("prework2.requirements.") ? "School priority" : aiFieldName(local).label;
  const readable = label.replace(/^Space \d+: /, "").replace(/^(prework1|prework2|school)\./, "")
    .replace(/\./g, " · ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return [site, readable.charAt(0).toUpperCase() + readable.slice(1)].filter(Boolean).join(" · ");
}

// Read the logical field, including paths that are commands rather than JSON locations.
function read(s: FacilitiesState, path: string) {
  const [root, op, id, index, last] = path.split(".");
  if (root === "property") {
    const i = propertyIndex(s, op);
    return i < 0 ? undefined : at(propertyView(s, i), path.split(".").slice(2).join("."));
  }
  if (root !== "priorities") return at(s, path);
  if (op === "list") return priorityText(s);
  const rows = priorityRows(s);
  if (op === "item") return at(rows.find(q => detailPath(q, last as "sqft" | "notes") === path), last);
  const i = propertyIndex(s, id);
  if (i < 0) return undefined;
  if (op === "walk") return walkResult(s.spaces[i].checks[+index]);
  const q = rows.find(q => answerPath(s, i, q) === path);
  return q && priorityResult(s, i, q);
}

// Movable legacy rows lack stable IDs. Never silently retarget edits after removal or
// replacement. Modern property and priority paths also carry IDs checked by applyChanges.
function moved(before: FacilitiesState, latest: FacilitiesState, path: string) {
  const row = /^((?:property\.[^.]+\.)?(?:prework1\.(?:team|roles|charterMilestones)|prework2\.requirements|loi\.history))\.(\d+)/.exec(path);
  if (row) {
    const a = read(before, row[1]) as unknown[], b = read(latest, row[1]) as unknown[];
    if (!a || !b || a.length !== b.length || !equal(a[+row[2]], b[+row[2]])) return true;
  }
  const site = /^(?:property|priorities\.(?:answer|walk))\.(space-\d+-\d+)\./.exec(path);
  if (!site) return false;
  const i = propertyIndex(before, site[1]);
  // A new generation may have been created by an earlier local change in this batch.
  // Its identity will still be checked against the working copy by applyChanges.
  if (i < 0) return propertyIndex(latest, site[1]) >= 0;
  return propertyIndex(latest, site[1]) !== i ||
    (before.spaces[i].address !== latest.spaces[i].address && path !== `property.${site[1]}.spaces.${i}.address`);
}

/** Three-way merge. Keep AI marks together with the value they describe. A missing row or a
 * stale versioned command needs re-entry, never a blind retry at the old position. */
export function reconcile(before: FacilitiesState, local: FacilitiesState, remote: Project, queue: Change[]) {
  const latest = projectState(remote);
  const groups = new Map<string, Change[]>();
  for (const c of queue) {
    const path = field(c.path);
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path)!.push(c);
  }
  let state = latest;
  const pending: Change[] = [], conflicts: Conflict[] = [];
  for (const [path, changes] of groups) {
    const mine = read(local, path), theirs = read(latest, path);
    const stale = !editable(remote) || (remote.linked && managed(path)) || linkedAddress(remote, path) || moved(before, latest, path);
    let next: FacilitiesState | undefined;
    if (!stale) {
      try { next = applyChanges(state, changes); } catch { /* A removed or revised row needs review. */ }
    }
    const paths = new Set([path, ...changes.map(c => c.path)]);
    if ([...paths].every(k => equal(read(local, k), read(latest, k)))) continue;
    if (!next || [...paths].some(k => !equal(read(before, k), read(latest, k)))) {
      conflicts.push({ path, label: fieldLabel(local, path), mine: shown(mine), theirs: shown(theirs), canKeepMine: !!next, changes });
    } else {
      pending.push(...changes);
      state = next;
    }
  }
  return { state, pending, conflicts };
}

// Kept outside React so the lifecycle of a delayed request cannot leak into another project's
// state. Tests exercise the same queue with a delayed, conflicting or unavailable server.
export class ProjectSession {
  private snapshot: Snapshot = { project: null, state: null, status: "saved", loadError: null, message: null, conflicts: [], removing: false };
  private listeners = new Set<() => void>();
  private pending: Change[] = [];
  private saving: Promise<boolean> | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private readId = 0;
  constructor(private id: string, private client: Pick<typeof api, "get" | "update" | "removeRow"> = api) {}

  get = () => this.snapshot;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private patch(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach(fn => fn());
  }
  clearMessage = () => this.patch({ message: null });
  setProject = (value: SetStateAction<Project | null>) => {
    const old = this.snapshot.project;
    const p = typeof value === "function" ? value(old) : value;
    if (!p || !old || p.id !== this.id) return;
    // Sharing updates carry a captured copy of the project. Never advance the optimistic
    // concurrency version from that copy or replace a draft with old form values.
    this.patch({ project: { ...old, members: p.members, shareWithWildflower: p.shareWithWildflower } });
  };

  reload = async () => {
    if (!(await this.flush())) return null;
    const seq = ++this.readId;
    try {
      const p = await this.client.get(this.id);
      if (seq !== this.readId) return null;
      this.patch({ project: p, state: projectState(p), loadError: null, status: "saved", message: null });
      return p;
    } catch (e: any) {
      if (seq === this.readId) this.patch(this.snapshot.project ? { message: e.message } : { loadError: e.message });
      return null;
    }
  };

  private schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, 700);
  }
  set = (input: Change | Change[]) => {
    const { project, state, removing, conflicts } = this.snapshot;
    if (!state || !project || !editable(project) || removing || conflicts.length) return;
    try {
      const changes = scopeChanges(state, state.afford.selected - 1, input);
      if (project.linked && changes.some(c => managed(field(c.path)))) throw new Error("Update school facts in Planning and assignments in Staff.");
      if (changes.some(c => linkedAddress(project, c.path))) throw new Error("Use Edit listing to change a space shared with Field Guide.");
      const next = applyChanges(state, changes);
      this.readId++;
      for (const c of changes) {
        // Never collapse structural edits, especially clearing and then reusing a property slot.
        if (this.pending.at(-1)?.path === c.path && !/\.address$|^priorities\.|^prework2\.requirements\./.test(c.path)) this.pending.pop();
        this.pending.push(c);
      }
      this.patch({ state: next, status: "unsaved" });
      this.schedule();
    } catch (e: any) { this.patch({ message: e.message }); }
  };

  dirty = () => !!(this.saving || this.pending.length || this.snapshot.conflicts.length || this.snapshot.removing);
  flush = (): Promise<boolean> => {
    clearTimeout(this.timer);
    if (this.saving) return this.saving;
    if (!this.pending.length) return Promise.resolve(!this.dirty());
    this.saving = this.drain().finally(() => { this.saving = null; });
    return this.saving;
  };

  private async drain(): Promise<boolean> {
    let retry = true;
    while (this.pending.length) {
      const base = this.snapshot.project!;
      const batch = this.pending.splice(0, 500);
      this.patch({ status: "saving" });
      let p: Project;
      try {
        p = await this.client.update(this.id, batch, base.version);
      } catch (e: any) {
        this.pending.unshift(...batch);
        clearTimeout(this.timer);
        if (e instanceof ApiError && e.status === 409 && retry) {
          retry = false;
          try {
            const remote = await this.client.get(this.id);
            const merged = reconcile(projectState(base), this.snapshot.state!, remote, this.pending);
            this.pending = merged.pending;
            this.patch({ project: remote, state: merged.state, conflicts: [...this.snapshot.conflicts, ...merged.conflicts] });
            continue;
          } catch (readError) { e = readError; }
        }
        this.patch({ status: "error", message: e.message || "We couldn't save your edits. Try again." });
        return false;
      }
      // Only this batch has been acknowledged. Preserve edits made while the save was in flight.
      let state = projectState(p);
      try {
        for (let i = 0; i < this.pending.length; i += 500) state = applyChanges(state, this.pending.slice(i, i + 500));
      } catch (e: any) {
        this.patch({ project: p, status: "error", message: e.message });
        return false;
      }
      this.patch({ project: p, state, message: null });
      retry = true;
    }
    const blocked = this.snapshot.conflicts.length > 0;
    this.patch({ status: blocked ? "error" : "saved", message: null });
    return !blocked;
  }

  resolveConflict = (path: string, choice: "mine" | "theirs") => {
    const { conflicts, state } = this.snapshot;
    const entry = conflicts.find(c => c.path === path);
    if (!entry || !state || (choice === "mine" && !entry.canKeepMine)) return;
    let next = state;
    if (choice === "mine") {
      try { next = applyChanges(state, entry.changes); } catch (e: any) { this.patch({ message: e.message }); return; }
      this.pending.push(...entry.changes);
    }
    const remaining = conflicts.filter(c => c !== entry);
    this.patch({ state: next, conflicts: remaining, status: remaining.length ? "error" : this.pending.length || this.saving ? "unsaved" : "saved" });
    if (!remaining.length && this.pending.length) this.schedule();
  };

  retry = async () => {
    // A DELETE may already have succeeded. Refresh numbered rows instead of deleting twice.
    if (!this.dirty() && this.snapshot.status === "error") return !!(await this.reload());
    return this.flush();
  };

  removeRow = async (list: string, index: number) => {
    const path = list + "." + index;
    if (!this.snapshot.state || !editable(this.snapshot.project)) return;
    const row = read(this.snapshot.state, path);
    if (!(await this.flush())) return;
    if (row === undefined || !equal(row, read(this.snapshot.state, path))) {
      this.patch({ message: "This row changed. Check it before removing it." }); return;
    }
    this.readId++;
    this.patch({ removing: true, status: "saving" });
    try {
      await this.client.removeRow(this.id, list, index, this.snapshot.project!.version);
      const p = await this.client.get(this.id);
      this.patch({ project: p, state: projectState(p), status: "saved", message: null });
    } catch (e: any) {
      this.patch({ message: e.message, status: "error" });
    } finally { this.patch({ removing: false }); }
  };
}

export function useProject(id: string) {
  const session = useMemo(() => new ProjectSession(id), [id]);
  const view = useSyncExternalStore(session.subscribe, session.get);
  useEffect(() => {
    void session.reload();
    const leave = (e: BeforeUnloadEvent) => {
      if (!session.dirty()) return;
      void session.flush(); e.preventDefault(); e.returnValue = "";
    };
    window.addEventListener("beforeunload", leave);
    return () => { window.removeEventListener("beforeunload", leave); void session.flush(); };
  }, [session]);
  const computed = useMemo(() => view.state ? computeAll(view.state) : null, [view.state]);
  return {
    ...view, computed, canEdit: editable(view.project) && !view.removing && !view.conflicts.length,
    current: session.get, set: session.set, removeRow: session.removeRow, reload: session.reload, setProject: session.setProject,
    clearMessage: session.clearMessage, flush: session.flush, retry: session.retry, resolveConflict: session.resolveConflict,
  };
}
