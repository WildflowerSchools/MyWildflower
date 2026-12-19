// Read-only preflight. Run with npx tsx scripts/library-drive-audit.ts in the intended environment.
// Reports counts only. No file downloads, grants, delegation, database changes or credential output.
import { driveToken } from "../server/wisdom/api/lib/google-docs.js";
import { sourceUses } from "../server/wisdom/api/lib/source-policy.js";
import { getPool, closeDb } from "../server/wisdom/db/index.js";

async function main() {
  delete process.env.GOOGLE_IMPERSONATE_EMAIL;
  const token = await driveToken(false);
  if (!token) throw new Error("unconfigured");
  const inspect = async (id: string, folder = false) => {
    if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) return "invalid";
    try {
      const fields = "mimeType,trashed,driveId,capabilities(canDownload,canAddChildren,canShare)";
      const r = await fetch("https://www.googleapis.com/drive/v3/files/" + id + "?supportsAllDrives=true&fields=" + fields,
        { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(15000) });
      if (!r.ok) return r.status === 404 ? "notFoundOrDenied" : "http" + r.status;
      const meta = await r.json();
      if (meta.trashed) return "trashed";
      if (folder) return meta.mimeType === "application/vnd.google-apps.folder" && meta.driveId
        ? { sharedDriveFolder: true, canAdd: meta.capabilities?.canAddChildren === true, canShare: meta.capabilities?.canShare === true }
        : "notSharedDriveFolder";
      if (["application/vnd.google-apps.folder", "application/vnd.google-apps.shortcut"].includes(meta.mimeType)) return "unsupported";
      return meta.capabilities?.canDownload === true ? "downloadAllowed" : "restricted";
    } catch { return "unverified"; }
  };
  for (const key of ["GOOGLE_SHARED_DRIVE_ID", "FACILITIES_DRIVE_FOLDER_ID"]) {
    const folder = process.env[key]?.trim();
    console.log(key, folder ? await inspect(folder, true) : "not configured");
  }
  const db = getPool();
  const { rows } = await db.query(`select id,google_file_id as "googleFileId",snapshot_of as "snapshotOf",
    inline_images as "inlineImages",native_attachments as "nativeAttachments",linked_docs as "linkedDocs"
    from wisdom.items where removed_at is null`);
  const files = sourceUses(rows);
  const previous = new Set(sourceUses(rows.map(row => ({ ...row,
    linkedDocs: row.linkedDocs.filter((d: { status: string }) => d.status === "ok") }))).map(f => f.file));
  console.log({ active: rows.length, sources: files.length, previouslyReadableOrNative: previous.size });
  const totals: Record<string, number> = {};
  let cursor = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (cursor < files.length) {
      const { file } = files[cursor++]!;
      const key = (previous.has(file) ? "previousOrNative_" : "other_") + await inspect(file);
      totals[key] = (totals[key] ?? 0) + 1;
    }
  }));
  console.log(totals);
}
main().catch(e => {
  console.error(e?.code === "42P01" ? "No Library tables here." : "Drive or database preflight incomplete.");
  process.exitCode = 1;
}).finally(closeDb);
