/**
 * Read-only lookups for an assistant connector (for example a Claude connector the host app runs).
 * Each function takes the signed-in MyWildflower user's id and answers a small plain object,
 * with links to the matching pages of the site. Nothing here writes.
 *
 * Who may see what:
 *  - the directory (people and schools) is open to every signed-in person, as on the site;
 *  - a checklist or startup journey is shown only to people who may act for its school (access.ts:
 *    its teacher leaders, its startup team and that team's guides), and to admins and Wildflower staff.
 */
import { actsForEverySchool, actsForWorkflowSql, combinedJourney } from "./access";
import type { MwOptions } from "./types";
import { FINISHED, STARTED, T } from "./workflow/data";

type Row = Record<string, any>;

export class ConnectorError extends Error {}

export interface Me {
  userId: number;
  personId: number | null;
  isAdmin: boolean;
  /** Wildflower staff (the host's staff list). */
  isStaff?: boolean;
  name: string;
}

export const rows = async (opts: MwOptions, sql: string, args: unknown[] = []): Promise<Row[]> => (await opts.pool.query(sql, args)).rows;
const like = (s: string) => s.replace(/[\\%_]/g, "\\$&");
const fullName = (p: Row) => [p.first_name, p.last_name].filter((s) => (s ?? "").trim()).join(" ");
const place = (r: Row) => [r.city, r.state].filter((s) => (s ?? "").trim()).join(", ") || null;
export const day = (d: unknown) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const clamp = (n: unknown, fallback: number, max: number) => Math.min(Math.max(Math.trunc(Number(n)) || fallback, 1), max);
export const site = (opts: MwOptions, path: string) => `${opts.frontendUrl.replace(/\/$/, "")}${path}`;

const ADDRESS = (type: string, alias: string) =>
  `LEFT JOIN LATERAL (SELECT city, state FROM addresses WHERE addressable_type = '${type}' AND addressable_id = ${alias}.id
     AND deleted_at IS NULL ORDER BY id LIMIT 1) a ON true`;
const TAGS = (type: string, id: string, context: string) =>
  `(SELECT coalesce(array_agg(t.name ORDER BY tg.id), '{}') FROM taggings tg JOIN tags t ON t.id = tg.tag_id
     WHERE tg.taggable_type = '${type}' AND tg.taggable_id = ${id} AND tg.context = '${context}')`;

/** The signed-in person, from the MyWildflower user id. Null when there is no such account. */
export async function connectorUser(opts: MwOptions, userId: number): Promise<Me | null> {
  if (!Number.isInteger(userId)) return null;
  const [u] = await rows(
    opts,
    `SELECT u.id, u.is_admin, u.email, p.id AS person_id, p.first_name, p.last_name
       FROM users u LEFT JOIN people p ON p.id = u.person_id AND p.deleted_at IS NULL
      WHERE u.id = $1 AND u.deleted_at IS NULL`,
    [userId],
  );
  if (!u) return null;
  const isAdmin = u.is_admin === true;
  const isStaff = !isAdmin && (await actsForEverySchool(opts, { email: u.email, is_admin: false }));
  return { userId: u.id, personId: u.person_id ?? null, isAdmin, isStaff, name: fullName(u) || u.email };
}

// ---- directory

export async function findPeople(opts: MwOptions, _me: Me, args: { query: string; limit?: number }) {
  const q = String(args.query ?? "").trim();
  if (!q) throw new ConnectorError("Give a name, a school, a place or a role to look for.");
  const limit = clamp(args.limit, 10, 25);
  const params: unknown[] = [];
  const arg = (v: unknown) => `$${params.push(v)}`;
  const name = "concat_ws(' ', p.first_name, p.last_name)";
  const text = `concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.email, a.city, a.state,
    (SELECT string_agg(s.name, ' ') FROM schools s JOIN school_relationships sr ON sr.school_id = s.id
      WHERE sr.person_id = p.id AND sr.deleted_at IS NULL AND s.deleted_at IS NULL),
    array_to_string(${TAGS("Person", "p.id", "roles")}, ' '))`;
  const where = q.split(/\s+/).map((term) => `${text} ILIKE ${arg(`%${like(term)}%`)}`);
  const found = await rows(
    opts,
    `SELECT p.id, p.external_identifier, p.first_name, p.last_name, p.email, a.city, a.state,
            ${TAGS("Person", "p.id", "roles")} AS roles, count(*) OVER () AS total
       FROM people p ${ADDRESS("Person", "p")}
      WHERE p.deleted_at IS NULL AND p.active IS TRUE AND ${where.join(" AND ")}
      ORDER BY (CASE WHEN ${name} ILIKE ${arg(`${like(q)}%`)} THEN 0 WHEN ${name} ILIKE ${arg(`%${like(q)}%`)} THEN 1 ELSE 2 END),
               lower(${name}), p.id
      LIMIT ${limit}`,
    params,
  );
  const schools = await rows(
    opts,
    `SELECT sr.person_id, s.name, s.external_identifier, ${TAGS("SchoolRelationship", "sr.id", "roles")} AS roles
       FROM school_relationships sr JOIN schools s ON s.id = sr.school_id AND s.deleted_at IS NULL
      WHERE sr.deleted_at IS NULL AND sr.end_date IS NULL AND sr.person_id = ANY($1) ORDER BY sr.id`,
    [found.map((p) => p.id)],
  );
  return {
    total: Number(found[0]?.total ?? 0),
    people: found.map((p) => ({
      id: p.external_identifier,
      name: fullName(p),
      email: p.email ?? null,
      location: place(p),
      roles: p.roles,
      schools: schools
        .filter((s) => s.person_id === p.id)
        .map((s) => ({ id: s.external_identifier, name: s.name, roles: s.roles })),
      link: site(opts, `/network/people/${p.external_identifier}`),
    })),
  };
}

export async function findSchools(opts: MwOptions, _me: Me, args: { query: string; limit?: number }) {
  const q = String(args.query ?? "").trim();
  if (!q) throw new ConnectorError("Give a school name, a place or a charter to look for.");
  const limit = clamp(args.limit, 10, 25);
  const params: unknown[] = [];
  const arg = (v: unknown) => `$${params.push(v)}`;
  const text = `concat_ws(' ', s.name, s.short_name, s.governance_type, s.charter_string, a.city, a.state,
    array_to_string(${TAGS("School", "s.id", "previous_names")}, ' '))`;
  const where = q.split(/\s+/).map((term) => `${text} ILIKE ${arg(`%${like(term)}%`)}`);
  const found = await rows(
    opts,
    `SELECT s.id, s.external_identifier, s.name, s.website, s.email, s.phone, s.governance_type, s.charter_string, s.opened_on,
            a.city, a.state, ${TAGS("School", "s.id", "ages_served")} AS ages, count(*) OVER () AS total
       FROM schools s ${ADDRESS("School", "s")}
      WHERE s.deleted_at IS NULL AND s.directory_visible IS TRUE AND ${where.join(" AND ")}
      ORDER BY (CASE WHEN s.name ILIKE ${arg(`${like(q)}%`)} THEN 0 WHEN s.name ILIKE ${arg(`%${like(q)}%`)} THEN 1 ELSE 2 END),
               lower(s.name), s.id
      LIMIT ${limit}`,
    params,
  );
  const people = await rows(
    opts,
    `SELECT sr.school_id, p.first_name, p.last_name, p.external_identifier, ${TAGS("SchoolRelationship", "sr.id", "roles")} AS roles
       FROM school_relationships sr JOIN people p ON p.id = sr.person_id AND p.deleted_at IS NULL AND p.active IS TRUE
      WHERE sr.deleted_at IS NULL AND sr.end_date IS NULL AND sr.school_id = ANY($1) ORDER BY sr.id`,
    [found.map((s) => s.id)],
  );
  return {
    total: Number(found[0]?.total ?? 0),
    schools: found.map((s) => ({
      id: s.external_identifier,
      name: s.name,
      location: place(s),
      governance: s.governance_type ?? null,
      charter: s.charter_string ?? null,
      agesServed: s.ages,
      openedOn: day(s.opened_on),
      website: s.website ?? null,
      email: s.email ?? null,
      phone: s.phone ?? null,
      people: people
        .filter((p) => p.school_id === s.id)
        .map((p) => ({ id: p.external_identifier, name: fullName(p), roles: p.roles })),
      link: site(opts, `/network/schools/${s.external_identifier}`),
    })),
  };
}

// ---- checklists and the startup journey

const WORKFLOWS = `SELECT w.id, w.external_identifier, w.current_phase, w.school_id, d.name, d.recurring,
         s.external_identifier AS school_ext, s.name AS school_name, tm.temp_name AS team_name,
         tm.ops_guide_id, tm.regional_growth_lead_id
    FROM workflow_instance_workflows w
    LEFT JOIN workflow_definition_workflows d ON d.id = w.definition_id
    LEFT JOIN schools s ON s.deleted_at IS NULL AND (s.id = w.school_id OR s.workflow_id = w.id)
    LEFT JOIN ssj_teams tm ON tm.workflow_id = w.id AND tm.deleted_at IS NULL
   WHERE w.deleted_at IS NULL`;

/** True for a workflow of a school the person acts for, or of a startup team they belong to or guide (access.ts). */
const MINE = (person: string) => actsForWorkflowSql(person, "w.id");

export function describeWorkflow(opts: MwOptions, w: Row) {
  const checklist = w.recurring === true;
  const path = !w.school_ext
    ? "/your-schools"
    : checklist
      ? `/school/${w.school_ext}/open-school/${w.external_identifier}/checklist`
      : `/school/${w.school_ext}/ssj/${w.external_identifier}/milestones`;
  return {
    id: w.external_identifier,
    kind: checklist ? "open school checklist" : "school startup journey",
    name: w.name ?? null,
    school: w.school_ext ? { id: w.school_ext, name: w.school_name } : null,
    team: w.school_ext ? undefined : (w.team_name ?? undefined),
    currentPhase: checklist ? undefined : (w.current_phase ?? undefined),
    link: site(opts, path),
  };
}

export async function myWorkflows(opts: MwOptions, me: Me): Promise<Row[]> {
  if (me.personId == null) return [];
  if (await combinedJourney(opts.pool)) {
    if (me.userId == null) return [];
    return rows(opts, `${WORKFLOWS} AND school_access.journey_allowed($1,$2,w.id,true) ORDER BY w.id`, [me.userId, me.personId]);
  }
  return rows(opts, `${WORKFLOWS} AND ${MINE("$1::bigint")} ORDER BY w.id`, [me.personId]);
}

/** The workflow with this id, if the person may see it. */
export async function workflowFor(opts: MwOptions, me: Me, id: string): Promise<Row> {
  const [w] = await combinedJourney(opts.pool)
    ? await rows(opts, `${WORKFLOWS} AND w.external_identifier=$1 AND $2::bigint IS NOT NULL AND school_access.journey_allowed($2,$3,w.id,true)`,
        [String(id ?? "").trim(), me.userId, me.personId])
    : await rows(opts, `${WORKFLOWS} AND w.external_identifier = $1 AND ($2::boolean OR ${MINE("$3::bigint")})`, [
    String(id ?? "").trim(),
    me.isAdmin || me.isStaff === true,
    me.personId,
  ]);
  if (!w) {
    throw new ConnectorError(
      "No checklist or startup journey with that id is open to this person. Use mywildflower_my_schools to list the ones they can see.",
    );
  }
  return w;
}

export const statusOf = (p: Row) =>
  p.completion_status === FINISHED ? "done" : p.completion_status === STARTED ? "in progress" : p.dependency_cache === 1 ? "to do" : "up next";
const ORDER = ["in progress", "to do", "up next", "done"];
const STEPS_BY_DEFAULT = 60;

export async function processesOf(opts: MwOptions, workflowIds: number[]): Promise<Row[]> {
  return rows(
    opts,
    `SELECT p.id, p.workflow_id, p.external_identifier, p.title, p.position, p.steps_count, p.completed_steps_count,
            p.completion_status, p.dependency_cache, p.suggested_start_date, p.due_date, p.completed_at,
            ${TAGS(T.process, "p.id", "categories")} AS categories, ${TAGS(T.process, "p.id", "phase")} AS phases
       FROM workflow_instance_processes p
      WHERE p.deleted_at IS NULL AND p.workflow_id = ANY($1) ORDER BY p.position ASC NULLS LAST, p.id`,
    [workflowIds],
  );
}

const item = (p: Row) => ({
  id: p.external_identifier,
  title: p.title,
  status: statusOf(p),
  phase: p.phases[0] ?? undefined,
  categories: p.categories.length ? p.categories : undefined,
  startBy: day(p.suggested_start_date) ?? undefined,
  dueDate: day(p.due_date) ?? undefined,
  completedOn: day(p.completed_at) ?? undefined,
  steps: `${p.completed_steps_count ?? 0} of ${p.steps_count ?? 0} done`,
});

const counts = (list: Row[]) => {
  const out: Record<string, number> = { total: list.length, done: 0, "in progress": 0, "to do": 0, "up next": 0 };
  for (const p of list) out[statusOf(p)] += 1;
  return out;
};

/** The person's schools, and the checklists and startup journeys they can open. */
export async function mySchools(opts: MwOptions, me: Me) {
  const schools =
    me.personId == null
      ? []
      : await combinedJourney(opts.pool)
        ? await rows(opts, `SELECT s.external_identifier,s.name,a.city,a.state,ARRAY[r.role] AS roles
            FROM schools s ${ADDRESS("School","s")}
            CROSS JOIN LATERAL school_access.journey_role($1,$2,s.id,true) AS r(role)
            WHERE $1::bigint IS NOT NULL AND s.deleted_at IS NULL AND r.role IS NOT NULL ORDER BY s.name`, [me.userId,me.personId])
        : await rows(
          opts,
          `SELECT s.external_identifier, s.name, a.city, a.state, ${TAGS("SchoolRelationship", "sr.id", "roles")} AS roles
             FROM school_relationships sr JOIN schools s ON s.id = sr.school_id AND s.deleted_at IS NULL ${ADDRESS("School", "s")}
            WHERE sr.person_id = $1 AND sr.deleted_at IS NULL AND sr.end_date IS NULL ORDER BY sr.id`,
          [me.personId],
        );
  const workflows = await myWorkflows(opts, me);
  const processes = workflows.length ? await processesOf(opts, workflows.map((w) => w.id)) : [];
  // The startup team's Wildflower support: its Operations Guide and Regional Growth Lead.
  const guideIds = Array.from(new Set(workflows.flatMap((w) => [w.ops_guide_id, w.regional_growth_lead_id]).filter((id) => id != null)));
  const guides = guideIds.length
    ? new Map((await rows(opts, "SELECT id, external_identifier, first_name, last_name, email FROM people WHERE id = ANY($1) AND deleted_at IS NULL", [guideIds])).map((p) => [p.id, p]))
    : new Map<number, Row>();
  const guide = (id: number | null, role: string) => {
    const p = id == null ? null : guides.get(id);
    return p ? { role, name: fullName(p), email: p.email ?? null, link: site(opts, `/network/people/${p.external_identifier}`) } : null;
  };
  return {
    person: me.name,
    schools: schools.map((s) => ({
      id: s.external_identifier,
      name: s.name,
      location: place(s),
      yourRoles: s.roles,
      link: site(opts, `/school/${s.external_identifier}`),
    })),
    workflows: workflows.map((w) => ({
      ...describeWorkflow(opts, w),
      milestones: counts(processes.filter((p) => p.workflow_id === w.id)),
      supportTeam: [guide(w.ops_guide_id, "Operations Guide"), guide(w.regional_growth_lead_id, "Regional Growth Lead")].filter(Boolean),
    })),
  };
}

/** Milestones that are not done yet, across the person's checklists (or one of them), most pressing first. */
export async function openChecklistItems(opts: MwOptions, me: Me, args: { workflow_id?: string; school_id?: string; limit?: number }) {
  const limit = clamp(args.limit, 40, 200);
  let workflows = args.workflow_id ? [await workflowFor(opts, me, args.workflow_id)] : await myWorkflows(opts, me);
  if (args.school_id) {
    workflows = workflows.filter((w) => w.school_ext === args.school_id);
    if (!workflows.length) throw new ConnectorError("This person has no checklist or startup journey at that school.");
  }
  if (!workflows.length) return { workflows: [], note: "This person has no school checklist or startup journey in MyWildflower." };
  const processes = await processesOf(opts, workflows.map((w) => w.id));
  const rank = (p: Row) => ORDER.indexOf(statusOf(p));
  return {
    workflows: workflows.map((w) => {
      const all = processes.filter((p) => p.workflow_id === w.id);
      const open = all
        .filter((p) => p.completion_status !== FINISHED)
        .sort((a, b) => rank(a) - rank(b) || (day(a.due_date) ?? "9999").localeCompare(day(b.due_date) ?? "9999") || (a.position ?? 0) - (b.position ?? 0));
      return {
        ...describeWorkflow(opts, w),
        milestones: counts(all),
        open: open.slice(0, limit).map(item),
        notShown: Math.max(open.length - limit, 0) || undefined,
      };
    }),
    statuses: "in progress = started; to do = can be started now; up next = waits on earlier milestones",
  };
}

/** A whole checklist or startup journey: every milestone in order with its status, what it waits on, and its steps. */
export async function getWorkflow(
  opts: MwOptions,
  me: Me,
  args: { workflow_id: string; phase?: string; status?: string; include_steps?: boolean },
) {
  const w = await workflowFor(opts, me, args.workflow_id);
  const all = await processesOf(opts, [w.id]);
  const phase = args.phase?.trim().toLowerCase();
  const status = args.status?.trim().toLowerCase();
  const shown = all.filter((p) => (!phase || p.phases.some((x: string) => x.toLowerCase() === phase)) && (!status || statusOf(p) === status));
  const ids = shown.map((p) => p.id);

  const waits = await rows(
    opts,
    `SELECT dep.workable_id, pre.title, pre.completion_status FROM workflow_instance_dependencies dep
       JOIN workflow_instance_processes pre ON pre.id = dep.prerequisite_workable_id AND pre.deleted_at IS NULL
      WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
        AND dep.workable_id = ANY($2) ORDER BY pre.position, pre.id`,
    [T.process, ids],
  );
  // A long checklist with every step is too much to read at once: steps come only when asked for, or for a shorter list.
  const withSteps = args.include_steps ?? shown.length <= STEPS_BY_DEFAULT;
  const steps =
    !withSteps
      ? []
      : await rows(
          opts,
          `SELECT s.id, s.external_identifier, s.process_id, coalesce(s.title, d.title) AS title, coalesce(s.kind, d.kind) AS kind,
                  coalesce(s.completion_type, d.completion_type) AS completion_type,
                  (SELECT coalesce(json_agg(json_build_object('name', concat_ws(' ', ap.first_name, ap.last_name), 'id', ap.external_identifier,
                                                              'person', sa.assignee_id, 'done', sa.completed_at IS NOT NULL,
                                                              'option', (SELECT o.description FROM workflow_decision_options o WHERE o.id = sa.selected_option_id)) ORDER BY sa.id), '[]')
                     FROM workflow_instance_step_assignments sa LEFT JOIN people ap ON ap.id = sa.assignee_id
                    WHERE sa.step_id = s.id) AS assignments,
                  (SELECT coalesce(json_agg(json_build_object('id', o.external_identifier, 'text', o.description) ORDER BY o.created_at, o.id), '[]')
                     FROM workflow_decision_options o WHERE d.id IS NOT NULL AND o.decision_id = d.id) AS options
             FROM workflow_instance_steps s
             LEFT JOIN workflow_definition_steps d ON d.id = s.definition_id AND d.deleted_at IS NULL
            WHERE s.deleted_at IS NULL AND s.process_id = ANY($1)
            ORDER BY coalesce(s.position, d.position) ASC NULLS LAST, s.id`,
          [ids],
        );
  const stepView = (s: Row) => {
    const people: { name: string; id: string | null; person: number | null; done: boolean; option: string | null }[] = s.assignments;
    const mine = people.filter((a) => a.person != null && a.person === me.personId);
    // A step each person does for themselves counts as done only for the people who did it.
    const done = s.completion_type === "each_person" ? mine.some((a) => a.done) : people.some((a) => a.done);
    const others = people.filter((a) => !a.done && a.name).map((a) => a.name);
    const decision = s.kind === "decision";
    return {
      id: s.external_identifier,
      title: s.title,
      done,
      decision: decision ? true : undefined,
      options: decision && !done && s.options.length ? s.options : undefined,
      decided: decision ? (people.find((a) => a.done && a.option)?.option ?? undefined) : undefined,
      eachPersonDoesThis: s.completion_type === "each_person" ? true : undefined,
      assignedTo: others.length ? others : undefined,
      assignees: people.length ? people.filter((a) => a.id).map((a) => ({ id: a.id, name: a.name, done: a.done })) : undefined,
      doneBy: people.filter((a) => a.done && a.name).map((a) => a.name).join(", ") || undefined,
    };
  };

  return {
    ...describeWorkflow(opts, w),
    milestones: counts(all),
    statuses: "done; in progress = started; to do = can be started now; up next = waits on earlier milestones",
    showing: phase || status ? `${shown.length} of ${all.length} milestones` : undefined,
    list: shown.map((p) => ({
      ...item(p),
      waitsOn:
        waits
          .filter((d) => d.workable_id === p.id && d.completion_status !== FINISHED)
          .map((d) => d.title)
          .join("; ") || undefined,
      stepList: withSteps ? steps.filter((s) => s.process_id === p.id).map(stepView) : undefined,
    })),
    stepsLeftOut:
      !withSteps && args.include_steps === undefined
        ? "Steps are left out because the list is long. Narrow it with phase or status, or pass include_steps true."
        : undefined,
  };
}
