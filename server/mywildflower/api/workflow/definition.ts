/**
 * The workflow editor's reads: definitions of workflows, processes and steps, and the
 * V1::Workflow::Definition serializers. Ids here are the database ids, as in Rails.
 */
import type { Ctx, Row, Serializer } from "../jsonapi";
import { primeTags, processTags, T } from "./data";
import { recurringType } from "./create";

const cols = (...names: string[]): Record<string, true> => Object.fromEntries(names.map((n) => [n, true as const]));
const byId: Serializer["id"] = (row) => String(row.id);
const q = async (ctx: Ctx, sql: string, args: unknown[] = []) => (await ctx.opts.pool.query(sql, args)).rows as Row[];
const group = (rows: Row[], key: string) => {
  const out = new Map<number, Row[]>();
  for (const r of rows) out.set(r[key], [...(out.get(r[key]) ?? []), r]);
  return out;
};
/** The workflow the request is about, when the serializer was given one (Rails params[:workflow_id]). */
const scope = (ctx: Ctx): number | null => {
  const id = parseInt(String(ctx.params.workflow_id ?? ""), 10);
  return Number.isFinite(id) ? id : null;
};

interface Cache {
  steps: Map<number, Row[]>;
  selected: Map<number, Row[]>;
  dependencies: Map<number, Row[]>;
  prerequisiteOf: Map<number, Row[]>;
  processes: Map<number, Row>;
  instances: Map<number, number>;
  documents: Map<number, Row[]>;
  options: Map<number, Row[]>;
}
function cacheOf(ctx: Ctx): Cache {
  const params = ctx.params as { __definition?: Cache };
  return (params.__definition ??= {
    steps: new Map(), selected: new Map(), dependencies: new Map(), prerequisiteOf: new Map(), processes: new Map(),
    instances: new Map(), documents: new Map(), options: new Map(),
  });
}

export const workflowById = async (ctx: Ctx, id: unknown) =>
  (await q(ctx, "SELECT * FROM workflow_definition_workflows WHERE id = $1 AND deleted_at IS NULL", [parseInt(String(id), 10) || 0]))[0] ?? null;

/** The newest version of each workflow name. */
export const latestWorkflows = (ctx: Ctx) =>
  q(ctx, "SELECT DISTINCT ON (name) * FROM workflow_definition_workflows WHERE deleted_at IS NULL ORDER BY name, version DESC");

export async function findProcesses(ctx: Ctx, where = "TRUE", args: unknown[] = [], tail = "ORDER BY p.id"): Promise<Row[]> {
  const rows = await q(ctx, `SELECT p.* FROM workflow_definition_processes p WHERE p.deleted_at IS NULL AND ${where} ${tail}`, args);
  for (const r of rows) cacheOf(ctx).processes.set(r.id, r);
  return rows;
}
export const processById = async (ctx: Ctx, id: unknown) => (await findProcesses(ctx, "p.id = $1", [parseInt(String(id), 10) || 0]))[0] ?? null;

/** The processes a workflow shows: all of them while it is a draft, without the removed ones once published. */
export const displayedProcesses = (ctx: Ctx, workflow: Row) =>
  q(
    ctx,
    `SELECT p.* FROM workflow_definition_selected_processes sp
       JOIN workflow_definition_processes p ON p.id = sp.process_id AND p.deleted_at IS NULL
      WHERE sp.workflow_id = $1 AND sp.deleted_at IS NULL ${workflow.published_at != null ? "AND sp.state <> 'removed'" : ""}
      ORDER BY sp.position, sp.id`,
    [workflow.id],
  );

export async function preload(ctx: Ctx, processes: Row[]) {
  const cache = cacheOf(ctx);
  const ids = [...new Set(processes.map((p) => p.id))].filter((id) => !cache.steps.has(id));
  if (!ids.length) return;
  await primeTags(ctx, T.defProcess, ids);
  const [steps, selected, dependencies, blocking, instances] = await Promise.all([
    q(ctx, "SELECT * FROM workflow_definition_steps WHERE process_id = ANY($1) AND deleted_at IS NULL ORDER BY position ASC, id", [ids]),
    q(ctx, "SELECT * FROM workflow_definition_selected_processes WHERE process_id = ANY($1) AND deleted_at IS NULL ORDER BY position, id", [ids]),
    q(ctx, "SELECT * FROM workflow_definition_dependencies WHERE workable_type = $1 AND workable_id = ANY($2) AND deleted_at IS NULL ORDER BY id", [T.defProcess, ids]),
    q(ctx, "SELECT * FROM workflow_definition_dependencies WHERE prerequisite_workable_type = $1 AND prerequisite_workable_id = ANY($2) AND deleted_at IS NULL", [T.defProcess, ids]),
    q(ctx, "SELECT definition_id, count(*)::int AS n FROM workflow_instance_processes WHERE definition_id = ANY($1) AND deleted_at IS NULL GROUP BY 1", [ids]),
  ]);
  const prereqIds = [...new Set(dependencies.filter((d) => d.prerequisite_workable_type === T.defProcess).map((d) => d.prerequisite_workable_id))];
  const missing = prereqIds.filter((id) => !cache.processes.has(id));
  if (missing.length) await findProcesses(ctx, "p.id = ANY($1)", [missing]);
  const g = { steps: group(steps, "process_id"), selected: group(selected, "process_id"), deps: group(dependencies, "workable_id"), blocking: group(blocking, "prerequisite_workable_id") };
  const counts = new Map(instances.map((r) => [r.definition_id as number, r.n as number]));
  for (const id of ids) {
    cache.steps.set(id, g.steps.get(id) ?? []);
    cache.selected.set(id, g.selected.get(id) ?? []);
    cache.dependencies.set(id, g.deps.get(id) ?? []);
    cache.prerequisiteOf.set(id, g.blocking.get(id) ?? []);
    cache.instances.set(id, counts.get(id) ?? 0);
  }
}

const part = <K extends "steps" | "selected" | "dependencies" | "prerequisiteOf">(name: K) => async (ctx: Ctx, process: Row): Promise<Row[]> => {
  await preload(ctx, [process]);
  return cacheOf(ctx)[name].get(process.id) ?? [];
};
const stepsOf = part("steps");
const selectedOf = part("selected");
const dependenciesOf = part("dependencies");
const prerequisiteOf = part("prerequisiteOf");
const inScope = (ctx: Ctx, rows: Row[]) => (scope(ctx) == null ? rows : rows.filter((r) => r.workflow_id === scope(ctx)));

async function prerequisitesOf(ctx: Ctx, process: Row): Promise<Row[]> {
  const deps = inScope(ctx, await dependenciesOf(ctx, process)).filter((d) => d.prerequisite_workable_type === T.defProcess);
  const cache = cacheOf(ctx).processes;
  return deps.map((d) => cache.get(d.prerequisite_workable_id)).filter((p): p is Row => !!p);
}

async function preloadSteps(ctx: Ctx, steps: Row[]) {
  const cache = cacheOf(ctx);
  const ids = steps.map((s) => s.id).filter((id) => !cache.documents.has(id));
  if (!ids.length) return;
  const [documents, options] = await Promise.all([
    q(ctx, "SELECT * FROM documents WHERE documentable_type = $1 AND documentable_id = ANY($2) ORDER BY id", [T.defStep, ids]),
    q(ctx, "SELECT * FROM workflow_decision_options WHERE decision_id = ANY($1) ORDER BY id", [ids]),
  ]);
  const d = group(documents, "documentable_id");
  const o = group(options, "decision_id");
  for (const id of ids) {
    cache.documents.set(id, d.get(id) ?? []);
    cache.options.set(id, o.get(id) ?? []);
  }
}
const stepPart = (name: "documents" | "options") => async (step: Row, ctx: Ctx): Promise<Row[]> => {
  await preloadSteps(ctx, [step]);
  return cacheOf(ctx)[name].get(step.id) ?? [];
};

export const stepById = async (ctx: Ctx, id: unknown, processId?: unknown) => {
  const args: unknown[] = [parseInt(String(id), 10) || 0];
  if (processId !== undefined) args.push(parseInt(String(processId), 10) || 0);
  return (await q(ctx, `SELECT * FROM workflow_definition_steps WHERE id = $1 AND deleted_at IS NULL ${processId !== undefined ? "AND process_id = $2" : ""}`, args))[0] ?? null;
};
export const selectedProcessById = async (ctx: Ctx, id: unknown) =>
  (await q(ctx, "SELECT * FROM workflow_definition_selected_processes WHERE id = $1 AND deleted_at IS NULL", [parseInt(String(id), 10) || 0]))[0] ?? null;

// ---- serializers

export const AdminDocumentSerializer: Serializer = {
  type: "adminDocument", id: byId, attributes: cols("inheritance_type", "title", "title_es", "link", "updated_at"),
};
export const AdminDecisionOptionSerializer: Serializer = {
  type: "adminDecisionOption", id: byId, attributes: cols("description", "description_es"),
};
export const SelectedProcessSerializer: Serializer = {
  type: "selectedProcess", id: byId, attributes: cols("workflow_id", "process_id", "position", "state"),
};
export const DependencySerializer: Serializer = {
  type: "dependency", id: byId,
  attributes: cols("id", "workflow_id", "workable_type", "workable_id", "prerequisite_workable_type", "prerequisite_workable_id", "created_at", "updated_at"),
};

export const DefinitionStepSerializer: Serializer = {
  type: "step", id: byId,
  attributes: cols(
    "title", "title_es", "description", "description_es", "kind", "position", "completion_type", "decision_question",
    "decision_question_es", "min_worktime", "max_worktime",
  ),
  relationships: {
    decision_options: { kind: "many", serializer: () => AdminDecisionOptionSerializer, get: stepPart("options") },
    documents: { kind: "many", serializer: () => AdminDocumentSerializer, get: stepPart("documents") },
  },
};

const phase = async (p: Row, ctx: Ctx) => (await processTags(ctx, T.defProcess, p.id, "phase"))[0] ?? null;
const categories = (p: Row, ctx: Ctx) => processTags(ctx, T.defProcess, p.id, "categories");
const published = (row: Row) => row.published_at != null;

export const DefinitionProcessSerializer: Serializer = {
  type: "process", id: byId,
  attributes: {
    ...cols("title", "title_es", "description", "description_es", "version", "duration", "due_months", "recurring"),
    recurring_type: (p) => recurringType(p),
    phase,
    published,
    categories,
    num_of_instances: async (p, ctx) => {
      await preload(ctx, [p]);
      return cacheOf(ctx).instances.get(p.id) ?? 0;
    },
  },
  relationships: {
    steps: { kind: "many", serializer: () => DefinitionStepSerializer, get: (p, ctx) => stepsOf(ctx, p) },
    selected_processes: { kind: "many", serializer: () => SelectedProcessSerializer, get: async (p, ctx) => inScope(ctx, await selectedOf(ctx, p)) },
    prerequisites: { kind: "many", serializer: () => DefinitionProcessSerializer, get: (p, ctx) => prerequisitesOf(ctx, p) },
    workable_dependencies: { kind: "many", serializer: () => DependencySerializer, get: async (p, ctx) => inScope(ctx, await dependenciesOf(ctx, p)) },
  },
};

export const BasicProcessSerializer: Serializer = {
  type: "basicProcess", id: byId,
  attributes: {
    ...cols("title", "title_es", "version"),
    recurring_type: (p) => recurringType(p),
    ...cols("duration", "due_months"),
    phase,
    published,
    num_of_steps: async (p, ctx) => (await stepsOf(ctx, p)).length,
    categories,
    is_prerequisite: async (p, ctx) => (scope(ctx) == null ? null : inScope(ctx, await prerequisiteOf(ctx, p)).length > 0),
    prerequisite_titles: async (p, ctx) => (scope(ctx) == null ? null : (await prerequisitesOf(ctx, p)).map((x) => x.title)),
  },
  relationships: {
    selected_processes: {
      kind: "many", nullable: true, serializer: () => SelectedProcessSerializer,
      get: async (p, ctx) => (scope(ctx) == null ? null : inScope(ctx, await selectedOf(ctx, p))),
    },
  },
};

export const DefinitionWorkflowSerializer: Serializer = {
  type: "workflow", id: byId,
  attributes: {
    ...cols("name", "description", "created_at", "rollout_started_at", "rollout_completed_at", "previous_version_id", "needs_support", "recurring"),
    num_of_versions: async (w, ctx) =>
      (await q(ctx, "SELECT count(*)::int AS n FROM workflow_definition_workflows WHERE name IS NOT DISTINCT FROM $1 AND deleted_at IS NULL", [w.name]))[0].n,
    version: (w) => `v${w.version ?? ""}`,
    num_of_instances: async (w, ctx) =>
      (await q(ctx, "SELECT count(*)::int AS n FROM workflow_instance_workflows WHERE definition_id = $1 AND deleted_at IS NULL", [w.id]))[0].n,
    published,
    rollout_in_progress: (w) => w.rollout_started_at != null && w.rollout_completed_at == null,
  },
  relationships: {
    processes: {
      kind: "many", nullable: true, serializer: () => BasicProcessSerializer,
      get: async (w, ctx) => {
        if (scope(ctx) == null) return null;
        const rows = await displayedProcesses(ctx, w);
        await preload(ctx, rows);
        return rows;
      },
    },
  },
};
