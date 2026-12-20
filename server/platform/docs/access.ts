import type { Q } from "../db";

// On the combined database policy and service checks use one decision.
// A missing function there is an error. Never fall back to global staff access.
export async function documentAccess(q: Q, key: string) {
  const [db] = await q<{ combined: boolean }>("SELECT to_regnamespace('school_access') IS NOT NULL AS combined");
  if (db.combined) {
    const [r] = await q<{ mode: 'manage' | 'review' | null }>("SELECT platform.wf_document_access($1) AS mode", [key]);
    return { combined: true, read: r.mode === "manage" || r.mode === "review", write: r.mode === "manage" };
  }
  const [r] = await q<{ ok: boolean }>("SELECT (wf_is_support_team() OR $1 IN (SELECT wf_my_school_keys())) AS ok", [key]);
  return { combined: false, read: !!r?.ok, write: !!r?.ok };
}
