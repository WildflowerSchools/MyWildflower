// Calls to /api/facilities. The server runs every change through the same service Claude's tools use.
import type { Computed } from "@shared/facilities/calc";
import type { Change } from "@shared/facilities/changes";
import type { FacilitiesState } from "@shared/facilities/model";

export type Role = "owner" | "editor" | "viewer" | "staff";
export interface ProjectSummary { id: string; name: string; role: Role; version: number; shareWithWildflower: boolean; schoolName: string; updatedAt: string; archived: boolean }
export interface Project extends ProjectSummary { state: FacilitiesState; computed: Computed; members: { email: string; role: Exclude<Role, "staff"> }[] }
export interface HistoryEntry { at: string; who: string; source: "web" | "claude"; action: string; detail: any }

export class ApiError extends Error { constructor(message: string, public status: number, public body: any) { super(message); } }

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/facilities${path}`, { method, credentials: "include", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data.message ?? data.error ?? `Request failed (${r.status})`, r.status, data);
  return data as T;
}

export const api = {
  me: () => call<{ email: string; firstName: string | null; isStaff: boolean }>("GET", "/me"),
  list: (archived = false) => call<ProjectSummary[]>("GET", `/projects${archived ? "?archived=1" : ""}`),
  create: (p: { name: string; sample?: boolean; schoolName?: string }) => call<Project>("POST", "/projects", p),
  get: (id: string) => call<Project>("GET", `/projects/${id}`),
  update: (id: string, changes: Change[], expectedVersion: number) => call<Project>("PATCH", `/projects/${id}`, { changes, expectedVersion }),
  removeRow: (id: string, list: string, index: number, expectedVersion: number) => call<{ version: number }>("POST", `/projects/${id}/remove-row`, { list, index, expectedVersion }),
  rename: (id: string, name: string) => call<{ version: number }>("POST", `/projects/${id}/rename`, { name }),
  archive: (id: string, archived: boolean) => call<{ archived: boolean }>("POST", `/projects/${id}/archive`, { archived }),
  setWildflowerSharing: (id: string, share: boolean) => call<{ shareWithWildflower: boolean }>("POST", `/projects/${id}/wildflower-sharing`, { share }),
  history: (id: string) => call<HistoryEntry[]>("GET", `/projects/${id}/history`),
  addMember: (id: string, email: string, role: string) => call<{ email: string; role: string }[]>("POST", `/projects/${id}/members`, { email, role }),
  removeMember: (id: string, email: string) => call<{ email: string; role: string }[]>("DELETE", `/projects/${id}/members/${encodeURIComponent(email)}`),
};
