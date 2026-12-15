// A school's staff team, kept in Field Guide (school roles). The caller has already checked, with MyWildflower's
// "may act for this school" rule (mywildflower/api/access.ts), that the person may act for the school, and passes the
// school's Field Guide id. Field Guide checks again: only the school's current teacher leaders may read or change the
// team (X-Acting-For is their email), else 403 not_at_school. Teacher leader roles are not changed here: Field Guide
// refuses them (403 teacher_leader_role); Wildflower records those.

import { fieldGuide, fieldGuideConfigured, FieldGuideError } from "../fieldguide";

export class TeamError extends Error { constructor(public status: number, message: string) { super(message); } }

export const STAFF_ROLES = ["Classroom Staff", "Fellow", "Other"] as const;

const WHY: Record<string, string> = {
  not_at_school: "Field Guide lets only the school's current teacher leaders see and change its team.",
  teacher_leader_role: "Teacher leader roles are recorded by Wildflower, not changed here. Ask your Operations Guide.",
  person_elsewhere: "That email belongs to someone in Field Guide who is not tied to this school. Wildflower adds them; ask your Operations Guide.",
  email_not_personal: "That email is held at the school only as a shared or bounced address. Use the person's own address.",
  person_not_at_school: "That person is not tied to this school in Field Guide.",
  role_conflict: "That would overlap another stint of the same person in a role at the school.",
  invalid_request: "Field Guide couldn't take that (for example an end date before the start).",
};

function plain(e: unknown): never {
  if (e instanceof FieldGuideError && e.status >= 400 && e.status < 500) throw new TeamError(e.status, WHY[e.code] ?? e.message);
  throw e;
}
const ready = () => { if (!fieldGuideConfigured()) throw new TeamError(503, "Field Guide isn't connected here."); };
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-zA-Z_-]{1,80}$/.test(v);

export async function schoolTeam(fgSchoolId: string, actingFor: string) {
  ready();
  try { return await fieldGuide("GET", `/schools/${fgSchoolId}/team`, { actingFor }); } catch (e) { return plain(e); }
}

/** Field Guide answers the current row instead of adding a second when the person already holds the role (added: false). */
export async function addSchoolStaff(fgSchoolId: string, actingFor: string, body: { personId?: string; person?: { firstName: string; lastName?: string; email?: string; phone?: string }; role: string; startedOn?: string }, requestKey?: string) {
  ready();
  if (!STAFF_ROLES.includes(body.role as typeof STAFF_ROLES[number])) throw new TeamError(400, `The role must be one of: ${STAFF_ROLES.join(", ")}. Teacher leader roles are recorded by Wildflower.`);
  if (!body.personId && !body.person?.firstName) throw new TeamError(400, "Give the person's id from the team, or their first name (and email if known).");
  const idempotencyKey = requestKey ? `mw-team:${fgSchoolId}:${requestKey}`.slice(0, 200) : undefined;
  try { return await fieldGuide("POST", `/schools/${fgSchoolId}/team`, { body, actingFor, idempotencyKey }); } catch (e) { return plain(e); }
}

/** Change or end (endedOn) a staff role. The role must belong to this school's team, as Field Guide last listed it. */
export async function changeSchoolStaff(fgSchoolId: string, actingFor: string, roleId: string, body: { role?: string; startedOn?: string; endedOn?: string | null }) {
  ready();
  if (!isId(roleId)) throw new TeamError(404, "No such role on this school's team.");
  if (body.role !== undefined && !STAFF_ROLES.includes(body.role as typeof STAFF_ROLES[number])) throw new TeamError(400, `The role must be one of: ${STAFF_ROLES.join(", ")}.`);
  // The role id must be on this school's team, so a role at another school can't be reached through this one.
  const { team: list = [] } = (await schoolTeam(fgSchoolId, actingFor)) as { team?: Array<{ roleId: string }> };
  if (!list.some((r) => r.roleId === roleId)) throw new TeamError(404, "No such role on this school's team.");
  try { return await fieldGuide("PATCH", `/school-roles/${roleId}`, { body, actingFor }); } catch (e) { return plain(e); }
}
