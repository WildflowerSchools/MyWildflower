// Google Drive calls for school documents, through the service account Wildflower already uses for the
// Library (GOOGLE_SERVICE_ACCOUNT_JSON, acting as GOOGLE_IMPERSONATE_EMAIL by domain-wide delegation).

import { driveToken } from "../../wisdom/api/lib/google-docs";
import { allowedEmails, isStaging } from "../../staging";

export class DriveError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const driveConfigured = () => !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

async function drive<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await driveToken(true);
  if (!token) throw new DriveError(503, "Google Drive isn't connected to MyWildflower yet.");
  const sep = path.includes("?") ? "&" : "?";
  const r = await fetch(`https://www.googleapis.com/drive/v3/${path}${sep}supportsAllDrives=true`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!r.ok) {
    const text = (await r.text()).slice(0, 300);
    if (r.status === 404) throw new DriveError(404, "Google Drive can't find that file, or MyWildflower can't open it.");
    if (r.status === 403) throw new DriveError(403, "MyWildflower isn't allowed to open that file in Google Drive.");
    throw new DriveError(502, `Google Drive said no (${r.status}): ${text}`);
  }
  return (r.status === 204 ? null : await r.json()) as T;
}

export interface DriveFile { id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime?: string; lastModifyingUser?: { displayName?: string } }
const FIELDS = "id,name,mimeType,webViewLink,modifiedTime,lastModifyingUser(displayName)";

export const getFile = (id: string) => drive<DriveFile>(`files/${encodeURIComponent(id)}?fields=${encodeURIComponent(FIELDS)}`);

export const copyFile = (id: string, name: string, parent: string) =>
  drive<DriveFile>(`files/${encodeURIComponent(id)}/copy?fields=${encodeURIComponent(FIELDS)}`, { method: "POST", body: JSON.stringify({ name, parents: [parent] }) });

export const makeFolder = (name: string, parent?: string | null) =>
  drive<DriveFile>(`files?fields=id,name`, { method: "POST", body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }) });

/** A new, empty Google file (such as a spreadsheet) in a Drive folder. */
export const createFile = (name: string, mimeType: string, parent: string) =>
  drive<DriveFile>(`files?fields=${encodeURIComponent(FIELDS)}`, { method: "POST", body: JSON.stringify({ name, mimeType, parents: [parent] }) });

/** A Google Sheets API call (the Drive scope covers it). */
export async function sheets<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await driveToken(true);
  if (!token) throw new DriveError(503, "Google Drive isn't connected to MyWildflower yet.");
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!r.ok) {
    if (r.status === 404) throw new DriveError(404, "Google Sheets can't find that spreadsheet.");
    if (r.status === 403) throw new DriveError(403, "MyWildflower isn't allowed to change that spreadsheet.");
    throw new DriveError(502, `Google Sheets said no (${r.status}): ${(await r.text()).slice(0, 300)}`);
  }
  return (await r.json()) as T;
}

/** Put a file (such as a signed PDF) into a Drive folder. */
export async function uploadFile(name: string, mimeType: string, data: Uint8Array, parent: string): Promise<DriveFile> {
  const token = await driveToken(true);
  if (!token) throw new DriveError(503, "Google Drive isn't connected to MyWildflower yet.");
  const boundary = `mw${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
  const body = Buffer.concat([Buffer.from(head), Buffer.from(data), Buffer.from(`\r\n--${boundary}--`)]);
  const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!r.ok) throw new DriveError(502, `Google Drive said no (${r.status}): ${(await r.text()).slice(0, 300)}`);
  return (await r.json()) as DriveFile;
}

/** Give these people edit access, without Google's notification email. Staging shares only with its allowlist. */
export async function shareWith(fileId: string, emails: string[]): Promise<{ shared: number; skipped: number }> {
  let list = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))));
  let skipped = 0;
  if (isStaging()) {
    const ok = allowedEmails();
    skipped = list.filter((e) => !ok.has(e)).length;
    list = list.filter((e) => ok.has(e));
  }
  let shared = 0;
  for (const email of list) {
    try {
      await drive(`files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=false`, { method: "POST", body: JSON.stringify({ type: "user", role: "writer", emailAddress: email }) });
      shared++;
    } catch (e) {
      skipped++;
      console.warn(`[school-docs] could not share a document: ${(e as Error).message}`);
    }
  }
  return { shared, skipped };
}

/** The file id in a Google Docs, Sheets, Slides or Drive link (or a bare id). */
export function fileIdFrom(link: string): string | null {
  const t = link.trim();
  const m = /\/(?:document|spreadsheets|presentation|file)\/d\/([A-Za-z0-9_-]{10,200})/.exec(t) ?? /[?&]id=([A-Za-z0-9_-]{10,200})/.exec(t);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,200}$/.test(t) ? t : null;
}

export function kindOf(mimeType: string): "document" | "spreadsheets" | "presentation" | "file" {
  if (mimeType === "application/vnd.google-apps.document") return "document";
  if (mimeType === "application/vnd.google-apps.spreadsheet") return "spreadsheets";
  if (mimeType === "application/vnd.google-apps.presentation") return "presentation";
  return "file";
}

/** A Google Docs API call (the Drive scope covers it). */
async function docsApi<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await driveToken(true);
  if (!token) throw new DriveError(503, "Google Drive isn't connected to MyWildflower yet.");
  const r = await fetch(`https://docs.googleapis.com/v1/documents/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!r.ok) {
    if (r.status === 404) throw new DriveError(404, "Google Docs can't find that document.");
    if (r.status === 403) throw new DriveError(403, "MyWildflower isn't allowed to change that document.");
    throw new DriveError(502, `Google Docs said no (${r.status}): ${(await r.text()).slice(0, 300)}`);
  }
  return (await r.json()) as T;
}

/** A Google Doc with every tab's content. */
export const getDocument = (id: string) => docsApi(`${encodeURIComponent(id)}?includeTabsContent=true`);

/** Apply Docs API requests to a document, in order. */
export const updateDocument = (id: string, requests: unknown[]) =>
  docsApi(`${encodeURIComponent(id)}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });
