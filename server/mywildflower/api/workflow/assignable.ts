/**
 * Who a checklist or startup journey step can be given to: the school's current teacher leaders and emerging teacher
 * leaders. Anyone who may act for the school (access.ts: its own teacher leaders, its startup team with the ops guide
 * and regional growth lead, Wildflower staff and admins) can give a step to any of them; the list comes from here so
 * the page and the assign check agree.
 *
 * The list is the union of:
 *  - Field Guide's current teacher leaders for the school (GET /schools/:id, when the school is linked to Field Guide
 *    and Field Guide answers), matched to MyWildflower people by their Field Guide id;
 *  - MyWildflower's current Teacher Leader and Emerging Teacher Leader school relationships (not ended, not removed);
 *  - the active members of the school's startup team (the emerging teacher leaders of a school that is starting up).
 * Ops guides and growth leads are not on it: they support the school but are not its teacher leaders.
 *
 * MyWildflower's own rows stay in the list so it still works when Field Guide can't be reached or the school isn't
 * linked yet. A teacher leader Field Guide lists who has no MyWildflower person yet can't be given a step (an
 * assignment needs one); they are counted in notInMyWildflower.
 */
import type { Db } from "../records";
import type { MwOptions } from "../types";

export interface Assignable {
  /** MyWildflower people ids, in no particular order. */
  personIds: number[];
  /** "used": Field Guide's list was read; "unlinked": the school has no Field Guide id; "unavailable": it didn't answer. */
  fieldGuide: "used" | "unlinked" | "unavailable" | "off";
  notInMyWildflower: number;
}

/** The school the workflow belongs to (its own school, or the school whose startup journey it is). */
async function schoolOf(db: Db, workflowId: number) {
  return (
    await db.query(
      `SELECT s.* FROM schools s
        WHERE s.deleted_at IS NULL
          AND (s.id = (SELECT w.school_id FROM workflow_instance_workflows w WHERE w.id = $1) OR s.workflow_id = $1)
        ORDER BY s.id LIMIT 1`,
      [workflowId],
    )
  ).rows[0] as Record<string, any> | undefined;
}

/** Field Guide person ids of the school's current teacher leaders, or null when Field Guide can't say. */
async function fieldGuideTeacherLeaders(opts: MwOptions, fgSchoolId: string): Promise<string[] | null> {
  if (!opts.fieldGuide) return null;
  try {
    const d = await opts.fieldGuide<{ teacherLeaders?: Array<{ personId?: string | null }> }>("GET", `/schools/${encodeURIComponent(fgSchoolId)}`);
    return (d?.teacherLeaders ?? []).map((t) => t?.personId).filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch (err) {
    console.error("[mw] Field Guide teacher leaders for step assignees", (err as Error)?.message ?? err);
    return null;
  }
}

export async function assignablePeople(opts: MwOptions, db: Db, workflowId: number): Promise<Assignable> {
  const school = await schoolOf(db, workflowId);
  const ids = new Set<number>();

  if (school) {
    const rels = await db.query(
      `SELECT DISTINCT sr.person_id FROM school_relationships sr
         JOIN taggings tg ON tg.taggable_type = 'SchoolRelationship' AND tg.taggable_id = sr.id AND tg.context = 'roles'
         JOIN tags tt ON tt.id = tg.tag_id
         JOIN people p ON p.id = sr.person_id AND p.deleted_at IS NULL
        WHERE sr.school_id = $1 AND sr.deleted_at IS NULL AND (sr.end_date IS NULL OR sr.end_date > CURRENT_DATE)
          AND lower(tt.name) IN ('teacher leader', 'emerging teacher leader')`,
      [school.id],
    );
    for (const r of rels.rows) ids.add(Number(r.person_id));
  }

  const team = await db.query(
    `SELECT DISTINCT m.person_id FROM ssj_team_members m
       JOIN ssj_teams t ON t.id = m.ssj_team_id AND t.deleted_at IS NULL
       JOIN people p ON p.id = m.person_id AND p.deleted_at IS NULL
      WHERE m.status = 'active' AND m.deleted_at IS NULL
        AND (t.workflow_id = $1 OR t.workflow_id = (SELECT s.workflow_id FROM schools s WHERE s.id = $2))`,
    [workflowId, school?.id ?? 0],
  );
  for (const r of team.rows) ids.add(Number(r.person_id));

  let fieldGuide: Assignable["fieldGuide"] = opts.fieldGuide ? "unlinked" : "off";
  let notInMyWildflower = 0;
  if (school?.fg_school_id && opts.fieldGuide) {
    const fgIds = await fieldGuideTeacherLeaders(opts, String(school.fg_school_id));
    if (fgIds === null) fieldGuide = "unavailable";
    else {
      fieldGuide = "used";
      if (fgIds.length) {
        const found = await db.query("SELECT id, fg_person_id FROM people WHERE fg_person_id = ANY($1::text[]) AND deleted_at IS NULL", [fgIds]);
        for (const r of found.rows) ids.add(Number(r.id));
        const matched = new Set(found.rows.map((r) => String(r.fg_person_id)));
        notInMyWildflower = new Set(fgIds.filter((id) => !matched.has(id))).size;
      }
    }
  }

  return { personIds: [...ids], fieldGuide, notInMyWildflower };
}

/** Whether this person is on the workflow's list of people a step can be given to. */
export async function isAssignable(opts: MwOptions, db: Db, workflowId: number, personId: number): Promise<boolean> {
  return (await assignablePeople(opts, db, workflowId)).personIds.includes(personId);
}
