import { reusableLesson } from "./lessonPrivacy";
// Tools for the deal itself (steps 6 to 8): letters of intent with their versions and status, uploaded
// documents with their reviews, the question box, and the guidance facilities support writes.
//
// As in service.ts, every read and write runs as the signed-in person and Postgres decides what they may do
// (sql/034_facilities_deal_tools.sql). A model call never runs inside a database transaction.

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import mammoth from "mammoth";
import { asSystem, asUser, type Q } from "../db";
import { escapeHtml, sendMail } from "../mail";
import { computeAll, type Computed } from "@shared/facilities/calc";
import { searchJurisdiction } from "@shared/facilities/jurisdiction";
import { withPlanning } from "@shared/facilities/planning";
import { propertyIndex, propertyView } from "@shared/facilities/property";
import type { SharedSearch } from "@shared/facilities/sharedSearch";
import { CONTENT as RAW } from "@shared/facilities/content";
import { tab } from "@shared/facilities/steps";
const CONTENT: any = RAW;
import { LOI_STATUSES, letterHtml, type LoiStatus } from "@shared/facilities/letter";
import { blankState, type FacilitiesState } from "@shared/facilities/model";
import * as ai from "./ai";
import { createDoc, gdocConfigured, GdocError } from "./gdoc";
import { fetchGoogleDocText } from "../../wisdom/api/lib/google-docs";
import { FacilitiesError, readAnalysis, type Source } from "./service";
import { otherSchoolsText } from "./terms";
import { DeadlineError, failStaleReviews, limits, minutes, withDeadline } from "./jobs";
import { readListing } from "./listing";

const require = createRequire(import.meta.url);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const checkId = (id: string, what = "facilities project") => { if (!UUID.test(id)) throw new FacilitiesError(`No ${what} with that id.`, 404); };

// school_loi: a letter of intent the school already has (often drafted by a broker), uploaded for feedback before it is sent.
export type DocKind = "landlord_loi" | "draft_lease" | "signed_lease" | "school_loi";
const KINDS: DocKind[] = ["landlord_loi", "draft_lease", "signed_lease", "school_loi"];
const KIND_NAME: Record<DocKind, string> = { landlord_loi: "The landlord's letter or counter", draft_lease: "The draft lease", signed_lease: "The signed lease", school_loi: "The school's own letter of intent (uploaded)" };

export async function run<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  try { return await asUser(userId, fn); } catch (e: any) {
    if (e instanceof FacilitiesError) throw e;
    if (/row-level security|permission denied/i.test(String(e?.message ?? e))) throw new FacilitiesError("You don't have permission to do that on this project.", 403);
    throw e;
  }
}

export interface Row { revision: number; id: string; name: string; state: FacilitiesState; role: string; share: boolean; archived: boolean; search: SharedSearch }
export async function project(q: Q, id: string, site?: string): Promise<Row> {
  checkId(id);
  const r = await readAnalysis(q, id);
  // Deal reviews use the current Field Guide candidate and no private plan fields.
  const state = withPlanning(r.state, null);
  const index = site === undefined ? -1 : propertyIndex(state, site);
  if (site !== undefined && (index < 0 || !r.fg_site_links[site] || !state.spaces[index].address.trim())) {
    throw new FacilitiesError("The property changed or is still saving. Reopen it before using these documents.", 409);
  }
  return { revision: r.version, id: r.id, name: r.name, state: index < 0 ? state : propertyView(state, index),
    role: r.role, share: r.share_with_wildflower, archived: !!r.archived_at, search: r.search };
}

// A support reader only needs the explicitly shared documents or questions.
// Never request Field Guide records on their behalf or return an analysis.
async function checkMaterialAccess(q: Q, id: string, site?: string) {
  checkId(id);
  const [shared] = await q("SELECT 1 FROM facilities_projects WHERE id = $1 AND share_with_wildflower AND wf_is_staff()", [id]);
  if (!shared) await project(q, id, site);
}
export function mustEdit(p: Row, what: string) {
  if (p.archived) throw new FacilitiesError("This project is archived. Restore it to make changes.", 403);
  if (p.role !== "owner" && p.role !== "editor") throw new FacilitiesError(`Only current Teacher Leaders can ${what}.`, 403);
}
export const log = (q: Q, userId: string, projectId: string, source: Source, action: string, detail: Record<string, unknown> = {}) =>
  q("INSERT INTO facilities_events(project_id, user_id, source, action, detail) VALUES ($1, $2, $3, $4, $5)", [projectId, userId, source, action, JSON.stringify(detail)]);

const hasAi = async (q: Q) => !!(await q<{ ok: boolean }>("SELECT wf_has_feature('facilities_ai') AS ok"))[0]?.ok;
export async function mustHaveAi(q: Q) {
  if (!(await hasAi(q))) throw new FacilitiesError("Reviews and the question box aren't switched on for you yet.", 404);
  if (!ai.aiConfigured()) throw new FacilitiesError("Reviews aren't set up yet. Tell Wildflower facilities support.", 409);
}

/** What this person can use on a project's deal steps. */
export function features(userId: string): Promise<{ ai: boolean; googleDocs: boolean }> {
  return run(userId, async (q) => ({ ai: (await hasAi(q)) && ai.aiConfigured(), googleDocs: gdocConfigured() }));
}

// ---------- guidance (facilities support's playbook and the closing sentence) ----------

export async function guidanceForModel(): Promise<{ playbook: string; disclaimer: string; lessons: string[] }> {
  // Read as the server: a school never sees the playbook itself, only answers that follow it.
  const [g, lessons] = await asSystem(async (q) => [
    (await q<{ playbook: string; disclaimer: string }>("SELECT playbook, disclaimer FROM facilities_guidance WHERE key = 'main'"))[0],
    (await q<{ lesson: string }>("SELECT lesson FROM facilities_lessons WHERE status = 'approved' ORDER BY decided_at, created_at LIMIT 200")).map((r) => r.lesson).filter(reusableLesson),
  ] as const);
  return { playbook: g?.playbook ?? "", disclaimer: g?.disclaimer?.trim() || ai.DEFAULT_DISCLAIMER, lessons };
}

/** A lesson the model suggested, for facilities support to approve or decline. Never fails the caller. */
export async function suggestLesson(source: string, projectId: string | null, l: ai.Lesson | undefined | null): Promise<void> {
  const text = String(l?.text ?? "").trim(), why = String(l?.why ?? "").trim();
  if (!reusableLesson(text)) return;
  try {
    await asSystem((q) => q("INSERT INTO facilities_lessons(source, project_id, lesson, why) VALUES ($1, $2, $3, $4)", [source, projectId, text.slice(0, 2000), reusableLesson(why) ? why : ""]));
  } catch (e: any) { console.warn("[facilities] could not keep a suggested lesson"); }
}
/** The closing sentence under every answer. */
export const disclaimer = async () => (await guidanceForModel()).disclaimer;

export interface Guidance { playbook: string; disclaimer: string; defaultDisclaimer: string; sourceDoc: string; updatedAt: string | null; highStakes: readonly string[] }
export async function getGuidance(userId: string): Promise<Guidance> {
  return run(userId, async (q) => {
    const [g] = await q("SELECT playbook, disclaimer, source_doc, updated_at, updated_by IS NOT NULL AS touched FROM facilities_guidance WHERE key = 'main'");
    if (!g) throw new FacilitiesError("Only Wildflower staff can see the facilities guidance.", 403);
    return { playbook: g.playbook, disclaimer: g.disclaimer, defaultDisclaimer: ai.DEFAULT_DISCLAIMER, sourceDoc: g.source_doc, updatedAt: g.touched ? new Date(g.updated_at).toISOString() : null, highStakes: ai.HIGH_STAKES };
  });
}
export async function saveGuidance(userId: string, g: { playbook?: unknown; disclaimer?: unknown; sourceDoc?: unknown }): Promise<Guidance> {
  const text = (v: unknown, max: number, what: string) => {
    if (typeof v !== "string") throw new FacilitiesError(`${what} takes text.`);
    if (v.length > max) throw new FacilitiesError(`${what} is longer than ${max.toLocaleString("en-US")} characters.`);
    return v;
  };
  return run(userId, async (q) => {
    const [u] = await q("UPDATE facilities_guidance SET playbook = $1, disclaimer = $2, source_doc = $3, updated_by = wf_me(), updated_at = now() WHERE key = 'main' RETURNING key",
      [text(g.playbook ?? "", 200_000, "The playbook"), text(g.disclaimer ?? "", 1000, "The closing sentence").trim(), text(g.sourceDoc ?? "", 300, "The Google Doc link").trim()]);
    if (!u) throw new FacilitiesError("Only Wildflower staff can change the facilities guidance.", 403);
  }).then(() => getGuidance(userId));
}
/** The text of the playbook's Google Doc, for staff to check and save. Nothing is saved here. */
export async function pullPlaybook(userId: string, link: string): Promise<{ text: string }> {
  await getGuidance(userId); // staff only
  const id = /\/document\/d\/([A-Za-z0-9_-]{10,200})/.exec(link)?.[1] ?? (/^[A-Za-z0-9_-]{20,200}$/.test(link.trim()) ? link.trim() : null);
  if (!id) throw new FacilitiesError("That isn't a Google Doc link.");
  const r = await fetchGoogleDocText("document", id, 200_000);
  if (r.status !== "ok" || !r.text.trim()) throw new FacilitiesError("MyWildflower can't open that Google Doc. Share it with the Wildflower domain, or paste the text in.", 409);
  return { text: r.text };
}

// ---------- letters of intent ----------

export interface Loi { id: string; n: number; status: LoiStatus; body: string; note: string; googleDocUrl: string | null; by: string; at: string }
const loiOf = (r: any): Loi => ({ id: r.id, n: r.n, status: r.status, body: r.body, note: r.note, googleDocUrl: r.google_doc_url, by: r.email ?? "", at: new Date(r.created_at).toISOString() });
// Keep the original project-wide version sequence and preserve old IDs, but
// derive the current status and all operations from this address only.
async function nextLetterNumber(q: Q, projectId: string): Promise<number> {
  const [r] = await q("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM facilities_lois WHERE project_id = $1", [projectId]);
  return r.n;
}
const LOI_SELECT = "SELECT l.*, wf_facilities_person(l.project_id, l.created_by) AS email FROM facilities_lois l";

/** Every saved version, newest first. The newest one carries the letter's status. */
export async function listLois(userId: string, projectId: string, site?: string): Promise<Loi[]> {
  return run(userId, async (q) => { await checkMaterialAccess(q, projectId, site); return (await q(`${LOI_SELECT} WHERE l.project_id = $1 AND l.property_key IS NOT DISTINCT FROM $2 ORDER BY l.n DESC`, [projectId, site ?? null])).map(loiOf); });
}

/** Save the letter as a new version. Earlier versions are kept as they were. */
export async function saveLoi(userId: string, projectId: string, input: { body?: unknown; note?: unknown }, source: Source, site?: string): Promise<Loi[]> {
  const body = typeof input.body === "string" ? input.body.replace(/\r\n/g, "\n").trim() : "";
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  if (!body) throw new FacilitiesError("The letter is empty.");
  if (body.length > 100_000) throw new FacilitiesError("The letter is longer than 100,000 characters.");
  return run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "save a letter of intent");
    await q("SELECT id FROM facilities_projects WHERE id = $1 FOR UPDATE", [projectId]); // one version number at a time
    const [last] = await q("SELECT n, status, body FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $2 ORDER BY n DESC LIMIT 1", [projectId, site ?? null]);
    if (last?.body === body) throw new FacilitiesError("Nothing has changed since the last saved version.", 409);
    const n = await nextLetterNumber(q, projectId);
    await q("INSERT INTO facilities_lois(project_id, n, status, body, note, created_by, property_key) VALUES ($1, $2, $3, $4, $5, wf_me(), $6)", [projectId, n, last?.status ?? "Draft", body, note, site ?? null]);
    await log(q, userId, projectId, source, "saved a letter of intent", { version: n, ...(note ? { note } : {}) });
    return (await q(`${LOI_SELECT} WHERE l.project_id = $1 AND l.property_key IS NOT DISTINCT FROM $2 ORDER BY l.n DESC`, [projectId, site ?? null])).map(loiOf);
  });
}

export async function setLoiStatus(userId: string, projectId: string, status: string, source: Source, site?: string): Promise<Loi[]> {
  if (!(LOI_STATUSES as readonly string[]).includes(status)) throw new FacilitiesError(`Status is one of: ${LOI_STATUSES.join(", ")}.`);
  return run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "change where the letter stands");
    const [u] = await q("UPDATE facilities_lois SET status = $2, updated_at = now() WHERE id = (SELECT id FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $3 ORDER BY n DESC LIMIT 1) RETURNING n", [projectId, status, site ?? null]);
    if (!u) throw new FacilitiesError("Save a letter of intent first.", 409);
    await log(q, userId, projectId, source, "letter of intent status", { status, version: u.n });
    return (await q(`${LOI_SELECT} WHERE l.project_id = $1 AND l.property_key IS NOT DISTINCT FROM $2 ORDER BY l.n DESC`, [projectId, site ?? null])).map(loiOf);
  });
}

export const supportEmail = () => process.env.FACILITIES_SUPPORT_EMAIL?.trim().toLowerCase() || (/[^\s<]+@[^\s>]+/.exec(blankState().prework1.facilitiesContact)?.[0] ?? "").toLowerCase();
const supportGrantMessage = "Only the Teacher Leader who first opened this analysis can turn on sharing with Wildflower staff.";
const baseUrl = () => (process.env.APP_BASE_URL || "").replace(/\/$/, "");

/**
 * "Share with facilities support": saved materials are shared with Wildflower (if they weren't), the letter moves to
 * Sent to Wildflower, and facilities support gets an email with the link, so they see it before the landlord.
 */
export async function shareLoiWithSupport(userId: string, projectId: string, source: Source, site?: string): Promise<{ lois: Loi[]; shareWithWildflower: true; emailed: boolean }> {
  const done = await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "share the letter");
    const [last] = await q("SELECT id, n, status, google_doc_url FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $2 ORDER BY n DESC LIMIT 1", [projectId, site ?? null]);
    if (!last) throw new FacilitiesError("Save a letter of intent first.", 409);
    if (!p.share) {
      if (p.role !== "owner") throw new FacilitiesError(supportGrantMessage, 403);
      await q("UPDATE facilities_projects SET share_with_wildflower = true WHERE id = $1", [projectId]);
      await log(q, userId, projectId, source, "shared with Wildflower");
    }
    if (last.status === "Draft") await q("UPDATE facilities_lois SET status = 'Sent to Wildflower', updated_at = now() WHERE id = $1", [last.id]);
    await log(q, userId, projectId, source, "sent the letter of intent to facilities support", { version: last.n });
    const [me] = await q<{ email: string }>("SELECT wf_facilities_person($1, wf_me()) AS email", [projectId]);
    return { name: p.name, school: p.state.prework1.schoolName, version: last.n as number, doc: last.google_doc_url as string | null, from: me?.email ?? "", lois: (await q(`${LOI_SELECT} WHERE l.project_id = $1 AND l.property_key IS NOT DISTINCT FROM $2 ORDER BY l.n DESC`, [projectId, site ?? null])).map(loiOf) };
  });
  let emailed = false;
  const mail = supportMail(projectId, done, site);
  if (mail) {
    try {
      await sendMail(mail);
      emailed = true;
    } catch (e) { console.warn(`[facilities] could not email facilities support: ${(e as Error).message}`); }
  }
  return { lois: done.lois, shareWithWildflower: true, emailed };
}

/** The email facilities support gets when a letter is shared with them. Null when no address is set. */
function supportMail(projectId: string, done: { name: string; school: string; version: number; doc: string | null; from: string }, site?: string) {
  const to = supportEmail();
  if (!to) return null;
  const link = `${baseUrl()}/facilities/${projectId}?step=loi${site ? "&property=" + encodeURIComponent(site) : ""}&view=support`;
  const what = `${done.school || done.name}: letter of intent, version ${done.version}`;
  return {
    to, subject: `Letter of intent to review: ${done.school || done.name}`,
    text: `${done.from} sent you a letter of intent to look at before it goes to the landlord.\n\n${what}\n${link}${done.doc ? `\nGoogle Doc: ${done.doc}` : ""}\n`,
    html: `<p>${escapeHtml(done.from)} sent you a letter of intent to look at before it goes to the landlord.</p><p>${escapeHtml(what)}<br><a href="${escapeHtml(link)}">Open it in MyWildflower</a>${done.doc ? `<br><a href="${escapeHtml(done.doc)}">Open the Google Doc</a>` : ""}</p>`,
  };
}

/**
 * What "Share with facilities support" would do, without doing it: the email facilities support would get, whether
 * staff access to materials would turn on, and the letter's status change. For the connector's preview.
 */
export async function loiSharePreview(userId: string, projectId: string, site?: string) {
  const r = await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "share the letter");
    const [last] = await q("SELECT id, n, status, google_doc_url, updated_at FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $2 ORDER BY n DESC LIMIT 1", [projectId, site ?? null]);
    if (!last) throw new FacilitiesError("Save a letter of intent first.", 409);
    if (!p.share && p.role !== "owner") throw new FacilitiesError(supportGrantMessage, 403);
    const [me] = await q<{ email: string }>("SELECT wf_facilities_person($1, wf_me()) AS email", [projectId]);
    return { p, last, from: me?.email ?? "" };
  });
  const mail = supportMail(projectId, { name: r.p.name, school: r.p.state.prework1.schoolName, version: r.last.n, doc: r.last.google_doc_url, from: r.from }, site);
  return {
    version: { loi: r.last.id as string, n: r.last.n as number, status: r.last.status as string, doc: r.last.google_doc_url as string | null, shared: r.p.share, at: new Date(r.last.updated_at ?? 0).toISOString() },
    preview: {
      emails: mail ? [{ to: mail.to, subject: mail.subject, text: mail.text }] : [],
      alsoSharesProjectWithWildflower: !r.p.share || undefined,
      projectVisibility: r.p.share ? undefined : "Wildflower staff can read the saved letters, uploaded documents, reviews and questions in this analysis. The school’s search, private comparison notes and Planning stay restricted. Any details in the shared material will be visible.",
      letterStatusBecomes: r.last.status === "Draft" ? "Sent to Wildflower" : undefined,
      note: mail ? undefined : "No facilities support address is set, so nobody would be emailed.",
    },
  };
}

/**
 * "Send to Wildflower facilities support" for an LOI the school uploaded: its words are saved as the newest version of
 * the school's letter (unless they already are), then shared the same way as a letter made here.
 */
export async function shareUploadedLoi(userId: string, projectId: string, docId: string, source: Source, site?: string) {
  checkId(docId, "document");
  await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "share the letter");
    if (!p.share && p.role !== "owner") throw new FacilitiesError(supportGrantMessage, 403);
    const [d] = await q("SELECT filename, body FROM facilities_documents WHERE id = $1 AND project_id = $2 AND kind = 'school_loi' AND property_key IS NOT DISTINCT FROM $3", [docId, projectId, site ?? null]);
    if (!d) throw new FacilitiesError("No uploaded letter of intent with that id on this project.", 404);
    const body = String(d.body).replace(/\r\n/g, "\n").trim();
    if (body.length > 100_000) throw new FacilitiesError("That letter is longer than 100,000 characters. Send it to facilities support by email instead.");
    await q("SELECT id FROM facilities_projects WHERE id = $1 FOR UPDATE", [projectId]);
    const [last] = await q("SELECT n, status, body FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $2 ORDER BY n DESC LIMIT 1", [projectId, site ?? null]);
    if (last?.body !== body) {
      const n = await nextLetterNumber(q, projectId);
      await q("INSERT INTO facilities_lois(project_id, n, status, body, note, created_by, property_key) VALUES ($1, $2, 'Draft', $3, $4, wf_me(), $5)", [projectId, n, body, `Uploaded: ${String(d.filename).slice(0, 300)}`, site ?? null]);
      await log(q, userId, projectId, source, "saved a letter of intent", { version: n, note: "uploaded", filename: d.filename });
    }
  });
  return shareLoiWithSupport(userId, projectId, source, site);
}

/** "Fill in from the listing": only someone who may edit, with the AI switched on. Nothing is saved here. */
export async function readListingFor(userId: string, projectId: string, input: { url?: unknown; text?: unknown }) {
  await run(userId, async (q) => {
    const p = await project(q, projectId);
    mustEdit(p, "fill in from a listing");
    await mustHaveAi(q);
  });
  return readListing(input);
}

// ---------- sending a document from the person's device (through Claude) ----------

const UPLOAD_MINUTES = 30;
const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

/** A one-time link to upload one document to this project, for a person who may upload there now. */
export async function createUploadLink(userId: string, projectId: string, kind: string, base: string, site?: string): Promise<{ upload_link: string; good_for_minutes: number; kind: DocKind }> {
  if (!KINDS.includes(kind as DocKind)) throw new FacilitiesError("That isn't a kind of document the toolkit keeps.");
  await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "upload a document");
    await mustHaveAi(q);
  });
  const token = randomBytes(24).toString("base64url");
  await asSystem((q) => q("INSERT INTO facilities_upload_links (hash, user_id, project_id, kind, expires_at, property_key) VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5::int), $6)",
    [tokenHash(token), userId, projectId, kind, UPLOAD_MINUTES, site ?? null]));
  return { upload_link: `${base.replace(/\/$/, "")}/api/facilities/upload/${token}`, good_for_minutes: UPLOAD_MINUTES, kind: kind as DocKind };
}

/** The link's details if it can still be used: whose it is, the project and the kind of document. */
export async function uploadTicket(token: string) {
  const [t] = await asSystem((q) => q(`SELECT l.user_id, l.project_id, l.property_key, l.kind, s.name AS project_name
    FROM facilities_upload_links l JOIN facilities_projects p ON p.id = l.project_id
    JOIN mywildflower.schools s ON s.external_identifier::text = p.school_key AND s.fg_school_id = p.fg_search_school_id
      AND s.deleted_at IS NULL AND p.fg_window_id IS NOT NULL
    WHERE l.hash = $1 AND l.used_at IS NULL AND l.expires_at > now()`, [tokenHash(token)]));
  return t ? { propertyId: (t.property_key ?? undefined) as string | undefined, userId: t.user_id as string, projectId: t.project_id as string, kind: t.kind as DocKind, projectName: t.project_name as string, kindName: KIND_NAME[t.kind as DocKind] } : null;
}

/**
 * Use a link: the file is added as its person, under the project's own rules (as if uploaded on the page), and its
 * review starts. The link is claimed first so a double submit adds one document; it is given back if the file fails.
 */
export async function uploadWithLink(token: string, file: { buffer: Buffer; originalname: string }): Promise<Doc> {
  const t = await uploadTicket(token);
  if (!t) throw new FacilitiesError("This link has been used or has expired. Ask Claude for a new one.", 410);
  const [claimed] = await asSystem((q) => q("UPDATE facilities_upload_links SET used_at = now() WHERE hash = $1 AND used_at IS NULL RETURNING hash", [tokenHash(token)]));
  if (!claimed) throw new FacilitiesError("This link has been used or has expired. Ask Claude for a new one.", 410);
  try {
    const name = Buffer.from(file.originalname, "latin1").toString("utf8");
    const d = await addDocument(t.userId, t.projectId, t.kind, name, await textOf(file.buffer, name), "claude", t.propertyId);
    await asSystem((q) => q("UPDATE facilities_upload_links SET document_id = $2 WHERE hash = $1", [tokenHash(token), d.id]));
    return startReview(t.userId, t.projectId, d.id, "claude", t.propertyId);
  } catch (e) {
    await asSystem((q) => q("UPDATE facilities_upload_links SET used_at = NULL WHERE hash = $1 AND document_id IS NULL", [tokenHash(token)]));
    throw e;
  }
}

/** The newest version as an editable Google Doc, shared with the person who asked (and facilities support once the project is shared). */
export async function loiGoogleDoc(userId: string, projectId: string, source: Source, site?: string): Promise<Loi[]> {
  const ctx = await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "make the Google Doc");
    const [last] = await q("SELECT id, n, body, google_doc_url FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $2 ORDER BY n DESC LIMIT 1", [projectId, site ?? null]);
    if (!last) throw new FacilitiesError("Save a letter of intent first.", 409);
    const [me] = await q<{ email: string }>("SELECT wf_facilities_person($1, wf_me()) AS email", [projectId]);
    return { p, last, email: me?.email ?? "" };
  });
  if (ctx.last.google_doc_url) return listLois(userId, projectId, site);
  let url: string;
  try { url = await createDoc(`${ctx.p.state.prework1.schoolName || ctx.p.name}: letter of intent (version ${ctx.last.n})`, letterHtml(ctx.last.body), [ctx.email, ...(ctx.p.share ? [supportEmail()] : [])]); }
  catch (e) { if (e instanceof GdocError) throw new FacilitiesError(e.message, 409); throw e; }
  return run(userId, async (q) => {
    await q("UPDATE facilities_lois SET google_doc_url = $2, updated_at = now() WHERE id = $1", [ctx.last.id, url]);
    await log(q, userId, projectId, source, "made a Google Doc of the letter of intent", { version: ctx.last.n });
    return (await q(`${LOI_SELECT} WHERE l.project_id = $1 AND l.property_key IS NOT DISTINCT FROM $2 ORDER BY l.n DESC`, [projectId, site ?? null])).map(loiOf);
  });
}

// ---------- documents ----------

/** Reviews this process is running: document id → the attempt id that may save its result. */
const reviewing = new Map<string, string>();
export interface Doc { propertyId?: string; reviewRevision?: number; id: string; kind: DocKind; filename: string; chars: number; reviewStatus: "none" | "running" | "done" | "failed"; review: any | null; reviewError: string | null; reviewedAt: string | null; by: string; at: string; disclaimer?: string;
  /** When the latest review started (for "running for 2 minutes"). */
  reviewStartedAt: string | null;
  /** Still "running" past the review's deadline: it may be started again. */
  stuck: boolean }
const DOC_SELECT = "SELECT d.id, d.property_key, d.review_revision, d.kind, d.filename, length(d.body) AS chars, d.review_status, d.review_started_at, d.review, d.review_error, d.reviewed_at, d.uploaded_at, wf_facilities_person(d.project_id, d.uploaded_by) AS email FROM facilities_documents d";
// A review that hangs or is cut short (the server restarted) can't read "running" for ever: each run has a deadline
// (jobs.ts), a row running past it may be started again, and one left running too long is marked failed when read.
const pastDeadline = (startedAt: unknown) => !startedAt || Date.now() - new Date(startedAt as string).getTime() > limits.deadlineMs;
const docOf = (r: any): Doc => ({ propertyId: r.property_key ?? undefined, reviewRevision: r.review_revision ?? undefined, id: r.id, kind: r.kind, filename: r.filename, chars: Number(r.chars), reviewStatus: r.review_status, review: r.review, reviewError: r.review_error, reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null, by: r.email ?? "", at: new Date(r.uploaded_at).toISOString(),
  reviewStartedAt: r.review_started_at ? new Date(r.review_started_at).toISOString() : null, stuck: r.review_status === "running" && pastDeadline(r.review_started_at) });

export async function listDocuments(userId: string, projectId: string, site?: string): Promise<Doc[]> {
  checkId(projectId);
  await failStaleReviews(projectId);
  const d = await disclaimer();
  return run(userId, async (q) => { await checkMaterialAccess(q, projectId, site); return (await q(`${DOC_SELECT} WHERE d.project_id = $1 AND d.property_key IS NOT DISTINCT FROM $2 ORDER BY d.uploaded_at DESC`, [projectId, site ?? null])).map((r) => ({ ...docOf(r), disclaimer: d })); });
}

/** The words in a PDF, Word file or text file. */
export async function textOf(buf: Buffer, filename: string): Promise<string> {
  const ext = (filename.split(".").pop() ?? "").toLowerCase();
  let text: string;
  try {
    if (ext === "pdf" || buf.subarray(0, 4).toString() === "%PDF") text = (await (require("pdf-parse") as (b: Buffer) => Promise<{ text: string }>)(buf)).text;
    else if (ext === "docx") text = (await mammoth.extractRawText({ buffer: buf })).value;
    else if (ext === "txt" || ext === "md") text = buf.toString("utf8");
    else throw new FacilitiesError("Upload a PDF, a Word file (.docx) or a text file.");
  } catch (e) {
    if (e instanceof FacilitiesError) throw e;
    throw new FacilitiesError("MyWildflower couldn't read that file. Try saving it as a PDF again, or as a Word file.");
  }
  text = text.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 200) throw new FacilitiesError("There are almost no words in that file. If it is a scan (a photo of the pages), ask the landlord for the Word or PDF original.");
  return text.slice(0, 600_000);
}

export async function addDocument(userId: string, projectId: string, kind: string, filename: string, text: string, source: Source, site?: string): Promise<Doc> {
  if (!KINDS.includes(kind as DocKind)) throw new FacilitiesError("That isn't a kind of document the toolkit keeps.");
  const name = filename.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 300) || "document";
  return run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "upload a document");
    await mustHaveAi(q);
    const [{ count }] = await q<{ count: string }>("SELECT count(*) FROM facilities_documents WHERE project_id = $1", [projectId]);
    if (Number(count) >= 40) throw new FacilitiesError("This project already holds 40 documents. Remove one you no longer need first.", 409);
    const [r] = await q("INSERT INTO facilities_documents(project_id, kind, filename, body, uploaded_by, property_key) VALUES ($1, $2, $3, $4, wf_me(), $5) RETURNING id", [projectId, kind, name, text, site ?? null]);
    await log(q, userId, projectId, source, "uploaded a document", { kind, filename: name });
    return docOf((await q(`${DOC_SELECT} WHERE d.id = $1`, [r.id]))[0]);
  });
}

export async function removeDocument(userId: string, projectId: string, docId: string, source: Source, site?: string): Promise<{ removed: true }> {
  checkId(docId, "document");
  return run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "remove a document");
    const [r] = await q("DELETE FROM facilities_documents WHERE id = $1 AND project_id = $2 AND property_key IS NOT DISTINCT FROM $3 RETURNING filename, kind", [docId, projectId, site ?? null]);
    if (!r) throw new FacilitiesError("No document with that id on this project.", 404);
    await log(q, userId, projectId, source, "removed a document", { kind: r.kind, filename: r.filename });
    return { removed: true as const };
  });
}

/** The school's numbers and offer, in words, for the model. */
export function toolkitText(s: FacilitiesState, c: Computed): { toolkit: string; offer: string } {
  const sp = s.spaces[c.lease.selectedIndex];
  const L = c.lease, u = L.used;
  const toolkit = [
    `School: ${s.prework1.schoolName || "(not named yet)"}, ${searchJurisdiction(s) || "(search location not entered)"}. Program: ${s.prework1.program || "?"}. Type: ${s.prework1.schoolType || "?"}. Planned opening: ${s.prework1.openingDate || "?"}.`,
    `Children by year (1 to 5): ${s.school.children.map((x) => x ?? "?").join(", ")}. Year 1 tuition per child: ${s.school.tuition ?? "?"}.`,
    `Check annual base rent as a share of Year 5 operating expenses at full enrollment. Flag above 13% and more strongly toward 20%. Projected expenses are private to Planning. Do not infer affordability from revenue. Direct the team to the property comparison for their calculated share.`,
    sp?.address ? `Space ${L.selectedIndex + 1} on ${tab("afford")}. ${sp.sqft ?? "?"} sq ft. Lease type: ${sp.leaseType || "?"}. Asking rent: ${sp.askingRent ?? "?"} per sq ft per year. Zoning: ${sp.zoning || "?"}. Work the city requires: ${sp.cityWork || "?"}.` : `No space is picked on ${tab("afford")} yet.`,
    sp?.address ? `Numbers ${tab("afford")} is using: ${u.sqft} sq ft; rent ${u.rent} per sq ft per year; yearly increase ${(u.increase * 100).toFixed(1)}%; free rent ${u.freeMonths} months; lease ${u.leaseYears} years. Result: ${L.status || "?"}. ${L.message || ""}` : "",
    c.loi.push ? `The one thing to push on, by the toolkit's numbers: ${c.loi.push}` : "",
  ].filter(Boolean).join("\n");
  const offer = (CONTENT.loi.terms as any[]).map((t) => `${t.term}: ${s.loi.overrides[t.term]?.trim() || c.loi.terms[t.term] || t.offer || "(not set)"}`).join("\n");
  return { toolkit, offer };
}

/** The negotiation tracker on Making an offer, in words: what the school asked, the landlord's answer, what was agreed. */
export function trackerText(s: FacilitiesState): string {
  const terms: string[] = CONTENT.loi.tracker ?? [];
  return s.loi.tracker.map((x, k) => ({ term: terms[k], ...x }))
    .filter((x) => x.term && (x.asked.trim() || x.response.trim() || x.agreed.trim()))
    .map((x) => `${x.term}: asked ${x.asked.trim() || "(blank)"}; landlord ${x.response.trim() || "(blank)"}; agreed ${x.agreed.trim() || "(not yet)"}`).join("\n");
}

/** The school's must-haves (Prework 2 and the state's licensing rules there), in words, for an LOI review. */
export function mustHavesText(s: FacilitiesState): string {
  const rows = s.prework2.requirements.filter((r) => r.name.trim() && /must/i.test(r.kind));
  const lic = (CONTENT.prework2.licensing as any[]).map((l, i) => ({ q: String(l.topic ?? ""), a: s.prework2.licensing[i]?.answer ?? "" })).filter((x) => x.q && x.a.trim());
  return [
    ...rows.map((r) => `- ${r.name}${r.sqft ? ` (${r.sqft} sq ft)` : ""}${r.notes ? `: ${r.notes}` : ""}`),
    ...lic.map((x) => `- Licensing, ${x.q.toLowerCase()}: ${x.a}`),
  ].join("\n").slice(0, 8000);
}

/**
 * Start the review of an uploaded document. It runs after this returns (a long lease takes a minute or two);
 * the document's reviewStatus says when it is done. A review still "running" past its deadline, or failed, can be
 * started again: the new attempt is the only one that may save.
 */
export async function startReview(userId: string, projectId: string, docId: string, source: Source, site?: string): Promise<Doc> {
  checkId(docId, "document");
  checkId(projectId);
  await failStaleReviews(projectId);
  const attempt = randomUUID();
  const ctx = await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "ask for a review");
    await mustHaveAi(q);
    const [d] = await q("SELECT id, kind, body, review_status, review_started_at FROM facilities_documents WHERE id = $1 AND project_id = $2 AND property_key IS NOT DISTINCT FROM $3 FOR UPDATE", [docId, projectId, site ?? null]);
    if (!d) throw new FacilitiesError("No document with that id on this project.", 404);
    if (d.review_status === "running" && !pastDeadline(d.review_started_at)) return null;
    await q("UPDATE facilities_documents SET review_status = 'running', review_error = NULL, review_started_at = now(), review_attempt = $2, review_revision = $3 WHERE id = $1", [docId, attempt, p.revision]);
    await log(q, userId, projectId, source, "asked for a document review", { kind: d.kind });
    return { p, d };
  });
  if (ctx) {
    reviewing.set(docId, attempt);
    const t0 = Date.now();
    console.log(`[facilities] review started: ${ctx.d.kind} (${docId}, attempt ${attempt}, model ${ai.model()})`);
    void (async () => {
      let review: unknown = null, error: string | null = null;
      try {
        review = await withDeadline((async () => {
          const { playbook, lessons } = await guidanceForModel();
          const { toolkit, offer } = toolkitText(ctx.p.state, computeAll(ctx.p.state));
          const kind = ctx.d.kind as DocKind, document = ctx.d.body as string;
          const response = kind === "landlord_loi" ? await ai.reviewLandlordLoi({ playbook, lessons, toolkit, offer, document })
            : kind === "school_loi" ? await ai.reviewSchoolLoi({ playbook, lessons, toolkit, offer, mustHaves: mustHavesText(ctx.p.state), document })
            : kind === "draft_lease" ? await ai.reviewDraftLease({ playbook, lessons, toolkit, document, offer, agreed: trackerText(ctx.p.state) })
              : await ai.reviewSignedLease({ playbook, lessons, toolkit, document });
          const { lesson, ...r }: any = response;
          await suggestLesson(kind, projectId, lesson);
          // A net under the model: the document's own words can raise the flag too.
          const net = ai.netReasons(document.slice(0, 200_000)).filter((x) => kind !== "signed_lease" || !/guarantee/i.test(x));
          const modelReasons: string[] = r.escalate?.needed ? r.escalate.reasons ?? [] : [];
          const ruleReasons = kind === "signed_lease" ? [] : net;
          const reasons = Array.from(new Set([...modelReasons, ...ruleReasons]));
          const audit = { trace: ai.traceFor(response), attempt, rules: "document-escalation-v1",
            sources: reasons.map(reason => ({ model: modelReasons.includes(reason), rule: ruleReasons.includes(reason) })) };
          return { ...r, audit, escalate: { needed: reasons.length > 0, reasons } };
        })(), limits.deadlineMs, `The review took longer than ${minutes(limits.deadlineMs)} minutes, so it was stopped. Please run it again.`);
      } catch (e: any) {
        error = e instanceof ai.AiError || e instanceof DeadlineError ? e.message : "The review didn't work this time. Please try again.";
        if (!(e instanceof ai.AiError)) console.error("[facilities] review failed:", e?.message ?? e);
      }
      try {
        // Only this attempt may save: a newer start (Run it again) or a stale mark has moved the row on.
        const saved = await asUser(userId, (q) => q("UPDATE facilities_documents SET review_status = $2, review = $3, review_error = $4, reviewed_at = now() WHERE id = $1 AND review_attempt = $5 RETURNING id",
          [docId, error ? "failed" : "done", review ? JSON.stringify(review) : null, error, attempt]));
        console.log(`[facilities] review ${error ? "failed" : "done"}: ${ctx.d.kind} (${docId}) after ${Math.round((Date.now() - t0) / 1000)} s${saved.length ? "" : "; not saved, a newer attempt replaced it"}${error ? `: ${error}` : ""}`);
      } catch (e: any) { console.error("[facilities] could not save a review:", e?.message ?? e); }
      finally { if (reviewing.get(docId) === attempt) reviewing.delete(docId); }
    })();
  }
  const d = await disclaimer();
  return run(userId, async (q) => ({ ...docOf((await q(`${DOC_SELECT} WHERE d.id = $1`, [docId]))[0]), disclaimer: d }));
}
/**
 * "Share with Wildflower facilities support" for a draft lease check: the same as sharing a letter of intent. The
 * materials are shared with Wildflower, facilities support gets an email
 * with the link and the review's short summary, and the review records when it was shared.
 */
export async function shareDocumentWithSupport(userId: string, projectId: string, docId: string, source: Source, site?: string): Promise<{ doc: Doc; shareWithWildflower: true; emailed: boolean }> {
  checkId(docId, "document");
  const done = await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    mustEdit(p, "share a lease check");
    const [d] = await q("SELECT id, kind, filename, review_status, review FROM facilities_documents WHERE id = $1 AND project_id = $2 AND property_key IS NOT DISTINCT FROM $3", [docId, projectId, site ?? null]);
    if (!d) throw new FacilitiesError("No document with that id on this project.", 404);
    if (d.review_status !== "done" || !d.review) throw new FacilitiesError("Wait for the check to finish first.", 409);
    if (!p.share) {
      if (p.role !== "owner") throw new FacilitiesError(supportGrantMessage, 403);
      await q("UPDATE facilities_projects SET share_with_wildflower = true WHERE id = $1", [projectId]);
      await log(q, userId, projectId, source, "shared with Wildflower");
    }
    const [me] = await q<{ email: string }>("SELECT wf_facilities_person($1, wf_me()) AS email", [projectId]);
    await q("UPDATE facilities_documents SET review = review || jsonb_build_object('sharedAt', now(), 'sharedBy', $2::text) WHERE id = $1", [docId, me?.email ?? ""]);
    await log(q, userId, projectId, source, "sent a document check to facilities support", { kind: d.kind, filename: d.filename });
    return { name: p.name, school: p.state.prework1.schoolName, kind: d.kind as DocKind, filename: d.filename as string, summary: String(d.review.plainSummary || d.review.summary || ""), from: me?.email ?? "" };
  });
  let emailed = false;
  const to = supportEmail();
  if (to) {
    const step = done.kind === "landlord_loi" || done.kind === "school_loi" ? "loi" : "lease";
    const link = `${baseUrl()}/facilities/${projectId}?step=${step}${site ? "&property=" + encodeURIComponent(site) : ""}&view=support`;
    const what = `${done.school || done.name}: ${KIND_NAME[done.kind].toLowerCase()} (${done.filename})`;
    try {
      await sendMail({
        to, subject: `${done.kind === "draft_lease" ? "Draft lease" : "Document"} to look at: ${done.school || done.name}`,
        text: `${done.from} sent you the toolkit's AI check of ${what}.\n\n${done.summary ? `${done.summary}\n\n` : ""}${link}\n`,
        html: `<p>${escapeHtml(done.from)} sent you the toolkit's AI check of ${escapeHtml(what)}.</p>${done.summary ? `<p>${escapeHtml(done.summary)}</p>` : ""}<p><a href="${escapeHtml(link)}">Open it in MyWildflower</a></p>`,
      });
      emailed = true;
    } catch (e) { console.warn(`[facilities] could not email facilities support: ${(e as Error).message}`); }
  }
  const d = await disclaimer();
  const doc = await run(userId, async (q) => ({ ...docOf((await q(`${DOC_SELECT} WHERE d.id = $1`, [docId]))[0]), disclaimer: d }));
  return { doc, shareWithWildflower: true, emailed };
}

/** For tests: wait until no review is running. */
export async function reviewsSettled(): Promise<void> { while (reviewing.size) await new Promise((r) => setTimeout(r, 20)); }

// ---------- the question box ----------

/** quotes: the words the answer drew on (kept for older callers); sources: the same, each with where it is. */
export interface Asked { id: string; step: "loi" | "lease"; question: string; answer: string; quotes: string[]; sources: ai.AnswerSource[]; escalated: boolean; reasons: string[]; flagged: boolean; flagNote: string; by: string; at: string; disclaimer: string; project?: string }
const askedOf = (r: any, d: string): Asked => ({ id: r.id, step: r.step, question: r.question, answer: r.answer, quotes: ai.answerSources(r.quotes).map((x) => x.text), sources: ai.answerSources(r.quotes), escalated: r.escalated, reasons: r.reasons ?? [], flagged: r.flagged, flagNote: r.flag_note, by: r.email ?? "", at: new Date(r.asked_at).toISOString(), disclaimer: d, ...(r.project_name ? { project: r.project_name } : {}) });
const Q_SELECT = "SELECT x.*, wf_facilities_person(x.project_id, x.asked_by) AS email FROM facilities_questions x";

export async function ask(userId: string, projectId: string, step: string, question: string, source: Source, site?: string): Promise<Asked> {
  if (step !== "loi" && step !== "lease") throw new FacilitiesError(`Questions are asked on ${tab("loi")} or ${tab("lease")}.`);
  const text = question.trim();
  if (!text) throw new FacilitiesError("Type a question first.");
  if (text.length > 2000) throw new FacilitiesError("That question is longer than 2,000 characters.");
  const ctx = await run(userId, async (q) => {
    const p = await project(q, projectId, site);
    if (!p.role) throw new FacilitiesError("No facilities project with that id that you can see.", 404);
    await mustHaveAi(q);
    const [{ count }] = await q<{ count: string }>("SELECT count(*) FROM facilities_questions WHERE project_id = $1 AND asked_at > now() - interval '1 day'", [projectId]);
    if (Number(count) >= 60) throw new FacilitiesError("That's a lot of questions for one day. Try again tomorrow, or ask Wildflower facilities support.", 409);
    // The newest of each kind of document that belongs to this step.
    const kinds = step === "loi" ? ["landlord_loi", "school_loi"] : ["draft_lease", "signed_lease", "landlord_loi"];
    const docs = await q<{ kind: DocKind; body: string }>("SELECT DISTINCT ON (kind) kind, body FROM facilities_documents WHERE project_id = $1 AND kind = ANY($2) AND property_key IS NOT DISTINCT FROM $3 ORDER BY kind, uploaded_at DESC", [projectId, kinds, site ?? null]);
    const [loi] = await q<{ body: string }>("SELECT body FROM facilities_lois WHERE project_id = $1 AND property_key IS NOT DISTINCT FROM $2 ORDER BY n DESC LIMIT 1", [projectId, site ?? null]);
    return { p, docs, loi: loi?.body ?? null };
  });
  const g = await guidanceForModel();
  const t = toolkitText(ctx.p.state, computeAll(ctx.p.state)), offer = t.offer;
  const others = await otherSchoolsText(ctx.p.state).catch(() => "");
  const toolkit = others ? `${t.toolkit}\n\n${others}` : t.toolkit;
  const documents = [
    ...(ctx.loi ? [{ title: "The school's own letter of intent (newest version)", text: ctx.loi }] : []),
    ...ctx.docs.map((d) => ({ title: KIND_NAME[d.kind], text: d.body })),
  ];
  let a: ai.Answer;
  try { a = await ai.answerQuestion({ playbook: g.playbook, lessons: g.lessons, toolkit, offer, step, documents, question: text }); }
  catch (e) { if (e instanceof ai.AiError) throw new FacilitiesError(e.message, 409); throw e; }
  const reasons = Array.from(new Set([...(a.escalate?.needed ? a.escalate.reasons ?? [] : []), ...ai.netReasons(text)])).slice(0, 8);
  return run(userId, async (q) => {
    const [r] = await q("INSERT INTO facilities_questions(project_id, step, question, answer, quotes, escalated, reasons, asked_by, property_key) VALUES ($1, $2, $3, $4, $5, $6, $7, wf_me(), $8) RETURNING id",
      [projectId, step, text, String(a.answer ?? "").slice(0, 20_000), JSON.stringify(ai.answerSources((a as any).sources ?? (a as any).quotes).slice(0, 12)), reasons.length > 0, JSON.stringify(reasons), site ?? null]);
    return askedOf((await q(`${Q_SELECT} WHERE x.id = $1`, [r.id]))[0], g.disclaimer);
  });
}

export async function listQuestions(userId: string, projectId: string, step?: string, site?: string): Promise<Asked[]> {
  const d = await disclaimer();
  return run(userId, async (q) => {
    await checkMaterialAccess(q, projectId, site);
    return (await q(`${Q_SELECT} WHERE x.project_id = $1 AND x.property_key IS NOT DISTINCT FROM $3 ${step === "loi" || step === "lease" ? "AND x.step = $2" : "AND $2::text IS NULL"} ORDER BY x.asked_at DESC LIMIT 50`, [projectId, step === "loi" || step === "lease" ? step : null, site ?? null])).map((r) => askedOf(r, d));
  });
}

/** "This answer wasn't right": facilities support reads the flagged ones. */
export async function flagAnswer(userId: string, projectId: string, questionId: string, flagged: boolean, note: string, site?: string): Promise<{ flagged: boolean }> {
  checkId(questionId, "question");
  return run(userId, async (q) => {
    await checkMaterialAccess(q, projectId, site);
    const [r] = await q("UPDATE facilities_questions SET flagged = $3, flag_note = $4, flagged_by = CASE WHEN $3 THEN wf_me() END, flagged_at = CASE WHEN $3 THEN now() END WHERE id = $1 AND project_id = $2 AND property_key IS NOT DISTINCT FROM $5 RETURNING id, question, answer, (SELECT flagged FROM facilities_questions o WHERE o.id = $1) AS was", [questionId, projectId, flagged, flagged ? note.trim().slice(0, 1000) : "", site ?? null]);
    if (!r) throw new FacilitiesError("No question with that id on this project.", 404);
    // A new flag may hold a lesson for the playbook; facilities support decides. Runs after this returns.
    if (flagged && !r.was && ai.aiConfigured()) {
      void (async () => {
        const g = await guidanceForModel();
        await suggestLesson("flagged_answer", projectId, await ai.lessonFromFlag({ playbook: g.playbook, lessons: g.lessons, question: r.question, answer: r.answer, flagNote: note.trim() }));
      })().catch((e) => console.warn(`[facilities] no lesson from a flag: ${e?.message ?? e}`));
    }
    return { flagged };
  });
}

/** For staff: recent questions and answers on the projects schools have shared with Wildflower, flagged ones first. */
export async function staffQuestions(userId: string): Promise<Asked[]> {
  await getGuidance(userId); // staff only
  const d = await disclaimer();
  return run(userId, async (q) => (await q(`SELECT x.*, wf_facilities_person(x.project_id, x.asked_by) AS email, wf_facilities_school_name(p.id) AS project_name FROM facilities_questions x JOIN facilities_projects p ON p.id = x.project_id
                                            WHERE p.share_with_wildflower ORDER BY x.flagged DESC, x.asked_at DESC LIMIT 200`)).map((r) => askedOf(r, d)));
}
