// A letter of intent as an editable Google Doc, through the service account Wildflower already uses for
// Google Drive (GOOGLE_SERVICE_ACCOUNT_JSON, direct access to the designated shared drive folder).

import { driveToken } from "../../wisdom/api/lib/google-docs";

export class GdocError extends Error { constructor(message: string, public status: 502 | 503 = 502) { super(message); } }

export const gdocConfigured = () => !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON && !!process.env.FACILITIES_DRIVE_FOLDER_ID?.trim();

/** Tests replace this, so no test reaches Google. Returns the new document's link. */
export let createDoc = async (name: string, html: string, editors: string[]): Promise<string> => {
  const token = await driveToken(true).catch(() => null);
  if (!token) throw new GdocError("Google Docs isn't connected to MyWildflower yet. Copy the letter instead.", 503);
  const folder = process.env.FACILITIES_DRIVE_FOLDER_ID?.trim();
  if (!folder) throw new GdocError("Choose a shared drive folder for letters first. Copy the letter instead.", 503);
  const boundary = `mw${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const meta = { name, mimeType: "application/vnd.google-apps.document", parents: [folder] };
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n`),
    Buffer.from(html, "utf8"), Buffer.from(`\r\n--${boundary}--`),
  ]);
  let file: { id: string; webViewLink?: string };
  try {
    const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` }, body,
    });
    if (!r.ok) { console.warn(`[facilities] Google Doc not made: ${r.status} ${(await r.text()).slice(0, 200)}`); throw new GdocError("Google didn't make the document. Copy the letter instead."); }
    file = await r.json() as { id: string; webViewLink?: string };
  } catch (e) {
    if (e instanceof GdocError) throw e;
    console.warn(`[facilities] Google Doc not made: ${(e as Error).message}`);
    throw new GdocError("Google Docs can't be reached from here. Copy the letter instead.");
  }
  for (const email of Array.from(new Set(editors.map((e) => e.trim().toLowerCase()).filter(Boolean)))) {
    try {
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ type: "user", role: "writer", emailAddress: email }),
      });
      if (!r.ok) console.warn(`[facilities] could not share the letter with one person: ${r.status}`);
    } catch (e) { console.warn(`[facilities] could not share the letter with one person: ${(e as Error).message}`); }
  }
  return file.webViewLink ?? `https://docs.google.com/document/d/${file.id}/edit`;
};
export function setDocMaker(fn: typeof createDoc): void { createDoc = fn; }
