/**
 * Who may act for a school. One check, used by every route that changes a school, its people (school
 * relationships, partner invitations) or its checklists and startup journey, by the reads of a checklist or
 * journey, and by the assistant connector's lookups (connector.ts).
 *
 * A person may act for a school when they are:
 *  - a current Teacher Leader or Emerging Teacher Leader there (a school relationship with that role that has
 *    not ended and was not removed);
 *  - an active member of the school's startup (SSJ) team, or that team's ops guide or regional growth lead;
 *  - a MyWildflower administrator (users.is_admin); or
 *  - Wildflower staff (Field Guide's staff list; the host app answers this through opts.isStaff).
 * A checklist or startup journey belongs to its school, or to the startup team it was made for.
 *
 * For now this is a single check in this server. The plan is to back it with Postgres row security, as the
 * newer modules under server/platform are; until then every route that reads or changes school data here
 * must call it.
 */
import { isStaging } from "../../staging";
import type { Db } from "./records";
import type { MwOptions, UserRow } from "./types";

const TL_ROLES = "('teacher leader', 'emerging teacher leader')";

/** SQL: the team with alias `t` counts `person` as one of its own (active member, ops guide or regional growth lead). */
const onTeam = (t: string, person: string) => `(
  ${t}.ops_guide_id = ${person} OR ${t}.regional_growth_lead_id = ${person}
  OR EXISTS (SELECT 1 FROM ssj_team_members m WHERE m.ssj_team_id = ${t}.id AND m.person_id = ${person}
              AND m.status = 'active' AND m.deleted_at IS NULL))`;

/** SQL: `person` (a people.id expression) acts for the school `school` (a schools.id expression), leaving out admins and staff. */
export const actsForSchoolSql = (person: string, school: string) => `(
  EXISTS (SELECT 1 FROM school_relationships sr
            JOIN taggings tg ON tg.taggable_type = 'SchoolRelationship' AND tg.taggable_id = sr.id AND tg.context = 'roles'
            JOIN tags tt ON tt.id = tg.tag_id
           WHERE sr.school_id = ${school} AND sr.person_id = ${person} AND sr.deleted_at IS NULL
             AND (sr.end_date IS NULL OR sr.end_date > CURRENT_DATE) AND lower(tt.name) IN ${TL_ROLES})
  OR EXISTS (SELECT 1 FROM ssj_teams t
              WHERE t.deleted_at IS NULL
                AND (EXISTS (SELECT 1 FROM workflow_instance_workflows tw WHERE tw.id = t.workflow_id AND tw.school_id = ${school})
                     OR EXISTS (SELECT 1 FROM schools ts WHERE ts.id = ${school} AND ts.workflow_id = t.workflow_id))
                AND ${onTeam("t", person)}))`;

/** SQL: `person` acts for the school or startup team that the workflow `workflow` (a workflow_instance_workflows.id expression) belongs to. */
export const actsForWorkflowSql = (person: string, workflow: string) => `(
  EXISTS (SELECT 1 FROM schools ws
           WHERE ws.deleted_at IS NULL
             AND (ws.id = (SELECT ww.school_id FROM workflow_instance_workflows ww WHERE ww.id = ${workflow}) OR ws.workflow_id = ${workflow})
             AND ${actsForSchoolSql(person, "ws.id")})
  OR EXISTS (SELECT 1 FROM ssj_teams wt WHERE wt.workflow_id = ${workflow} AND wt.deleted_at IS NULL AND ${onTeam("wt", person)}))`;

const yes = async (db: Db, sql: string, args: unknown[]) => !!(await db.query(`SELECT ${sql} AS ok`, args)).rows[0]?.ok;

// Combined staging has Field Guide's school_access schema. Missing functions
// there must fail the request, never fall back to a broad legacy grant.
export async function combinedJourney(db: Db) {
  return isStaging() && yes(db, "to_regnamespace('school_access') IS NOT NULL", []);
}

async function combinedAccess(db: Db, user: UserRow, target: number, workflow: boolean) {
  if (user.person_id == null || user.id == null) return false;
  return yes(db, workflow ? "school_access.journey_allowed($1,$2,$3,false)"
    : "school_access.journey_role($1,$2,$3,false) IS NOT NULL", [user.id, user.person_id, target]);
}

/** MyWildflower administrators and Wildflower staff may act for every school. */
export async function actsForEverySchool(opts: MwOptions, user: Pick<UserRow, "email" | "is_admin"> | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (user.is_admin === true) return true;
  if (!opts.isStaff) return false;
  try {
    return (await opts.isStaff(user.email)) === true;
  } catch (err) {
    console.error("[mw] staff check failed", err);
    return false;
  }
}

/** The person's own link to the school (teacher leader or startup team), without the administrator and staff rule. */
export const personActsForSchool = (db: Db, personId: number | null | undefined, schoolId: number) =>
  personId == null ? Promise.resolve(false) : yes(db, actsForSchoolSql("$1::bigint", "$2::bigint"), [personId, schoolId]);

/** The person's own link to the workflow's school or team, without the administrator and staff rule. */
export const personActsForWorkflow = (db: Db, personId: number | null | undefined, workflowId: number) =>
  personId == null ? Promise.resolve(false) : yes(db, actsForWorkflowSql("$1::bigint", "$2::bigint"), [personId, workflowId]);

/** Whether the signed-in user may act for this school. */
export async function mayActForSchool(opts: MwOptions, user: UserRow | undefined, schoolId: number, db: Db = opts.pool): Promise<boolean> {
  if (!user) return false;
  if (await combinedJourney(db)) return combinedAccess(db, user, schoolId, false);
  return (await personActsForSchool(db, user.person_id, schoolId)) || (await actsForEverySchool(opts, user));
}

/** Whether the signed-in user may read or change this checklist or startup journey. */
export async function mayActForWorkflow(opts: MwOptions, user: UserRow | undefined, workflowId: number, db: Db = opts.pool): Promise<boolean> {
  if (!user) return false;
  if (await combinedJourney(db)) return combinedAccess(db, user, workflowId, true);
  return (await personActsForWorkflow(db, user.person_id, workflowId)) || (await actsForEverySchool(opts, user));
}

/** A consented school support assignment is read-only. Never use for writes or assignments. */
export async function mayReviewWorkflow(opts: MwOptions, user: UserRow | undefined, workflowId: number) {
  if (!user) return false;
  if (!(await combinedJourney(opts.pool))) return mayActForWorkflow(opts, user, workflowId);
  if (user.person_id == null || user.id == null) return false;
  return yes(opts.pool, "school_access.journey_allowed($1,$2,$3,true)", [user.id, user.person_id, workflowId]);
}

/** Whether a person (for example someone being given a step) may act for the workflow's school, as themselves. */
export async function personMayActForWorkflow(opts: MwOptions, db: Db, personId: number, workflowId: number): Promise<boolean> {
  if (await combinedJourney(db)) return yes(db, "school_access.journey_allowed(NULL,$1,$2,false)", [personId, workflowId]);
  if (await personActsForWorkflow(db, personId, workflowId)) return true;
  const user = (await db.query("SELECT email, is_admin FROM users WHERE person_id = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1", [personId])).rows[0];
  return actsForEverySchool(opts, user);
}

/** The answer when the check fails. */
export const NOT_YOUR_SCHOOL = {
  status: 403,
  error:
    "You do not have access to do this for this school. Check your school and role.",
};
