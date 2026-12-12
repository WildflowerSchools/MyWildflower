/**
 * Reads of the workflow tables (the school startup journey and the open-school checklist).
 * A request can touch hundreds of steps, so rows are loaded in batches and kept for the
 * length of the request.
 */
import type { Ctx, Row } from "../jsonapi";
import { tags as tagsOf } from "../store";

export const PHASES = ["visioning", "planning", "startup"];
export const OPEN_PHASE = "open";
export const CATEGORIES = [
  "Albums, Advice & Network Membership",
  "Finance",
  "Facilities",
  "Fundraising",
  "Governance & Compliance",
  "Human Resources",
  "Community & Family Engagement",
  "Classroom & Program Practices",
];
export const STATUS = ["in progress", "to do", "up next", "done"];
export const UNSTARTED = 0;
export const STARTED = 2;
export const FINISHED = 3;
export const STEP_INCREMENT = 1000;

export const T = {
  process: "Workflow::Instance::Process",
  step: "Workflow::Instance::Step",
  defProcess: "Workflow::Definition::Process",
  defStep: "Workflow::Definition::Step",
} as const;

export type Query = (sql: string, args?: unknown[]) => Promise<{ rows: Row[] }>;

interface Cache {
  workflows: Map<number, Row | null>;
  processes: Map<number, Row | null>;
  stepsOfProcess: Map<number, Row[]>;
  prerequisites: Map<number, Row[]>;
  assignments: Map<number, Row[]>;
  documents: Map<number, Row[]>;
  options: Map<number, Row[]>;
  canSelfAssign: Map<number, boolean>;
}

function cacheOf(ctx: Ctx): Cache {
  const params = ctx.params as { __workflow?: Cache };
  return (params.__workflow ??= {
    workflows: new Map(),
    processes: new Map(),
    stepsOfProcess: new Map(),
    prerequisites: new Map(),
    assignments: new Map(),
    documents: new Map(),
    options: new Map(),
    canSelfAssign: new Map(),
  });
}

const q = async (ctx: Ctx, sql: string, args: unknown[] = []) => (await ctx.opts.pool.query(sql, args)).rows as Row[];
const group = (rows: Row[], key: string) => {
  const out = new Map<number, Row[]>();
  for (const r of rows) out.set(r[key], [...(out.get(r[key]) ?? []), r]);
  return out;
};
const missing = <V>(map: Map<number, V>, ids: number[]) => [...new Set(ids)].filter((id) => id != null && !map.has(id));

// ---- workflows

const WORKFLOW_SQL = `SELECT w.*, d.name, d.description, d.version AS definition_version, d.recurring
  FROM workflow_instance_workflows w LEFT JOIN workflow_definition_workflows d ON d.id = w.definition_id
 WHERE w.deleted_at IS NULL`;

export async function workflowByExt(ctx: Ctx, ext: string): Promise<Row | null> {
  const row = (await q(ctx, `${WORKFLOW_SQL} AND w.external_identifier = $1`, [ext]))[0] ?? null;
  if (row) cacheOf(ctx).workflows.set(row.id, row);
  return row;
}

export async function workflowById(ctx: Ctx, id: number | null): Promise<Row | null> {
  if (id == null) return null;
  const cache = cacheOf(ctx).workflows;
  if (!cache.has(id)) cache.set(id, (await q(ctx, `${WORKFLOW_SQL} AND w.id = $1`, [id]))[0] ?? null);
  return cache.get(id) ?? null;
}

/** The workflow of the startup team the person is an active member of (Rails find_team). */
export async function teamWorkflowId(ctx: Ctx, personId: number | null): Promise<number | null> {
  if (personId == null) return null;
  const rows = await q(
    ctx,
    `SELECT t.workflow_id FROM ssj_team_members m JOIN ssj_teams t ON t.id = m.ssj_team_id AND t.deleted_at IS NULL
      WHERE m.person_id = $1 AND m.status = 'active' AND m.deleted_at IS NULL ORDER BY m.id LIMIT 1`,
    [personId],
  );
  return rows[0]?.workflow_id ?? null;
}

// ---- processes

export async function findProcesses(ctx: Ctx, where: string, args: unknown[], tail = "ORDER BY p.id"): Promise<Row[]> {
  const rows = await q(ctx, `SELECT p.* FROM workflow_instance_processes p WHERE p.deleted_at IS NULL AND ${where} ${tail}`, args);
  const cache = cacheOf(ctx);
  for (const r of rows) cache.processes.set(r.id, r);
  return rows;
}

/** What kind of school a checklist is for, which decides which "(charter specific)" style items it shows. */
export type SchoolKind = "charter" | "independent" | null;
export function schoolKindOf(school: Row | null | undefined): SchoolKind {
  if (!school) return null;
  const g = String(school.governance_type ?? "").trim().toLowerCase();
  if (g === "charter" || school.charter_id != null) return "charter";
  if (["non-profit", "llc", "for-profit"].includes(g)) return "independent";
  return null;
}
/**
 * Whether a checklist item is meant for this kind of school. Items say so in their title, such as
 * "Hold monthly board meeting (charter specific)" or "(independent school specific) Meet with your board".
 * When the kind is not known, every item shows.
 */
export function fitsSchool(title: unknown, kind: SchoolKind): boolean {
  const t = String(title ?? "").toLowerCase();
  if (kind === "independent") return !/\bcharter[ -]specific\b/.test(t);
  if (kind === "charter") return !/\bindependent( school)?[ -]specific\b/.test(t);
  return true;
}
export async function schoolKindOfWorkflow(ctx: Ctx, workflow: Row): Promise<SchoolKind> {
  if (workflow.school_id == null) return null;
  const rows = await q(ctx, "SELECT governance_type, charter_id FROM schools WHERE id = $1 AND deleted_at IS NULL", [workflow.school_id]);
  return schoolKindOf(rows[0]);
}

/** Not-done items due in an earlier month of the school year that `date` falls in (September to August). */
export async function overdueProcesses(ctx: Ctx, workflowId: number, date: string): Promise<Row[]> {
  const [y, m] = date.split("-").map(Number);
  const yearStart = `${m >= 9 ? y : y - 1}-09-01`;
  return findProcesses(
    ctx,
    `p.workflow_id = $1 AND p.due_date < date_trunc('month', $2::date)::date AND p.due_date >= $3::date
       AND p.completion_status IS DISTINCT FROM $4`,
    [workflowId, date, yearStart, FINISHED],
    "ORDER BY p.due_date, p.id",
  );
}

export const processByExt = async (ctx: Ctx, ext: string) => (await findProcesses(ctx, "p.external_identifier = $1", [ext]))[0] ?? null;

export async function processById(ctx: Ctx, id: number): Promise<Row | null> {
  const cache = cacheOf(ctx).processes;
  if (!cache.has(id)) {
    cache.set(id, null);
    await findProcesses(ctx, "p.id = $1", [id]);
  }
  return cache.get(id) ?? null;
}

/** Tag names of many records at once, handed to the shared per-request tag lookup. */
export async function primeTags(ctx: Ctx, type: string, ids: number[]) {
  const need = [...new Set(ids)].filter((id) => !ctx.memo.has(`tags:${type}:${id}`));
  if (!need.length) return;
  const rows = await q(
    ctx,
    `SELECT tg.taggable_id, tg.context, t.name FROM taggings tg JOIN tags t ON t.id = tg.tag_id
      WHERE tg.taggable_type = $1 AND tg.taggable_id = ANY($2) ORDER BY tg.id`,
    [type, need],
  );
  const byId = new Map<number, Record<string, string[]>>(need.map((id) => [id, {}]));
  for (const r of rows) ((byId.get(r.taggable_id) as Record<string, string[]>)[r.context] ??= []).push(r.name);
  for (const [id, value] of byId) ctx.memo.set(`tags:${type}:${id}`, Promise.resolve(value));
}

export const processTags = async (ctx: Ctx, type: string, id: number, context: "categories" | "phase") =>
  (await tagsOf(ctx, type, id))[context] ?? [];

/**
 * Loads what the serializers need for these processes: tags, prerequisites and steps;
 * with deep, also each step's assignments, documents and decision options.
 */
export async function preloadProcesses(ctx: Ctx, processes: Row[], deep: boolean) {
  const cache = cacheOf(ctx);
  const ids = processes.map((p) => p.id);
  await primeTags(ctx, T.process, ids);

  const needPrereqs = missing(cache.prerequisites, ids);
  if (needPrereqs.length) {
    const rows = await q(
      ctx,
      `SELECT dep.workable_id AS __for, p.* FROM workflow_instance_dependencies dep
         JOIN workflow_instance_processes p ON p.id = dep.prerequisite_workable_id AND p.deleted_at IS NULL
        WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
          AND dep.workable_id = ANY($2) ORDER BY p.position ASC, p.id`,
      [T.process, needPrereqs],
    );
    const grouped = group(rows, "__for");
    for (const id of needPrereqs) {
      cache.prerequisites.set(id, (grouped.get(id) ?? []).map(({ __for, ...p }) => p));
    }
  }

  const needSteps = missing(cache.stepsOfProcess, ids);
  if (needSteps.length) {
    const rows = await findSteps(ctx, "s.process_id = ANY($1)", [needSteps], "ORDER BY s.position ASC, s.id");
    const grouped = group(rows, "process_id");
    for (const id of needSteps) cache.stepsOfProcess.set(id, grouped.get(id) ?? []);
  }
  if (deep) await preloadSteps(ctx, ids.flatMap((id) => cache.stepsOfProcess.get(id) ?? []));
}

export async function prerequisitesOf(ctx: Ctx, process: Row): Promise<Row[]> {
  await preloadProcesses(ctx, [process], false);
  return cacheOf(ctx).prerequisites.get(process.id) ?? [];
}

export async function stepsOf(ctx: Ctx, process: Row): Promise<Row[]> {
  await preloadProcesses(ctx, [process], false);
  return cacheOf(ctx).stepsOfProcess.get(process.id) ?? [];
}

// ---- steps

/** A step row with the fall-backs the Rails model applied: its own value, else its definition's. */
const STEP_SQL = `SELECT s.*, d.id AS def_id, d.title AS def_title, d.description AS def_description, d.kind AS def_kind,
       d.position AS def_position, d.completion_type AS def_completion_type, d.min_worktime AS def_min_worktime,
       d.max_worktime AS def_max_worktime, d.decision_question AS def_decision_question,
       d.decision_question_es AS def_decision_question_es
  FROM workflow_instance_steps s
  LEFT JOIN workflow_definition_steps d ON d.id = s.definition_id AND d.deleted_at IS NULL
 WHERE s.deleted_at IS NULL`;

function withFallbacks(row: Row): Row {
  return {
    ...row,
    raw_position: row.position,
    title: row.title ?? row.def_title ?? null,
    description: row.def_description ?? null,
    kind: row.kind ?? row.def_kind ?? null,
    position: row.position ?? row.def_position ?? null,
    completion_type: row.completion_type ?? row.def_completion_type ?? null,
  };
}

export async function findSteps(ctx: Ctx, where: string, args: unknown[], tail = "ORDER BY s.id", query?: Query): Promise<Row[]> {
  const sql = `${STEP_SQL} AND ${where} ${tail}`;
  const rows = query ? (await query(sql, args)).rows : await q(ctx, sql, args);
  return rows.map(withFallbacks);
}

export const stepByExt = async (ctx: Ctx, ext: string) => (await findSteps(ctx, "s.external_identifier = $1", [ext]))[0] ?? null;

export const isDecision = (step: Row) => step.kind === "decision";
export const isManual = (step: Row) => step.def_id == null;

export async function preloadSteps(ctx: Ctx, steps: Row[]) {
  const cache = cacheOf(ctx);
  const need = steps.filter((s) => !cache.assignments.has(s.id));
  if (!need.length) return;
  const ids = need.map((s) => s.id);
  const defIds = [...new Set(need.map((s) => s.def_id).filter((id) => id != null))];

  const [assignments, own, inherited, options] = await Promise.all([
    q(ctx, "SELECT * FROM workflow_instance_step_assignments WHERE step_id = ANY($1) ORDER BY id", [ids]),
    q(ctx, "SELECT * FROM documents WHERE documentable_type = $1 AND documentable_id = ANY($2) ORDER BY id", [T.step, ids]),
    q(ctx, "SELECT * FROM documents WHERE documentable_type = $1 AND documentable_id = ANY($2) ORDER BY id", [T.defStep, defIds]),
    q(ctx, "SELECT * FROM workflow_decision_options WHERE decision_id = ANY($1) ORDER BY created_at ASC, id", [defIds]),
  ]);
  const byStep = group(assignments, "step_id");
  const ownDocs = group(own, "documentable_id");
  const inheritedDocs = group(inherited, "documentable_id");
  const optionsByDef = group(options, "decision_id");
  for (const s of need) {
    cache.assignments.set(s.id, byStep.get(s.id) ?? []);
    const mine = ownDocs.get(s.id) ?? [];
    cache.documents.set(s.id, mine.length ? mine : s.def_id != null ? (inheritedDocs.get(s.def_id) ?? []) : []);
    cache.options.set(s.id, s.def_id != null ? (optionsByDef.get(s.def_id) ?? []) : []);
  }
}

const stepPart = (name: "assignments" | "documents" | "options") => async (ctx: Ctx, step: Row): Promise<Row[]> => {
  await preloadSteps(ctx, [step]);
  return cacheOf(ctx)[name].get(step.id) ?? [];
};
export const assignmentsOf = stepPart("assignments");
export const documentsOf = stepPart("documents");
export const decisionOptionsOf = stepPart("options");

/**
 * Whether the person may put themselves on steps of this process: they must be a teacher
 * leader or emerging teacher leader of the school the workflow belongs to.
 */
export async function canSelfAssign(ctx: Ctx, processId: number, personId: number): Promise<boolean> {
  const process = await processById(ctx, processId);
  if (!process) return false;
  const cache = cacheOf(ctx).canSelfAssign;
  if (!cache.has(process.workflow_id)) {
    const rows = await q(
      ctx,
      `SELECT EXISTS (
         SELECT 1 FROM taggings tg JOIN tags t ON t.id = tg.tag_id
          WHERE tg.taggable_type = 'SchoolRelationship' AND tg.context = 'roles'
            AND t.name IN ('Teacher Leader', 'Emerging Teacher Leader')
            AND tg.taggable_id = (
              SELECT sr.id FROM school_relationships sr JOIN workflow_instance_workflows w ON w.school_id = sr.school_id
               WHERE w.id = $1 AND sr.person_id = $2 AND sr.deleted_at IS NULL ORDER BY sr.id LIMIT 1)
       ) AS ok`,
      [process.workflow_id, personId],
    );
    cache.set(process.workflow_id, !!rows[0].ok);
  }
  return cache.get(process.workflow_id) as boolean;
}

// ---- documents of a whole workflow (the resources pages)

/** Each row carries proc_type and proc_id: the process whose categories and phase describe the document. */
export async function instanceDocuments(ctx: Ctx, workflowId: number): Promise<Row[]> {
  return q(
    ctx,
    `SELECT doc.*, $2::text AS proc_type, s.process_id AS proc_id, s.id AS step_id
       FROM documents doc JOIN workflow_instance_steps s ON s.id = doc.documentable_id AND s.deleted_at IS NULL
       JOIN workflow_instance_processes p ON p.id = s.process_id AND p.deleted_at IS NULL
      WHERE doc.documentable_type = $3 AND p.workflow_id = $1 ORDER BY doc.id`,
    [workflowId, T.process, T.step],
  );
}

export async function definitionDocuments(ctx: Ctx, workflowId: number): Promise<Row[]> {
  return q(
    ctx,
    `SELECT DISTINCT ON (doc.id) doc.*, $2::text AS proc_type, ds.process_id AS proc_id, s.id AS step_id
       FROM workflow_instance_steps s
       JOIN workflow_instance_processes p ON p.id = s.process_id AND p.deleted_at IS NULL
       JOIN workflow_definition_steps ds ON ds.id = s.definition_id AND ds.deleted_at IS NULL
       JOIN documents doc ON doc.documentable_type = $3 AND doc.documentable_id = ds.id
      WHERE s.deleted_at IS NULL AND p.workflow_id = $1 ORDER BY doc.id, s.id`,
    [workflowId, T.defProcess, T.defStep],
  );
}

export async function primeDocumentTags(ctx: Ctx, documents: Row[]) {
  for (const type of [T.process, T.defProcess]) {
    await primeTags(ctx, type, documents.filter((d) => d.proc_type === type).map((d) => d.proc_id));
  }
}

export const primeProcessTags = (ctx: Ctx, ids: number[]) => primeTags(ctx, T.process, ids);
