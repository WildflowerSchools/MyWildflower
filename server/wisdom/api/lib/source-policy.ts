/** Return only information needed by the authenticated file picker. */
export function pickerConfig(env: NodeJS.ProcessEnv) {
  let reader = "";
  try { reader = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || "{}").client_email || ""; } catch { /* unconfigured */ }
  if (!/^[\w.-]+@[\w.-]+\.iam\.gserviceaccount\.com$/.test(reader)) return null;
  const client = env.WISDOM_PICKER_CLIENT_ID?.trim();
  const key = env.WISDOM_PICKER_BROWSER_KEY?.trim();
  const project = env.WISDOM_PICKER_PROJECT_NUMBER?.trim();
  const enabled = env.WISDOM_FILE_PICKER === "1" && !["1", "true"].includes(env.MW_STAGING || "");
  return { reader, picker: enabled && client && key && project && /^\d+$/.test(project) &&
    client.startsWith(project + "-") && client.endsWith(".apps.googleusercontent.com")
    ? { client, key, project } : null };
}

type Source = { id: string; googleFileId: string | null; snapshotOf: { googleFileId: string | null } | null;
  linkedDocs?: { url: string }[];
  nativeAttachments: { driveId: string }[]; inlineImages: { driveId: string }[] };
export function sourceUses(rows: Source[]) {
  const uses = new Map<string, Set<string>>();
  for (const row of rows) {
    // Connected stores embedded Docs, Sheets and Slides separately from native sources.
    const linked = (row.linkedDocs ?? []).map(doc =>
      /^https:\/\/docs\.google\.com\/(?:document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{20,})(?:[/?#]|$)/.exec(doc.url)?.[1]);
    for (const id of [...linked, row.googleFileId, row.snapshotOf?.googleFileId, ...row.nativeAttachments.map(a => a.driveId), ...row.inlineImages.map(a => a.driveId)]) {
      if (!id) continue;
      if (!uses.has(id)) uses.set(id, new Set());
      uses.get(id)!.add(row.id);
    }
  }
  return Array.from(uses, ([file, ids]) => ({ file, items: Array.from(ids) }));
}
