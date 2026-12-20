import { asUser } from "../db";
import { isStaging } from "../../staging";
import { SupportError } from "./service";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function schoolAccess(userId: string, key: string, request?: Record<string, unknown> | null) {
  if (!key.trim() || key.length > 100) throw new SupportError(400, "Choose a school.");
  return asUser(userId, async q => {
    const ready = isStaging() && (await q("SELECT to_regprocedure('platform.wf_support_choices(text)') IS NOT NULL AS ready"))[0]?.ready;
    if (!ready) {
      if (request !== undefined) throw new SupportError(409, "The shared school directory is unavailable.");
      return [];
    }
    if (request !== undefined) {
      const { school, assignment, person, role, revision, action } = request ?? {};
      if (![school,assignment,person].every(v => typeof v === "string" && uuid.test(v)) ||
          typeof role !== "string" || typeof revision !== "string" || !/^\d{1,20}$/.test(revision) ||
          (action !== "allow" && action !== "revoke")) throw new SupportError(400, "Select a current assignment.");
      const [r] = await q("SELECT platform.wf_support_decide($1,$2,$3,$4,$5,$6,$7) AS saved",
        [key, school, assignment, person, role, revision, action]);
      if (!r?.saved) throw new SupportError(409, "The assignment or access has changed. Refresh before trying again.");
    }
    return q("SELECT * FROM platform.wf_support_choices($1)", [key]);
  });
}
