// Calls to /api/facilities. The server runs every change through the same service Claude's tools use.
import type { Computed } from "@shared/facilities/calc";
import type { Change } from "@shared/facilities/changes";
import type { FacilitiesState } from "@shared/facilities/model";

export type Role = "owner" | "editor" | "viewer" | "staff";
export interface ProjectSummary { id: string; name: string; role: Role; version: number; shareWithWildflower: boolean; schoolName: string; updatedAt: string; archived: boolean }
export interface Project extends ProjectSummary { state: FacilitiesState; computed: Computed; members: { email: string; role: Exclude<Role, "staff"> }[] }
export interface HistoryEntry { at: string; who: string; source: "web" | "claude"; action: string; detail: any }

export type LoiStatus = "Draft" | "Sent to Wildflower" | "Sent to landlord" | "Landlord countered" | "Agreed" | "Signed";
export interface Loi { id: string; n: number; status: LoiStatus; body: string; note: string; googleDocUrl: string | null; by: string; at: string }
export interface DealInfo { features: { ai: boolean; googleDocs: boolean }; lois: Loi[]; isStaff: boolean }
export type DocKind = "landlord_loi" | "draft_lease" | "signed_lease";
export interface Escalate { needed: boolean; reasons: string[] }
export interface DocNumbers { sqft: number | null; rentPerSqft: number | null; yearlyIncreasePct: number | null; nnnPerSqft: number | null; camPerSqft: number | null; freeMonths: number | null; leaseYears: number | null; tiDollars: number | null; depositDollars: number | null; personalGuarantee: "Yes" | "No" | null; rentStart: string | null }
export interface Doc { id: string; kind: DocKind; filename: string; chars: number; reviewStatus: "none" | "running" | "done" | "failed"; review: any | null; reviewError: string | null; reviewedAt: string | null; by: string; at: string; disclaimer: string }
export interface Asked { id: string; step: "loi" | "lease"; question: string; answer: string; quotes: string[]; escalated: boolean; reasons: string[]; flagged: boolean; flagNote: string; by: string; at: string; disclaimer: string; project?: string }
export interface Guidance { playbook: string; disclaimer: string; defaultDisclaimer: string; sourceDoc: string; updatedAt: string | null; highStakes: string[] }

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
  deal: (id: string) => call<DealInfo>("GET", `/projects/${id}/deal`),
  saveLoi: (id: string, body: string, note = "") => call<Loi[]>("POST", `/projects/${id}/lois`, { body, note }),
  setLoiStatus: (id: string, status: string) => call<Loi[]>("POST", `/projects/${id}/lois/status`, { status }),
  shareLoi: (id: string) => call<{ lois: Loi[]; shareWithWildflower: true; emailed: boolean }>("POST", `/projects/${id}/lois/share`, {}),
  loiGoogleDoc: (id: string) => call<Loi[]>("POST", `/projects/${id}/lois/google-doc`, {}),
  documents: (id: string) => call<Doc[]>("GET", `/projects/${id}/documents`),
  uploadDocument: async (id: string, kind: DocKind, file: File): Promise<Doc> => {
    const form = new FormData(); form.append("kind", kind); form.append("file", file);
    const r = await fetch(`/api/facilities/projects/${id}/documents`, { method: "POST", credentials: "include", body: form });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(data.message ?? `Upload failed (${r.status})`, r.status, data);
    return data as Doc;
  },
  reviewDocument: (id: string, doc: string) => call<Doc>("POST", `/projects/${id}/documents/${doc}/review`, {}),
  removeDocument: (id: string, doc: string) => call<{ removed: true }>("DELETE", `/projects/${id}/documents/${doc}`),
  questions: (id: string, step: "loi" | "lease") => call<Asked[]>("GET", `/projects/${id}/questions?step=${step}`),
  ask: (id: string, step: "loi" | "lease", question: string) => call<Asked>("POST", `/projects/${id}/questions`, { step, question }),
  flagAnswer: (id: string, q: string, flagged: boolean, note = "") => call<{ flagged: boolean }>("POST", `/projects/${id}/questions/${q}/flag`, { flagged, note }),
  guidance: () => call<Guidance>("GET", "/guidance"),
  saveGuidance: (g: { playbook: string; disclaimer: string; sourceDoc: string }) => call<Guidance>("PUT", "/guidance", g),
  pullPlaybook: (link: string) => call<{ text: string }>("POST", "/guidance/pull", { link }),
  staffQuestions: () => call<Asked[]>("GET", "/guidance/questions"),
  removeMember: (id: string, email: string) => call<{ email: string; role: string }[]>("DELETE", `/projects/${id}/members/${encodeURIComponent(email)}`),
};
