/**
 * Starting a workflow for a school: Workflow::Initialize, Workflow::Create and SSJ::InviteSchool
 * in the Rails app. Rails built the milestones in a background job; here they are built before
 * the request answers, inside the same transaction.
 */
import { externalIdentifier } from "../auth/password";
import { ts } from "../db";
import type { Row } from "../jsonapi";
import * as rec from "../records";
import { insert, newExternalId, nowOf, today, update, type Db } from "../records";
import { ROLES } from "../store";
import type { MwOptions, UserRow } from "../types";
import { FINISHED, T } from "./data";

/** A request that cannot be carried out, reported with this status. */
export class CreateError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

const many = async (db: Db, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows as Row[];
const first = async (db: Db, sql: string, args: unknown[] = []) => (await many(db, sql, args))[0] as Row | undefined;

/**
 * The calendar year the current school year starts in. A school year runs September to August,
 * and its checklist items are made from July 1, so schools can see the coming year over the summer.
 */
export function schoolYearStartOn(date: string): number {
  const [y, m] = date.split("-").map(Number);
  return m >= 7 ? y : y - 1;
}
/** The school year the yearly checklist is dated in: the host's fixed year if it sets one, otherwise the current one. */
export const schoolYear = (opts: MwOptions) => {
  if (opts.schoolYear) return opts.schoolYear;
  const start = schoolYearStartOn(today(opts));
  return { start, end: start + 1 };
};
/** First and last day of a school year's checklist: September 1 to August 31. */
export const schoolYearSpan = (year: { start: number; end: number }) => ({ from: `${year.start}-09-01`, to: `${year.end}-08-31` });

const pad = (n: number) => String(n).padStart(2, "0");
/** Last day of the month, in the school year: September to December fall in the first calendar year. */
export function dueDate(opts: MwOptions, month: number): string {
  const { start, end } = schoolYear(opts);
  const year = month < 9 ? end : start;
  return `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
}
/** First day of the month that is (duration - 1) months before the due date. */
export function suggestedStartDate(due: string, durationMonths: number): string {
  const [y, m] = due.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - (durationMonths - 1), 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
}
export function recurringType(definition: Row): string | null {
  if (!definition.recurring) return null;
  if (definition.duration === 1) return (definition.due_months ?? []).length === 1 ? "annually_month_specific" : "monthly";
  return ({ 2: "summer", 3: "quarterly", 12: "annually" } as Record<number, string>)[definition.duration] ?? null;
}

/** Fresh external ids that are not in the table yet. */
async function externalIds(db: Db, table: string, count: number): Promise<string[]> {
  const ids = new Set<string>();
  while (ids.size < count) {
    const batch = Array.from({ length: count - ids.size }, externalIdentifier);
    const taken = new Set((await many(db, `SELECT external_identifier FROM ${table} WHERE external_identifier = ANY($1)`, [batch])).map((r) => r.external_identifier));
    for (const id of batch) if (!taken.has(id)) ids.add(id);
  }
  return [...ids];
}

const STEP_COPY = [
  "title", "title_es", "description", "description_es", "kind", "completion_type", "min_worktime", "max_worktime",
  "decision_question", "decision_question_es", "position",
];

/** Workflow::Instance::Process::Create: one process (or one per due month) with its steps, copied from the definition. */
export async function createProcesses(
  db: Db, opts: MwOptions, definition: Row, position: number | null, workflowId: number, steps: Row[], tags: Row[], forPublishing = false,
): Promise<Row[]> {
  const created: Row[] = [];
  const months: (number | null)[] = definition.recurring ? (definition.due_months ?? []) : [null];
  for (const month of months) {
    const due = month == null ? null : dueDate(opts, month);
    // A rollout only adds checklist items that are still ahead.
    if (due && forPublishing && due <= today(opts)) continue;
    const exists = await first(
      db,
      "SELECT 1 FROM workflow_instance_processes WHERE definition_id = $1 AND workflow_id = $2 AND deleted_at IS NULL AND due_date IS NOT DISTINCT FROM $3::date",
      [definition.id, workflowId, due],
    );
    if (exists) continue;
    const process = await insert(db, opts, "workflow_instance_processes", {
      definition_id: definition.id, workflow_id: workflowId, position,
      title: definition.title, title_es: definition.title_es, description: definition.description, description_es: definition.description_es,
      external_identifier: await newExternalId(db, "workflow_instance_processes"),
      steps_count: steps.length,
      ...(due ? { due_date: due, suggested_start_date: suggestedStartDate(due, definition.duration ?? 1), recurring_type: recurringType(definition) } : {}),
    });
    if (tags.length) {
      await db.query(
        `INSERT INTO taggings (tag_id, taggable_type, taggable_id, context, created_at)
         SELECT tag_id, $1, $2, context, $4 FROM unnest($3::bigint[], $5::text[]) AS t(tag_id, context)`,
        [T.process, process.id, tags.map((t) => t.tag_id), ts(nowOf(opts)), tags.map((t) => t.context)],
      );
      await db.query("UPDATE tags SET taggings_count = coalesce(taggings_count, 0) + 1 WHERE id = ANY($1)", [tags.map((t) => t.tag_id)]);
    }
    if (steps.length) {
      const ids = await externalIds(db, "workflow_instance_steps", steps.length);
      const columns = ["process_id", "definition_id", "external_identifier", "created_at", "updated_at", ...STEP_COPY];
      const values: unknown[] = [];
      const tuples = steps.map((s, i) => {
        const row = [process.id, s.id, ids[i], ts(nowOf(opts)), ts(nowOf(opts)), ...STEP_COPY.map((c) => s[c])];
        values.push(...row);
        return `(${row.map((_, j) => `$${i * columns.length + j + 1}`).join(", ")})`;
      });
      await db.query(`INSERT INTO workflow_instance_steps (${columns.join(", ")}) VALUES ${tuples.join(", ")}`, values);
    }
    created.push(process);
  }
  return created;
}

/** What createProcesses copies from a definition process: its steps and its category and phase tags. */
export async function definitionParts(db: Db, processIds: number[]) {
  const steps = await many(db, "SELECT * FROM workflow_definition_steps WHERE process_id = ANY($1) AND deleted_at IS NULL ORDER BY id", [processIds]);
  const tags = await many(
    db,
    "SELECT taggable_id, tag_id, context FROM taggings WHERE taggable_type = $1 AND taggable_id = ANY($2) AND context IN ('categories', 'phase') ORDER BY id",
    [T.defProcess, processIds],
  );
  return { steps, tags };
}

/**
 * Workflow::Instance::Dependency::Create: links two processes of a workflow as the definition says.
 * Either side can be given; the other is looked up. Does nothing if a side is missing or the link exists.
 */
export async function createDependencyInstance(db: Db, opts: MwOptions, dep: Row, workflowId: number, workable?: Row, prerequisite?: Row) {
  prerequisite ??= await instanceOf(db, workflowId, dep.prerequisite_workable_id);
  workable ??= await instanceOf(db, workflowId, dep.workable_id);
  if (!workable || !prerequisite) return;
  const exists = await first(
    db,
    `SELECT 1 FROM workflow_instance_dependencies WHERE definition_id = $1 AND workflow_id = $2 AND deleted_at IS NULL
        AND workable_type = $3 AND workable_id = $4 AND prerequisite_workable_type = $3 AND prerequisite_workable_id = $5`,
    [dep.id, workflowId, T.process, workable.id, prerequisite.id],
  );
  if (exists) return;
  await insert(db, opts, "workflow_instance_dependencies", {
    definition_id: dep.id, workflow_id: workflowId, workable_type: T.process, workable_id: workable.id,
    prerequisite_workable_type: T.process, prerequisite_workable_id: prerequisite.id,
  });
  // Keep the "up next" mark in step with what the milestone now waits on, so its status agrees with the rule that
  // refuses completing a step of a milestone that waits on unfinished ones (actions.ts, requireReady).
  const unmet = await first(
    db,
    `SELECT 1 FROM workflow_instance_dependencies d
       JOIN workflow_instance_processes pre ON pre.id = d.prerequisite_workable_id AND pre.deleted_at IS NULL
      WHERE d.deleted_at IS NULL AND d.workable_type = $1 AND d.prerequisite_workable_type = $1 AND d.workable_id = $2
        AND pre.completion_status IS DISTINCT FROM $3 LIMIT 1`,
    [T.process, workable.id, FINISHED],
  );
  const cache = unmet ? 0 : 1;
  if (workable.dependency_cache !== cache && !(cache === 0 && workable.dependency_cache == null)) {
    await update(db, opts, "workflow_instance_processes", workable.id, { dependency_cache: cache });
  }
}

/** The instance of a definition process in this workflow, looking back through earlier versions of the definition. */
async function instanceOf(db: Db, workflowId: number, definitionId: number | null): Promise<Row | undefined> {
  let id = definitionId;
  for (let guard = 0; id != null && guard < 100; guard++) {
    const found = await first(
      db, "SELECT * FROM workflow_instance_processes WHERE workflow_id = $1 AND definition_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1", [workflowId, id],
    );
    if (found) return found;
    id = (await first(db, "SELECT previous_version_id FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [id]))?.previous_version_id ?? null;
  }
  return undefined;
}

/** Builds the milestones, steps and waits-on links of a workflow from its definition. */
export async function initializeWorkflow(db: Db, opts: MwOptions, workflowId: number) {
  const workflow = await first(db, "SELECT * FROM workflow_instance_workflows WHERE id = $1 AND deleted_at IS NULL", [workflowId]);
  if (!workflow) throw new CreateError("Workflow not found", 404);
  const definition = (await first(db, "SELECT * FROM workflow_definition_workflows WHERE id = $1", [workflow.definition_id])) as Row;
  const started = await first(db, "SELECT 1 FROM workflow_instance_processes WHERE workflow_id = $1 AND deleted_at IS NULL LIMIT 1", [workflowId]);
  if (!definition.recurring && started) {
    throw new CreateError(`workflow instance ${workflow.external_identifier} has already been instantiated with processes`);
  }

  const selected = await many(
    db,
    `SELECT p.*, sp.position AS selected_position FROM workflow_definition_selected_processes sp
       JOIN workflow_definition_processes p ON p.id = sp.process_id AND p.deleted_at IS NULL
      WHERE sp.workflow_id = $1 AND sp.deleted_at IS NULL ORDER BY sp.id`,
    [definition.id],
  );
  const ids = selected.map((p) => p.id);
  const { steps, tags } = await definitionParts(db, ids);
  const done = new Set<number>();
  for (const p of selected) {
    if (done.has(p.id)) continue;
    done.add(p.id);
    await createProcesses(
      db, opts, p, p.selected_position, workflowId, steps.filter((s) => s.process_id === p.id), tags.filter((t) => t.taggable_id === p.id),
    );
  }

  const dependencies = await many(db, "SELECT * FROM workflow_definition_dependencies WHERE workflow_id = $1 AND deleted_at IS NULL ORDER BY id", [definition.id]);
  for (const dep of dependencies) {
    // The process that waits is looked up by its exact definition; the one it waits on may be an earlier version.
    const workable = await first(
      db, "SELECT * FROM workflow_instance_processes WHERE workflow_id = $1 AND definition_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1", [workflowId, dep.workable_id],
    );
    await createDependencyInstance(db, opts, dep, workflowId, workable);
  }

  // A process that waits on nothing is available straight away.
  await db.query(
    `UPDATE workflow_instance_processes p SET dependency_cache = 1, updated_at = $3
      WHERE p.workflow_id = $1 AND p.deleted_at IS NULL AND p.dependency_cache IS DISTINCT FROM 1
        AND NOT EXISTS (SELECT 1 FROM workflow_instance_dependencies dep
                          JOIN workflow_instance_processes pre ON pre.id = dep.prerequisite_workable_id AND pre.deleted_at IS NULL
                         WHERE dep.deleted_at IS NULL AND dep.workable_type = $2 AND dep.prerequisite_workable_type = $2
                           AND dep.workable_id = p.id)`,
    [workflowId, T.process, ts(nowOf(opts))],
  );
}

/** Workflow::Create: a new workflow (for example the open-school checklist) for an existing school. */
export async function createWorkflowForSchool(db: Db, opts: MwOptions, definitionId: unknown, schoolExt: unknown) {
  const definition = await first(db, "SELECT * FROM workflow_definition_workflows WHERE id = $1 AND deleted_at IS NULL", [parseInt(String(definitionId ?? ""), 10) || 0]);
  const school = await first(db, "SELECT * FROM schools WHERE external_identifier = $1 AND deleted_at IS NULL", [String(schoolExt ?? "")]);
  if (!definition || !school) throw new CreateError("School or workflow definition not found", 404);
  const workflow = await insert(db, opts, "workflow_instance_workflows", {
    definition_id: definition.id, school_id: school.id, external_identifier: await newExternalId(db, "workflow_instance_workflows"),
  });
  await initializeWorkflow(db, opts, workflow.id);
  // The school's current teacher leaders, who are told about the new tool.
  const partners = await many(
    db,
    `SELECT DISTINCT p.id, p.email, p.first_name FROM people p JOIN school_relationships sr ON sr.person_id = p.id AND sr.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND sr.school_id = $1 AND sr.end_date IS NULL AND sr.start_date IS NOT NULL
        AND EXISTS (SELECT 1 FROM taggings tg JOIN tags t ON t.id = tg.tag_id
                     WHERE tg.taggable_type = 'Person' AND tg.taggable_id = p.id AND lower(t.name) = ANY($2))
      ORDER BY p.id`,
    [school.id, [ROLES.TL.toLowerCase(), ROLES.ETL.toLowerCase()]],
  );
  return { workflow, school, partners };
}

/** SSJ::Team#build_temp_name: partners' first names, their state and classroom ages, then "school". */
async function tempName(db: Db, teamId: number): Promise<string> {
  const partners = await many(
    db,
    `SELECT p.id, p.first_name,
            (SELECT a.state FROM addresses a WHERE a.addressable_type = 'Person' AND a.addressable_id = p.id AND a.deleted_at IS NULL ORDER BY a.id LIMIT 1) AS state
       FROM ssj_team_members m JOIN people p ON p.id = m.person_id AND p.deleted_at IS NULL
      WHERE m.ssj_team_id = $1 AND m.role = 'partner' AND m.deleted_at IS NULL ORDER BY m.id`,
    [teamId],
  );
  const parts: string[] = partners.map((p) => p.first_name).filter((n) => n != null);
  let name = parts.join("-");
  const state = partners.map((p) => p.state).find((s) => s);
  if (state != null) name += `-${state}`;
  const levels: string[] = [];
  for (const p of partners) levels.push(...(await rec.tagNames(db, "Person", p.id, "classroom_age")));
  if (levels.length) name += `-${levels.join("-")}`;
  return `${name ? `${name}-` : ""}school`;
}

export interface Invited { school: Row; users: { user: UserRow; person: Row }[]; opsGuideUser: UserRow; fieldGuide: FieldGuideInvite | null }

/** The school Field Guide has for an invite (Field Guide's POST /schools/for-invite). */
export interface FieldGuideInvite {
  school: { id: string; name: string | null; status: string | null; stage: string | null };
  created: boolean;
  how: "chosen" | "founders" | "created";
  founders: { email: string; personId: string; created: boolean }[];
  supports: { type: string; email: string; personId: string | null; added: boolean }[];
}

/**
 * How an invite reaches Field Guide: a school created in MyWildflower is created in Field Guide too, and an invite checks
 * Field Guide first and links the school it already has.
 *   actingFor  the inviting administrator's email, which Field Guide records with the change (and checks is staff).
 *   preview    true for the connector's preview: nothing is sent to Field Guide, as the preview is rolled back.
 */
export interface InviteFieldGuide { actingFor?: string; preview?: boolean }

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** SSJ::InviteSchool: a new emerging school with its team, startup journey and invitations. */
export async function inviteSchool(db: Db, opts: MwOptions, params: Row, fg: InviteFieldGuide = {}): Promise<Invited> {
  const personByExt = (ext: unknown) => first(db, "SELECT * FROM people WHERE external_identifier = $1 AND deleted_at IS NULL", [String(ext ?? "")]);
  const opsGuide = await personByExt(params.ops_guide_id);
  const rgl = await personByExt(params.rgl_id);
  if (!opsGuide || !rgl) throw new CreateError("Couldn't find Person");
  const opsGuideUser = await rec.userOfPerson(db, opsGuide.id);
  if (!opsGuideUser) throw new CreateError(`Ops guide's user record not created for person_id: ${opsGuide.external_identifier}`);
  if (!(await rec.userOfPerson(db, rgl.id))) throw new CreateError(`RGL's user record not created for person_id: ${rgl.external_identifier}`);

  const definitionId = parseInt(String(params.workflow_id ?? ""), 10) || 0;
  const definition = await first(db, "SELECT * FROM workflow_definition_workflows WHERE id = $1 AND deleted_at IS NULL", [definitionId]);
  if (!definition) throw new CreateError(`Couldn't find Workflow::Definition::Workflow with 'id'=${params.workflow_id ?? ""}`);
  if (definition.published_at == null) throw new CreateError("Workflow definition must be published");
  if (await first(db, "SELECT 1 FROM workflow_definition_workflows WHERE previous_version_id = $1 AND deleted_at IS NULL LIMIT 1", [definition.id])) {
    throw new CreateError("Workflow definition must be the latest version");
  }

  const list: Row[] = Array.isArray(params.etl_people_params) ? params.etl_people_params : Object.values(params.etl_people_params ?? {});
  for (const p of list) if (!String(p?.email ?? "").trim()) throw new CreateError("Validation failed: Email can't be blank");
  const chosenFgSchool = params.fg_school_id == null || params.fg_school_id === "" ? null : String(params.fg_school_id);
  if (chosenFgSchool && !isUuid(chosenFgSchool)) throw new CreateError("fg_school_id must be a Field Guide school id");

  // Field Guide first: the school it already has for these founders, or a new one there. Done before anything is written
  // here, so a refusal leaves nothing behind; a retry finds the same Field Guide school through its founders.
  let fgInvite: FieldGuideInvite | null = null;
  if (opts.fieldGuide && !fg.preview) {
    try {
      fgInvite = await opts.fieldGuide<FieldGuideInvite>("POST", "/schools/for-invite", {
        actingFor: fg.actingFor,
        body: {
          founders: list.map((p) => ({
            firstName: String(p.first_name ?? "").trim() || String(p.email).trim().split("@")[0],
            lastName: String(p.last_name ?? "").trim(),
            email: String(p.email).trim().toLowerCase(),
          })),
          ...(opsGuide.email ? { opsGuideEmail: String(opsGuide.email) } : {}),
          ...(rgl.email ? { growthLeadEmail: String(rgl.email) } : {}),
          ...(chosenFgSchool ? { schoolId: chosenFgSchool } : {}),
        },
      });
    } catch (err: any) {
      // A copy of MyWildflower that isn't connected to Field Guide (a dev workspace) invites here only, as before.
      if (err?.code === "not_configured") fgInvite = null;
      else if (err?.code === "school_ambiguous") {
        const options = (err.details?.schools ?? []) as { id: string; name: string | null; status: string | null }[];
        throw new CreateError(`These founders lead more than one school in Field Guide (${options.map((o) => `${o.name ?? "Unnamed"}, ${o.status ?? "?"}: ${o.id}`).join("; ")}). Invite again with fg_school_id set to the right one`);
      }
      else throw new CreateError(`Field Guide couldn't record this school (${err?.message ?? "unknown error"}), so nothing was changed`);
    }
    // One school here per Field Guide school: an invite for a school MyWildflower already has goes to that school.
    const taken = fgInvite && await first(db, "SELECT external_identifier, name FROM schools WHERE fg_school_id = $1 AND deleted_at IS NULL LIMIT 1", [fgInvite.school.id]);
    if (taken) throw new CreateError(`MyWildflower already has this Field Guide school as ${taken.name} (${taken.external_identifier}); add the founders to that school instead`);
  }
  const fgPersonFor = (email: string) => fgInvite?.founders.find((f) => f.email.trim().toLowerCase() === email)?.personId ?? null;

  const users: Invited["users"] = [];
  for (const p of list) {
    const email = String(p?.email ?? "").trim().toLowerCase();
    if (!email) throw new CreateError("Validation failed: Email can't be blank");
    let person = await first(db, "SELECT * FROM people WHERE email = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1", [email]);
    person ??= await insert(db, opts, "people", { email, external_identifier: await newExternalId(db, "people") });
    let fgPersonId = fgPersonFor(email);
    if (fgPersonId && (await first(db, "SELECT 1 FROM people WHERE fg_person_id = $1 AND id <> $2 AND deleted_at IS NULL LIMIT 1", [fgPersonId, person.id]))) fgPersonId = null;
    person = await update(db, opts, "people", person.id, {
      first_name: person.first_name ?? p.first_name ?? null, last_name: person.last_name ?? p.last_name ?? null, active: false,
      // Linked to the founder's Field Guide record, unless this person is already linked (to them, or someone else).
      ...(fgPersonId && !person.fg_person_id ? { fg_person_id: fgPersonId } : {}),
    });
    await rec.addTag(db, opts, "Person", person.id, "roles", ROLES.ETL);
    users.push({ user: await rec.findOrCreateUser(db, opts, person), person });
  }

  const workflow = await insert(db, opts, "workflow_instance_workflows", {
    definition_id: definition.id, external_identifier: await newExternalId(db, "workflow_instance_workflows"),
  });
  await initializeWorkflow(db, opts, workflow.id);

  const team = await insert(db, opts, "ssj_teams", {
    workflow_id: workflow.id, ops_guide_id: opsGuide.id, regional_growth_lead_id: rgl.id, external_identifier: await newExternalId(db, "ssj_teams"),
  });
  const member = (personId: number, role: string) =>
    insert(db, opts, "ssj_team_members", { person_id: personId, ssj_team_id: team.id, role, status: "active" }, false);
  // One membership per person: the same person can be both the guide and the regional lead (the team row above names
  // them in both places), and a founder who is also support staff stays on the team once. A second row for the same
  // person was refused by the database, which failed the whole invite at its last step.
  const onTeam = new Set<number>();
  const memberOnce = async (personId: number, role: string) => { if (!onTeam.has(personId)) { onTeam.add(personId); await member(personId, role); } };
  await memberOnce(opsGuide.id, "ops_guide");
  await memberOnce(rgl.id, "regional_growth_lead");
  for (const { person } of users) await memberOnce(person.id, "partner");
  const name = await tempName(db, team.id);
  await update(db, opts, "ssj_teams", team.id, { temp_name: name });

  const school = await insert(db, opts, "schools", {
    name: fgInvite?.school.name?.trim() || name, affiliated: false, status: "Emerging", external_identifier: await newExternalId(db, "schools"),
    ...(fgInvite ? { fg_school_id: fgInvite.school.id } : {}),
  });
  await update(db, opts, "workflow_instance_workflows", workflow.id, { school_id: school.id });
  // One relationship per person and school, carrying every role that person holds there.
  const related = new Map<number, Row>();
  const relateOnce = async (person: Row, role: string, attrs: Row = {}) => {
    const sr = related.get(person.id);
    if (!sr) { related.set(person.id, await rec.createRelationship(db, opts, school, person, attrs)); }
    else if (attrs.start_date && !sr.start_date) related.set(person.id, await update(db, opts, "school_relationships", sr.id, attrs));
    const now = related.get(person.id)!;
    await rec.addTag(db, opts, "SchoolRelationship", now.id, "roles", role);
    await rec.copyRolesToPerson(db, opts, now);
  };
  // A founder who has not finished onboarding starts when they do (records.ts). One who already has (they lead or led
  // another school) will never finish it again, so they start today; without a date they never appeared on the roster.
  for (const { person } of users) await relateOnce(person, ROLES.ETL, person.is_onboarded ? { start_date: today(opts) } : {});
  await relateOnce(opsGuide, ROLES.OPS_GUIDE, { start_date: today(opts) });
  await relateOnce(rgl, ROLES.RGL, { start_date: today(opts) });

  for (const entry of users) entry.user = await rec.newEmailToken(db, opts, entry.user);
  return { school, users, opsGuideUser, fieldGuide: fgInvite };
}

/**
 * The yearly roll-over (scripts/create_2025_2026_osc_items.rb in Rails): gives every school's
 * yearly checklist its items for the school year in `schoolYear(opts)`. Safe to run twice; items
 * that already exist are left alone. With `onlyMissing`, only checklists that have no item at all
 * in that school year are looked at, which makes the daily check cheap once the year is made.
 */
export async function createSchoolYearItems(
  opts: MwOptions, { onlyMissing = false }: { onlyMissing?: boolean } = {},
): Promise<{ schoolYear: string; workflows: number; created: number; failed: number }> {
  const year = schoolYear(opts);
  const span = schoolYearSpan(year);
  const workflows = await many(
    opts.pool,
    `SELECT w.id FROM workflow_instance_workflows w JOIN workflow_definition_workflows d ON d.id = w.definition_id
      WHERE d.recurring AND w.deleted_at IS NULL
        AND (NOT $1::boolean OR NOT EXISTS (
              SELECT 1 FROM workflow_instance_processes p
               WHERE p.workflow_id = w.id AND p.deleted_at IS NULL AND p.due_date BETWEEN $2::date AND $3::date))
      ORDER BY w.id`,
    [onlyMissing, span.from, span.to],
  );
  const count = async (db: Db, id: number) =>
    Number((await first(db, "SELECT count(*) AS n FROM workflow_instance_processes WHERE workflow_id = $1 AND deleted_at IS NULL", [id]))?.n ?? 0);
  let created = 0;
  let failed = 0;
  for (const w of workflows) {
    try {
      created += await rec.transaction(opts, async (db) => {
        // Two copies of the app may run the check at once: the second waits here, then finds the items made.
        await db.query("SELECT id FROM workflow_instance_workflows WHERE id = $1 FOR UPDATE", [w.id]);
        const before = await count(db, w.id);
        await initializeWorkflow(db, opts, w.id);
        return (await count(db, w.id)) - before;
      });
    } catch (err) {
      failed++;
      console.error("[mw] school year items failed for workflow", w.id, err);
    }
  }
  return { schoolYear: `${year.start}-${String(year.end).slice(2)}`, workflows: workflows.length, created, failed };
}

/**
 * Runs the roll-over by itself: a minute after start, then every six hours, it makes the current
 * school year's items for any yearly checklist that has none yet. Returns a function that stops it.
 */
export function startSchoolYearRollOver(opts: MwOptions): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await createSchoolYearItems(opts, { onlyMissing: true });
      if (r.workflows) console.log(`[mw] school year ${r.schoolYear}: ${r.created} checklist items made for ${r.workflows} checklists (${r.failed} failed)`);
    } catch (err) {
      console.error("[mw] school year roll-over failed:", (err as Error).message);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(run, 60_000);
  const every = setInterval(run, 6 * 60 * 60_000);
  first.unref?.();
  every.unref?.();
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}
