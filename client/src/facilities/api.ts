// Calls to /api/facilities. The server runs every change through the same service Claude's tools use.
import type { SearchChange, SearchPreview, SearchResult, SharedSearch } from "@shared/facilities/sharedSearch";
import type { FacilityPreview } from "@shared/facilities/workingPreview";
import type { PlanningSummary } from "@shared/facilities/planning";
import type { Computed } from "@shared/facilities/calc";
import type { Change } from "@shared/facilities/changes";
import type { FacilitiesState } from "@shared/facilities/model";
import type { LicensingRead, QuoteSplit } from "@shared/facilities/helpers";
import type { ListingRead } from "@shared/facilities/dealFlow";

export type Role = "owner" | "editor" | "viewer" | "staff";
export interface FacilitySchool { schoolKey: string; schoolName: string }
export interface SchoolWorkspace { school: FacilitySchool; project: ProjectSummary | null; planning: PlanningSummary | null }
export interface ProjectSummary { linked: boolean; schoolKey: string | null; sample: boolean; id: string; name: string; role: Role; version: number; shareWithWildflower: boolean; schoolName: string; updatedAt: string; archived: boolean }
export interface Project extends ProjectSummary { linkedPropertyIds?: string[]; planning: PlanningSummary | null; state: FacilitiesState; computed: Computed; members: { email: string; role: Exclude<Role, "staff"> }[] }
export interface HistoryEntry { at: string; who: string; source: "web" | "claude"; action: string; detail: any }

export type LoiStatus = "Draft" | "Sent to Wildflower" | "Sent to landlord" | "Landlord countered" | "Agreed" | "Signed";
export interface Loi { id: string; n: number; status: LoiStatus; body: string; note: string; googleDocUrl: string | null; by: string; at: string }
export interface DealInfo { supportEmail: string; features: { ai: boolean; googleDocs: boolean }; lois: Loi[]; isStaff: boolean }
export type DocKind = "landlord_loi" | "draft_lease" | "signed_lease" | "school_loi";
export interface Escalate { needed: boolean; reasons: string[] }
export interface DocNumbers { sqft: number | null; rentPerSqft: number | null; yearlyIncreasePct: number | null; nnnPerSqft: number | null; camPerSqft: number | null; freeMonths: number | null; leaseYears: number | null; tiDollars: number | null; depositDollars: number | null; personalGuarantee: "Yes" | "No" | null; rentStart: string | null }
export interface Doc { propertyId?: string; reviewRevision?: number; id: string; kind: DocKind; filename: string; chars: number; reviewStatus: "none" | "running" | "done" | "failed"; review: any | null; reviewError: string | null; reviewedAt: string | null; by: string; at: string; disclaimer: string; reviewStartedAt: string | null; stuck: boolean }
export interface Asked { id: string; step: "loi" | "lease"; question: string; answer: string; quotes: string[]; sources?: { text: string; source: string }[]; escalated: boolean; reasons: string[]; flagged: boolean; flagNote: string; by: string; at: string; disclaimer: string; project?: string }
export interface Guidance { playbook: string; disclaimer: string; defaultDisclaimer: string; sourceDoc: string; updatedAt: string | null; highStakes: string[] }

export interface CityGuide {
  summary: string; sections: { title: string; points: { text: string; sources: number[] }[] }[]; offices: { name: string; handles: string; website: string; phone: string }[];
  steps: string[]; askTheOffices: string[]; sources: { title: string; url: string; official: boolean }[];
}
export interface CityGuideRow {
  id: string; city: string; state: string; stateName: string; buildStatus: "running" | "done" | "failed"; buildError: string | null; guide: CityGuide | null;
  reviewStatus: "draft" | "reviewed"; reviewNote: string; reviewedBy: string; reviewedAt: string | null; builtAt: string | null; stateRulesAsOf: string; note: string; status: string;
  /** When the latest build started. stuck: still "running" past the server's deadline, so it may be started again. */
  buildStartedAt: string | null; stuck: boolean;
}
export interface TermsRow { state: string; stage: string; year: number; leaseType: string; sqft: number | null; rentPerSqft: number | null; increasePct: number | null; freeMonths: number | null; leaseYears: number | null; tiPerSqft: number | null; costsPerSqft: number | null; depositMonths: number | null; personalGuarantee: boolean | null }
export interface TermsStatus { previewKey: string; sharedElsewhere: boolean; shared: boolean; sharedAt: string | null; canShare: boolean; why: string | null; preview: TermsRow | null }
export interface OtherSchools { schools: number; minSchools: number; scope: string; stats: { label: string; unit: string; n: number; low: number | null; median: number | null; high: number | null }[]; guarantee: { n: number; yes: number } | null; enough: boolean }
export interface Flagged { id: string; project: string; shared: boolean; step: "loi" | "lease"; question: string; answer: string; quotes: string[]; escalated: boolean; reasons: string[]; flagNote: string; flaggedAt: string | null; askedAt: string; handled: boolean; handledAt: string | null; handledBy: string; staffNote: string }
export interface StuckReport { days: number; asked: number; projects: number; byStep: { loi: number; lease: number }; escalated: number; flagged: number; openFlags: number; reasons: { reason: string; n: number }[]; common: { question: string; n: number; projects: number }[] }
export interface LessonRow { id: string; source: string; lesson: string; why: string; status: "suggested" | "approved" | "declined"; decidedBy: string; decidedAt: string | null; at: string }

export interface LicensingPrefill { guide: { id: string; city: string; state: string; status: string; reviewed: boolean }; reads: LicensingRead[]; cached: boolean }
export interface HelperSource { title: string; url: string; official: boolean }
export interface ZoningRead { escalate?: Escalate; district: string; allowed: "Allowed" | "Needs a permit or hearing" | "Not allowed" | "Unclear"; summary: string; points: { text: string; sources: number[] }[]; askTheZoningOffice: string[]; sources: HelperSource[] }
export interface LocalFunding { escalate?: Escalate; summary: string; programs: { name: string; who: string; what: string; amount: string; howToApply: string; sources: number[] }[]; sources: HelperSource[] }
export interface Helper { id: string; kind: "zoning_read" | "local_funding"; subject: string; spaceIndex: number | null; status: "running" | "done" | "failed"; result: any; error: string | null; startedAt: string; finishedAt: string | null; disclaimer: string }

export class ApiError extends Error { constructor(message: string, public status: number, public body: any) { super(message); } }

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/facilities${path}`, { method, credentials: "include", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data.message ?? data.error ?? `Request failed (${r.status})`, r.status, data);
  return data as T;
}

const siteQuery = (key?: string, afterStep = false) => key ? (afterStep ? "&" : "?") + "property=" + encodeURIComponent(key) : "";

export const api = {
  me: () => call<{ email: string; firstName: string | null; isStaff: boolean }>("GET", "/me"),
  list: (archived = false) => call<ProjectSummary[]>("GET", `/projects${archived ? "?archived=1" : ""}`),
  workspace: (schoolKey: string) => call<SchoolWorkspace>("GET", `/workspace?schoolKey=${encodeURIComponent(schoolKey)}`),
  startSearch: (schoolKey: string) => call<Project>("POST", "/workspace/start", { schoolKey }),
  schools: () => call<FacilitySchool[]>("GET", "/schools"),
  sharedSearch: (schoolKey: string, id?: string) => call<SharedSearch>("GET", id
    ? `/projects/${id}/shared-search`
    : `/workspace/shared-search?schoolKey=${encodeURIComponent(schoolKey)}`),
  previewSearch: (id: string, change: SearchChange) => call<SearchPreview>("POST", `/projects/${id}/shared-search/preview`, change),
  confirmSearch: (id: string, token: string) => call<SearchResult>("POST", `/projects/${id}/shared-search/confirm`, { token, confirmed: true }),
  previewSpace: (id: string, propertyId: string, startupOverlap: number) =>
    call<FacilityPreview>("POST", `/projects/${id}/working-plan/preview`, { propertyId, startupOverlap }),
  applySpace: (id: string, propertyId: string, preview: FacilityPreview) =>
    call<FacilityPreview>("POST", `/projects/${id}/working-plan/apply`, {
      propertyId, expectedVersion: preview.projectVersion, startupOverlap: preview.proposed?.startupOverlap,
      planRevision: preview.planRevision, confirmed: true,
    }),
  linkSchool: (id: string, schoolKey: string, expectedVersion: number) => call<Project>("POST", `/projects/${id}/school`, { schoolKey, expectedVersion }),
  create: (p: { name: string; schoolKey?: string; sample?: boolean; schoolName?: string }) => call<Project>("POST", "/projects", p),
  get: (id: string) => call<Project>("GET", `/projects/${id}`),
  update: (id: string, changes: Change[], expectedVersion: number) => call<Project>("PATCH", `/projects/${id}`, { changes, expectedVersion }),
  removeRow: (id: string, list: string, index: number, expectedVersion: number) => call<{ version: number }>("POST", `/projects/${id}/remove-row`, { list, index, expectedVersion }),
  rename: (id: string, name: string) => call<{ version: number }>("POST", `/projects/${id}/rename`, { name }),
  archive: (id: string, archived: boolean) => call<{ archived: boolean }>("POST", `/projects/${id}/archive`, { archived }),
  setWildflowerSharing: (id: string, share: boolean) => call<{ shareWithWildflower: boolean }>("POST", `/projects/${id}/wildflower-sharing`, { share }),
  history: (id: string) => call<HistoryEntry[]>("GET", `/projects/${id}/history`),
  addMember: (id: string, email: string, role: string) => call<{ email: string; role: string }[]>("POST", `/projects/${id}/members`, { email, role }),
  deal: (id: string, site?: string) => call<DealInfo>("GET", `/projects/${id}/deal${siteQuery(site)}`),
  saveLoi: (id: string, body: string, note = "", site?: string) => call<Loi[]>("POST", `/projects/${id}/lois${siteQuery(site)}`, { body, note }),
  setLoiStatus: (id: string, status: string, site?: string) => call<Loi[]>("POST", `/projects/${id}/lois/status${siteQuery(site)}`, { status }),
  shareLoi: (id: string, site?: string) => call<{ lois: Loi[]; shareWithWildflower: true; emailed: boolean }>("POST", `/projects/${id}/lois/share${siteQuery(site)}`, {}),
  loiGoogleDoc: (id: string, site?: string) => call<Loi[]>("POST", `/projects/${id}/lois/google-doc${siteQuery(site)}`, {}),
  documents: (id: string, site?: string) => call<Doc[]>("GET", `/projects/${id}/documents${siteQuery(site)}`),
  uploadDocument: async (id: string, kind: DocKind, file: File, site?: string): Promise<Doc> => {
    const form = new FormData(); form.append("kind", kind); form.append("file", file);
    const r = await fetch(`/api/facilities/projects/${id}/documents${siteQuery(site)}`, { method: "POST", credentials: "include", body: form });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(data.message ?? `Upload failed (${r.status})`, r.status, data);
    return data as Doc;
  },
  reviewDocument: (id: string, doc: string, site?: string) => call<Doc>("POST", `/projects/${id}/documents/${doc}/review${siteQuery(site)}`, {}),
  shareUploadedLoi: (id: string, doc: string, site?: string) => call<{ lois: Loi[]; shareWithWildflower: true; emailed: boolean }>("POST", `/projects/${id}/documents/${doc}/share-loi${siteQuery(site)}`, {}),
  readListing: (id: string, input: { url?: string; text?: string }) => call<{ read: ListingRead; source: string; link: string | null }>("POST", `/projects/${id}/listing`, input),
  removeDocument: (id: string, doc: string, site?: string) => call<{ removed: true }>("DELETE", `/projects/${id}/documents/${doc}${siteQuery(site)}`),
  shareDocument: (id: string, doc: string, site?: string) => call<{ doc: Doc; shareWithWildflower: true; emailed: boolean }>("POST", `/projects/${id}/documents/${doc}/share${siteQuery(site)}`, {}),
  licensingFromGuide: (id: string, expectedVersion?: number) => call<LicensingPrefill>("POST", `/projects/${id}/licensing-from-guide`, { expectedVersion }),
  splitQuote: async (id: string, space: number, file: File, site?: string): Promise<QuoteSplit & { filename: string }> => {
    const form = new FormData(); form.append("space", String(space)); form.append("file", file);
    const r = await fetch(`/api/facilities/projects/${id}/quote-split${siteQuery(site)}`, { method: "POST", credentials: "include", body: form });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(data.message ?? `Upload failed (${r.status})`, r.status, data);
    return data;
  },
  helpers: (id: string) => call<Helper[]>("GET", `/projects/${id}/helpers`),
  startHelper: (id: string, kind: Helper["kind"], space?: number, expectedVersion?: number) => call<Helper>("POST", `/projects/${id}/helpers`, { kind, space, expectedVersion }),
  questions: (id: string, step: "loi" | "lease", site?: string) => call<Asked[]>("GET", `/projects/${id}/questions?step=${step}${siteQuery(site, true)}`),
  ask: (id: string, step: "loi" | "lease", question: string, site?: string) => call<Asked>("POST", `/projects/${id}/questions${siteQuery(site)}`, { step, question }),
  flagAnswer: (id: string, q: string, flagged: boolean, note = "", site?: string) => call<{ flagged: boolean }>("POST", `/projects/${id}/questions/${q}/flag${siteQuery(site)}`, { flagged, note }),
  guidance: () => call<Guidance>("GET", "/guidance"),
  saveGuidance: (g: { playbook: string; disclaimer: string; sourceDoc: string }) => call<Guidance>("PUT", "/guidance", g),
  pullPlaybook: (link: string) => call<{ text: string }>("POST", "/guidance/pull", { link }),
  staffQuestions: () => call<Asked[]>("GET", "/guidance/questions"),
  findCityGuide: (city: string, state: string) => call<CityGuideRow | null>("GET", `/city-guides/find?city=${encodeURIComponent(city)}&state=${encodeURIComponent(state)}`),
  cityGuideById: (id: string) => call<CityGuideRow | null>("GET", `/city-guides/find?id=${encodeURIComponent(id)}`),
  buildCityGuide: (city: string, state: string, rebuild = false) => call<CityGuideRow>("POST", "/city-guides", { city, state, rebuild }),
  cityGuides: () => call<CityGuideRow[]>("GET", "/city-guides"),
  reviewCityGuide: (id: string, reviewed: boolean, note: string) => call<CityGuideRow>("POST", `/city-guides/${id}/review`, { reviewed, note }),
  otherSchools: (state: string) => call<OtherSchools>("GET", `/other-schools?state=${encodeURIComponent(state)}`),
  terms: (id: string, property?: string) => call<TermsStatus>("GET", `/projects/${id}/terms${siteQuery(property)}`),
  shareTerms: (id: string, property?: string, previewKey?: string) => call<TermsStatus>("POST", `/projects/${id}/terms${siteQuery(property)}`, { previewKey }),
  withdrawTerms: (id: string, property?: string, previewKey?: string) => call<TermsStatus>("DELETE", `/projects/${id}/terms${siteQuery(property)}`, { previewKey }),
  flagged: () => call<Flagged[]>("GET", "/guidance/flagged"),
  handleFlag: (q: string, handled: boolean, note: string) => call<{ handled: boolean }>("POST", `/guidance/flagged/${q}`, { handled, note }),
  stuck: (days = 90) => call<StuckReport>("GET", `/guidance/stuck?days=${days}`),
  lessons: () => call<LessonRow[]>("GET", "/guidance/lessons"),
  decideLesson: (id: string, status: "approved" | "declined" | "suggested", lesson?: string) => call<LessonRow>("POST", `/guidance/lessons/${id}`, { status, lesson }),
  removeMember: (id: string, email: string) => call<{ email: string; role: string }[]>("DELETE", `/projects/${id}/members/${encodeURIComponent(email)}`),
};
