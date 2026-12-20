// School documents: a school's own Google Docs, Sheets and Slides, made from Wildflower templates or
// linked from Drive, opened and edited inside MyWildflower. Who may see or add what is decided in
// Postgres (sql/012_school_docs.sql); the files themselves live in Google Drive (./google.ts).

import { asSystem, asUser, type Q } from "../db";
import * as g from "./google";
import { documentAccess } from "./access";
import { PREFILLS, prefillCopy, type Prefill } from "./prefill";

export class DocsError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export interface Person { userId: string; email: string; name?: string | null }

const STAGES = ["visioning", "planning", "startup", "open"] as const;
const KINDS = ["document", "spreadsheets", "presentation"] as const;
const run = <T>(userId: string, fn: (q: Q) => Promise<T>) => asUser(userId, fn);

function shapeTemplate(t: any) {
  return { key: t.key, title: t.title, about: t.about, kind: t.kind, stages: t.stages, position: t.position, active: t.active, googleFileId: t.google_file_id, prefill: t.prefill ?? null };
}
function shapeDoc(d: any, file?: g.DriveFile | null) {
  return {
    id: d.id, schoolKey: d.school_key, schoolName: d.school_name, templateKey: d.template_key, title: d.title,
    kind: d.kind, googleFileId: d.google_file_id, madeByApp: d.made_by_app, createdAt: d.created_at,
    url: `https://docs.google.com/${d.kind === "file" ? "file" : d.kind}/d/${d.google_file_id}/edit`,
    editedAt: file?.modifiedTime ?? null, editedBy: file?.lastModifyingUser?.displayName ?? null,
    reachable: file === undefined ? null : !!file,
  };
}

/** Templates people can start from (administrators also see the switched-off ones, and the Drive file ids). */
export async function listTemplates(userId: string) {
  return run(userId, async (q) => {
    const [me] = await q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin");
    const rows = await q("SELECT * FROM school_doc_templates ORDER BY position, title");
    return {
      canEdit: !!me?.admin,
      templates: rows.filter((t) => me?.admin || t.active).map((t) => {
        const s = shapeTemplate(t);
        return me?.admin ? s : { ...s, googleFileId: undefined };
      }),
    };
  });
}

export async function saveTemplate(userId: string, key: string, b: any) {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(key)) throw new DocsError(400, "The key is a short name of lowercase letters, numbers and dashes.");
  const fileId = g.fileIdFrom(String(b.link ?? b.googleFileId ?? ""));
  if (!fileId) throw new DocsError(400, "Paste the template's Google Docs, Sheets or Slides link.");
  const title = String(b.title ?? "").trim();
  if (!title || title.length > 200) throw new DocsError(400, "The template needs a title (200 characters at most).");
  const kind = KINDS.includes(b.kind) ? b.kind : /spreadsheets/.test(String(b.link ?? "")) ? "spreadsheets" : /presentation/.test(String(b.link ?? "")) ? "presentation" : "document";
  const stages = (Array.isArray(b.stages) ? b.stages : []).filter((s: string) => (STAGES as readonly string[]).includes(s));
  const prefill = b.prefill === undefined ? undefined : PREFILLS.includes(b.prefill) ? (b.prefill as Prefill) : null;
  if (prefill && kind !== "document") throw new DocsError(400, "Only a Google Doc can be filled in from the school's facts.");
  return run(userId, async (q) => {
    const [me] = await q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin");
    if (!me?.admin) throw new DocsError(403, "Only MyWildflower administrators change the templates.");
    await q(`INSERT INTO school_doc_templates (key, title, about, google_file_id, kind, stages, position, active, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
             ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, about = EXCLUDED.about, google_file_id = EXCLUDED.google_file_id,
               kind = EXCLUDED.kind, stages = EXCLUDED.stages, position = EXCLUDED.position, active = EXCLUDED.active, updated_at = now()`,
      [key, title, String(b.about ?? "").slice(0, 1000), fileId, kind, stages, Number.isFinite(+b.position) ? Math.trunc(+b.position) : 100, b.active !== false]);
    // Left out of the request: keep what the template had.
    if (prefill !== undefined) await q("UPDATE school_doc_templates SET prefill = $2 WHERE key = $1", [key, prefill]);
  }).then(() => listTemplates(userId));
}

export async function deleteTemplate(userId: string, key: string) {
  await run(userId, async (q) => {
    const [me] = await q<{ admin: boolean }>("SELECT wf_is_feedback_admin() AS admin");
    if (!me?.admin) throw new DocsError(403, "Only MyWildflower administrators change the templates.");
    await q("DELETE FROM school_doc_templates WHERE key = $1", [key]);
  });
  return listTemplates(userId);
}

async function canUse(q: Q, schoolKey: string, write = false) {
  const access = await documentAccess(q, schoolKey);
  if (write ? !access.write : !access.read) throw new DocsError(403, access.combined ? "You do not have permission for this document action." : "You can only see and add documents for your own school.");
  return access;
}

/** A school's documents, newest first, with who last edited each one in Google Drive (when it can be read). */
export async function listDocs(userId: string, schoolKey: string) {
  const rows = await run(userId, async (q) => {
    await canUse(q, schoolKey);
    return q("SELECT * FROM school_documents WHERE school_key = $1 ORDER BY created_at DESC", [schoolKey]);
  });
  const files = g.driveConfigured()
    ? await Promise.all(rows.slice(0, 40).map((d) => g.getFile(d.google_file_id).catch(() => null)))
    : rows.map(() => undefined);
  return { documents: rows.map((d, i) => shapeDoc(d, i < files.length ? files[i] : undefined)), driveConnected: g.driveConfigured() };
}

export async function getDoc(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new DocsError(404, "No such document.");
  const [d] = await run(userId, (q) => q("SELECT * FROM school_documents WHERE id = $1", [id]));
  if (!d) throw new DocsError(404, "No such document, or it isn't one of your school's.");
  const file = g.driveConfigured() ? await g.getFile(d.google_file_id).catch(() => null) : undefined;
  return shapeDoc(d, file);
}

/** The Drive folder for a school's documents, made the first time (under SCHOOL_DOCS_FOLDER_ID when set). */
export async function schoolFolder(schoolKey: string, schoolName: string): Promise<string> {
  const known = await asSystem((q) => q<{ folder_id: string }>("SELECT folder_id FROM school_doc_folders WHERE school_key = $1", [schoolKey]));
  if (known[0]) return known[0].folder_id;
  let root = process.env.SCHOOL_DOCS_FOLDER_ID?.trim() || null;
  if (!root) {
    const r = await asSystem((q) => q<{ folder_id: string }>("SELECT folder_id FROM school_doc_folders WHERE school_key = '_root'"));
    root = r[0]?.folder_id ?? null;
    if (!root) {
      root = (await g.makeFolder("MyWildflower school documents")).id;
      await asSystem((q) => q("INSERT INTO school_doc_folders (school_key, folder_id) VALUES ('_root', $1) ON CONFLICT (school_key) DO NOTHING", [root]));
    }
  }
  const folder = await g.makeFolder(`${schoolName || schoolKey} (${schoolKey})`, root);
  await asSystem((q) => q("INSERT INTO school_doc_folders (school_key, folder_id) VALUES ($1, $2) ON CONFLICT (school_key) DO NOTHING", [schoolKey, folder.id]));
  const [again] = await asSystem((q) => q<{ folder_id: string }>("SELECT folder_id FROM school_doc_folders WHERE school_key = $1", [schoolKey]));
  return again.folder_id;
}

export const teamEmails = (who: Person, schoolKey: string) =>
  run(who.userId, async (q) => {
    const access = await canUse(q, schoolKey, true);
    const rows = await q<{ e: string }>("SELECT e FROM wf_school_team_emails($1) e", [schoolKey]);
    const emails = rows.map((x) => x.e);
    return access.combined ? emails : [who.email, ...emails];
  });

/**
 * Make the school's own copy of a template, in the school's Drive folder, shared (edit) with the school's
 * current people; or link a Google file the school already has ({ link }).
 */
export async function addDoc(who: Person, b: { schoolKey?: unknown; schoolName?: unknown; templateKey?: unknown; link?: unknown; title?: unknown }) {
  const schoolKey = typeof b.schoolKey === "string" ? b.schoolKey.trim() : "";
  if (!schoolKey) throw new DocsError(400, "Which school is this for?");
  const schoolName = typeof b.schoolName === "string" ? b.schoolName.trim().slice(0, 300) : "";
  if (!g.driveConfigured()) throw new DocsError(503, "Google Drive isn't connected to MyWildflower yet.");

  let template: any = null;
  await run(who.userId, async (q) => {
    await canUse(q, schoolKey, true);
    if (typeof b.templateKey === "string") {
      [template] = await q("SELECT * FROM school_doc_templates WHERE key = $1 AND active", [b.templateKey]);
      if (!template) throw new DocsError(404, "That template isn't available.");
    }
  });

  let file: g.DriveFile;
  let madeByApp = false;
  let prefilled: { filled: number; message: string | null } | null = null;
  if (template) {
    const folder = await schoolFolder(schoolKey, schoolName);
    const title = (typeof b.title === "string" && b.title.trim()) || `${schoolName ? `${schoolName}: ` : ""}${template.title}`;
    file = await g.copyFile(template.google_file_id, title.slice(0, 300), folder);
    madeByApp = true;
    if (template.prefill) prefilled = await prefillCopy(who, schoolKey, schoolName || null, template.prefill, file.id);
  } else {
    const id = typeof b.link === "string" ? g.fileIdFrom(b.link) : null;
    if (!id) throw new DocsError(400, "Paste a Google Docs, Sheets or Slides link.");
    file = await g.getFile(id);
  }
  const share = madeByApp ? await g.shareWith(file.id, await teamEmails(who, schoolKey)) : { shared: 0, skipped: 0 };
  const title = (typeof b.title === "string" && b.title.trim()) || file.name;
  const [row] = await run(who.userId, (q) => q(
    `INSERT INTO school_documents (school_key, school_name, template_key, title, google_file_id, kind, made_by_app, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, wf_me())
     ON CONFLICT (school_key, google_file_id) DO NOTHING RETURNING *`,
    [schoolKey, schoolName || null, template?.key ?? null, title.slice(0, 300), file.id, g.kindOf(file.mimeType), madeByApp]));
  if (!row) throw new DocsError(409, "That file is already in your school's documents.");
  return { document: shapeDoc(row, file), shared: share.shared, notShared: share.skipped, prefilled };
}

/** Share an app-created document again with eligible current recipients. */
export async function shareAgain(who: Person, id: string) {
  const d = await getDoc(who.userId, id);
  if (!d.madeByApp) throw new DocsError(400, "MyWildflower only shares the documents it made; share this one from Google Drive.");
  return g.shareWith(d.googleFileId, await teamEmails(who, d.schoolKey));
}

/** Take a document off the school's list. The file stays in Google Drive. */
export async function removeDoc(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new DocsError(404, "No such document.");
  const gone = await run(userId, (q) => q("DELETE FROM school_documents WHERE id = $1 RETURNING id", [id]));
  if (!gone.length) throw new DocsError(404, "No such document, or it isn't one of your school's.");
  return { removed: true };
}
