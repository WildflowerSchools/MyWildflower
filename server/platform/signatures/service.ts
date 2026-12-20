// Signatures: agreements a school signs through SignWell (the membership agreement first), sent from a
// SignWell template inside MyWildflower. Who may see or send what is decided in Postgres
// (sql/017_signatures.sql). Status comes from SignWell: its webhook, or a refresh when a page is opened.
// When everyone has signed, the signed PDF is filed in the school's documents (its Google Drive folder).
//
// Status changes are written with asSystem, by the server only, and always from what SignWell itself
// says about the document (a webhook only tells us which document to look at again).

import { asSystem, asUser, type Q } from "../db";
import { allowedEmails, isStaging } from "../../staging";
import * as g from "../docs/google";
import { documentAccess } from "../docs/access";
import { schoolFolder } from "../docs/service";
import * as sw from "./signwell";

export class SignError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Person { userId: string; email: string; name?: string | null }

const FINAL = ["completed", "declined", "canceled", "expired", "failed"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const run = <T>(userId: string, fn: (q: Q) => Promise<T>) => asUser(userId, fn);

async function roles(q: Q) {
  const [r] = await q<{ admin: boolean; support: boolean }>("SELECT wf_is_feedback_admin() AS admin, wf_is_support_team() AS support");
  return { admin: !!r?.admin, support: !!r?.support };
}

function shapeTemplate(t: any, admin: boolean) {
  return {
    key: t.key, title: t.title, about: t.about, placeholders: t.placeholders, sentBy: t.sent_by, position: t.position, active: t.active,
    ...(admin ? { signwellTemplateId: t.signwell_template_id, schoolNameField: t.school_name_field } : {}),
  };
}
function shapeRequest(r: any) {
  return {
    id: r.id, schoolKey: r.school_key, schoolName: r.school_name, templateKey: r.template_key, title: r.title, status: r.status,
    testMode: r.test_mode, recipients: r.recipients ?? [], createdAt: r.created_at, updatedAt: r.updated_at, completedAt: r.completed_at,
    signedFileUrl: r.signed_file_id ? `https://drive.google.com/file/d/${r.signed_file_id}/view` : null,
    sent: !!r.signwell_document_id,
  };
}

/* ---------- templates (administrators) ---------- */

export async function listTemplates(userId: string) {
  return run(userId, async (q) => {
    const me = await roles(q);
    const rows = await q("SELECT * FROM signing_templates ORDER BY position, title");
    return {
      canEdit: me.admin, canSendAll: me.support,
      signWellConnected: sw.signWellConfigured(), testMode: !sw.liveMode(),
      templates: rows.filter((t) => me.admin || t.active).map((t) => shapeTemplate(t, me.admin)),
    };
  });
}

export async function saveTemplate(userId: string, key: string, b: any) {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(key)) throw new SignError(400, "The key is a short name of lowercase letters, numbers and dashes.");
  const templateId = String(b.signwellTemplateId ?? "").trim().replace(/^.*\/(?:templates|document_templates)\//, "").replace(/[/?#].*$/, "");
  if (!/^[A-Za-z0-9_-]{6,100}$/.test(templateId)) throw new SignError(400, "Paste the SignWell template's id.");
  const title = String(b.title ?? "").trim();
  if (!title || title.length > 200) throw new SignError(400, "The template needs a title (200 characters at most).");
  const field = String(b.schoolNameField ?? "").trim();
  if (field && !/^[A-Za-z0-9_.-]{1,100}$/.test(field)) throw new SignError(400, "The school name field is the field's API id in SignWell (letters, numbers, _ . -).");
  await run(userId, async (q) => {
    if (!(await roles(q)).admin) throw new SignError(403, "Only MyWildflower administrators change the signing templates.");
  });
  // The signer roles come from SignWell when it can be reached, so they always match the template.
  let placeholders = (Array.isArray(b.placeholders) ? b.placeholders : String(b.placeholders ?? "").split(","))
    .map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 10);
  if (sw.signWellConfigured()) {
    const t = await sw.templatePlaceholders(templateId);
    if (t.placeholders.length) placeholders = t.placeholders.slice(0, 10);
  }
  if (!placeholders.length) throw new SignError(400, "List the template's signer roles (its placeholders), e.g. School, Wildflower.");
  await run(userId, (q) => q(
    `INSERT INTO signing_templates (key, title, about, signwell_template_id, placeholders, school_name_field, sent_by, position, active, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, about = EXCLUDED.about, signwell_template_id = EXCLUDED.signwell_template_id,
       placeholders = EXCLUDED.placeholders, school_name_field = EXCLUDED.school_name_field, sent_by = EXCLUDED.sent_by,
       position = EXCLUDED.position, active = EXCLUDED.active, updated_at = now()`,
    [key, title, String(b.about ?? "").slice(0, 1000), templateId, placeholders, field || null, b.sentBy === "school" ? "school" : "wildflower",
      Number.isFinite(+b.position) ? Math.trunc(+b.position) : 100, b.active !== false]));
  return listTemplates(userId);
}

export async function deleteTemplate(userId: string, key: string) {
  await run(userId, async (q) => {
    if (!(await roles(q)).admin) throw new SignError(403, "Only MyWildflower administrators change the signing templates.");
    await q("DELETE FROM signing_templates WHERE key = $1", [key]);
  });
  return listTemplates(userId);
}

/* ---------- a school's requests ---------- */

async function canSee(q: Q, schoolKey: string, write = false) {
  const access = await documentAccess(q, schoolKey);
  if (write ? !access.write : !access.read) throw new SignError(403, access.combined ? "You do not have permission for this agreement action." : "You can only see your own school's agreements.");
  return access;
}

/** A school's signature requests, newest first. Open ones not heard about lately are checked with SignWell. */
export async function listRequests(userId: string, schoolKey: string) {
  if (!schoolKey) throw new SignError(400, "Which school?");
  const { rows, me, templates, access } = await run(userId, async (q) => {
    const access = await canSee(q, schoolKey);
    return {
      access,
      me: access.combined ? { support: false } : await roles(q),
      rows: await q("SELECT * FROM signature_requests WHERE school_key = $1 ORDER BY created_at DESC", [schoolKey]),
      templates: await q("SELECT * FROM signing_templates WHERE active ORDER BY position, title"),
    };
  });
  if (access.write && sw.signWellConfigured()) {
    const stale = rows.filter((r) => r.signwell_document_id && !FINAL.includes(r.status) && Date.now() - new Date(r.updated_at).getTime() > 60_000).slice(0, 8);
    await Promise.all(stale.map((r) => refreshRow(r).catch((e) => console.warn(`[signatures] refresh failed: ${e.message}`))));
  }
  const fresh = await run(userId, (q) => q("SELECT * FROM signature_requests WHERE school_key = $1 ORDER BY created_at DESC", [schoolKey]));
  return {
    requests: fresh.map(shapeRequest),
    templates: !access.write ? [] : templates.filter((t) => me.support || t.sent_by === "school").map((t) => shapeTemplate(t, false)),
    canSendAll: me.support, signWellConnected: sw.signWellConfigured(), testMode: !sw.liveMode(),
  };
}

/** Send a template to its signers: { schoolKey, schoolName?, templateKey, signers: { <placeholder>: { name, email } }, message? }. */
export async function send(who: Person, b: any) {
  const schoolKey = typeof b.schoolKey === "string" ? b.schoolKey.trim() : "";
  if (!schoolKey) throw new SignError(400, "Which school is this for?");
  const schoolName = typeof b.schoolName === "string" ? b.schoolName.trim().slice(0, 300) : "";
  if (!sw.signWellConfigured()) throw new SignError(503, "SignWell isn't connected to MyWildflower yet.");

  const [template] = await run(who.userId, async (q) => {
    await canSee(q, schoolKey, true);
    return q("SELECT * FROM signing_templates WHERE key = $1 AND active", [String(b.templateKey ?? "")]);
  });
  if (!template) throw new SignError(404, "That agreement isn't available.");

  const signers = (template.placeholders as string[]).map((placeholder, i) => {
    const s = b.signers?.[placeholder] ?? {};
    const name = String(s.name ?? "").trim().slice(0, 200), email = String(s.email ?? "").trim().toLowerCase();
    if (!name || !EMAIL.test(email)) throw new SignError(400, `Give a name and email address for "${placeholder}".`);
    return { id: String(i + 1), placeholder, name, email };
  });
  if (isStaging()) {
    const ok = allowedEmails();
    const out = signers.filter((s) => !ok.has(s.email));
    if (out.length) throw new SignError(400, "This is the staging copy: agreements only go to the addresses on its test list.");
  }

  const title = `${schoolName ? `${schoolName}: ` : ""}${template.title}`.slice(0, 300);
  const recipients = signers.map((s) => ({ placeholder: s.placeholder, name: s.name, email: s.email, status: "sent", signedAt: null, viewedAt: null }));
  let row: any;
  try {
    [row] = await run(who.userId, (q) => q(
      `INSERT INTO signature_requests (school_key, school_name, template_key, title, test_mode, recipients, requested_by)
       VALUES ($1, $2, $3, $4, $5, $6, wf_me()) RETURNING *`,
      [schoolKey, schoolName || null, template.key, title, !sw.liveMode(), JSON.stringify(recipients)]));
  } catch (e: any) {
    if (/row-level security/i.test(e?.message ?? "")) throw new SignError(403, "Wildflower sends this agreement; ask your partner or the support team.");
    throw e;
  }

  let doc: sw.SwDocument;
  try {
    doc = await sw.createFromTemplate({
      templateId: template.signwell_template_id, name: title, recipients: signers, message: typeof b.message === "string" ? b.message.slice(0, 1000) : undefined,
      fields: template.school_name_field && schoolName ? [{ api_id: template.school_name_field, value: schoolName }] : undefined,
      metadata: { mywildflower_request: row.id, school_key: schoolKey },
    });
  } catch (e) {
    await asSystem((q) => q("UPDATE signature_requests SET status = 'failed', updated_at = now() WHERE id = $1", [row.id]));
    throw e;
  }
  const [saved] = await asSystem((q) => q(
    "UPDATE signature_requests SET signwell_document_id = $2, recipients = $3, updated_at = now() WHERE id = $1 RETURNING *",
    [row.id, doc.id, JSON.stringify(mergeRecipients(recipients, doc))]));
  return { request: shapeRequest(saved) };
}

function mergeRecipients(ours: any[], doc: sw.SwDocument) {
  const theirs = doc.recipients ?? [];
  return ours.map((r, i) => {
    const t = theirs.find((x) => x.placeholder_name === r.placeholder) ?? theirs.find((x) => x.email?.toLowerCase() === r.email) ?? theirs[i];
    if (!t) return r;
    const status = t.signed_at || /signed|completed/i.test(t.status ?? "") ? "signed" : t.viewed_at || /viewed/i.test(t.status ?? "") ? "viewed" : r.status;
    return { ...r, status, signedAt: t.signed_at ?? r.signedAt ?? null, viewedAt: t.viewed_at ?? r.viewedAt ?? null };
  });
}

/** Read the document from SignWell again and record where it stands; file the signed copy when it is done. */
async function refreshRow(row: any) {
  const doc = await sw.getDocument(row.signwell_document_id);
  const status = sw.statusOf(doc);
  const [saved] = await asSystem((q) => q(
    `UPDATE signature_requests SET status = $2, recipients = $3, updated_at = now(),
       completed_at = CASE WHEN $2 = 'completed' THEN coalesce(completed_at, now()) ELSE completed_at END
     WHERE id = $1 RETURNING *`,
    [row.id, status, JSON.stringify(mergeRecipients(row.recipients ?? [], doc))]));
  if (saved.status === "completed" && !saved.signed_file_id) {
    await fileSigned(saved).catch((e) => console.warn(`[signatures] could not file the signed copy: ${e.message}`));
    const [after] = await asSystem((q) => q("SELECT * FROM signature_requests WHERE id = $1", [row.id]));
    return after;
  }
  return saved;
}

/** Put the signed PDF in the school's Drive folder and its documents list, shared with the school's people. */
async function fileSigned(row: any) {
  if (!g.driveConfigured()) return;
  const url = await sw.completedPdfUrl(row.signwell_document_id);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`the signed copy could not be downloaded (${r.status})`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const folder = await schoolFolder(row.school_key, row.school_name ?? "");
  const file = await g.uploadFile(`${row.title} (signed ${new Date().toISOString().slice(0, 10)}).pdf`, "application/pdf", bytes, folder);
  // Claim it first, so two refreshes at once file one copy.
  const [claimed] = await asSystem((q) => q("UPDATE signature_requests SET signed_file_id = $2 WHERE id = $1 AND signed_file_id IS NULL RETURNING id", [row.id, file.id]));
  if (!claimed) return;
  await asSystem((q) => q(
    `INSERT INTO school_documents (school_key, school_name, title, google_file_id, kind, made_by_app, created_by)
     VALUES ($1, $2, $3, $4, 'file', true, $5) ON CONFLICT (school_key, google_file_id) DO NOTHING`,
    [row.school_key, row.school_name, `${row.title} (signed)`.slice(0, 300), file.id, row.requested_by]));
  const team = await run(row.requested_by, (q) => q<{ e: string }>("SELECT e FROM wf_school_team_emails($1) e", [row.school_key])).catch(() => []);
  await g.shareWith(file.id, team.map((t) => t.e));
}

async function visibleRow(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new SignError(404, "No such agreement.");
  const [row] = await run(userId, (q) => q("SELECT * FROM signature_requests WHERE id = $1", [id]));
  if (!row) throw new SignError(404, "No such agreement, or it isn't one of your school's.");
  return row;
}

export async function refresh(userId: string, id: string) {
  const row = await visibleRow(userId, id);
  if (!row.signwell_document_id) return { request: shapeRequest(row) };
  await run(userId, (q) => canSee(q, row.school_key, true));
  return { request: shapeRequest(await refreshRow(row)) };
}

/** Only the support team, or the person who sent it, may nudge or cancel. */
async function mayManage(who: Person, row: any) {
  const me = await run(who.userId, async (q) => {
    const access = await canSee(q, row.school_key, true);
    return access.combined ? { support: false } : roles(q);
  });
  if (!me.support && row.requested_by !== who.userId) throw new SignError(403, "Only the person who sent this, or the support team, can do that.");
  if (!row.signwell_document_id || FINAL.includes(row.status)) throw new SignError(409, "This agreement isn't waiting on anyone.");
}

export async function remind(who: Person, id: string) {
  const row = await visibleRow(who.userId, id);
  await mayManage(who, row);
  await sw.remind(row.signwell_document_id);
  return { reminded: true };
}

export async function cancel(who: Person, id: string) {
  const row = await visibleRow(who.userId, id);
  await mayManage(who, row);
  await sw.cancel(row.signwell_document_id);
  const [saved] = await asSystem((q) => q("UPDATE signature_requests SET status = 'canceled', updated_at = now() WHERE id = $1 RETURNING *", [row.id]));
  return { request: shapeRequest(saved) };
}

/** A short-lived link to the signed PDF in SignWell. */
export async function signedPdf(userId: string, id: string) {
  const row = await visibleRow(userId, id);
  if (row.status !== "completed") throw new SignError(409, "It isn't signed by everyone yet.");
  return { url: await sw.completedPdfUrl(row.signwell_document_id) };
}

/** SignWell's webhook. Checked with its signature; then the document is read again from SignWell. */
export async function webhook(body: any): Promise<{ ok: boolean; status: number }> {
  if (!process.env.SIGNWELL_WEBHOOK_ID?.trim()) return { ok: false, status: 503 };
  if (!sw.verifyEvent(body?.event)) return { ok: false, status: 401 };
  const docId = String(body?.data?.object?.id ?? "");
  if (!/^[A-Za-z0-9_-]{6,100}$/.test(docId)) return { ok: true, status: 200 };
  const [row] = await asSystem((q) => q("SELECT * FROM signature_requests WHERE signwell_document_id = $1", [docId]));
  if (row) await refreshRow(row);
  return { ok: true, status: 200 };
}
