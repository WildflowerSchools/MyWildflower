/** The V1::Workflow serializers of the Rails app, attribute for attribute. */
import { OMIT, serialize, type Ctx, type Row, type Serializer } from "../jsonapi";
import { PersonSerializer } from "../serializers";
import { personById } from "../store";
import * as data from "./data";
import { CATEGORIES, FINISHED, PHASES, STARTED, STATUS, T, UNSTARTED } from "./data";

const cols = (...names: string[]): Record<string, true> => Object.fromEntries(names.map((n) => [n, true as const]));
const me = (ctx: Ctx) => (ctx.params.personId as number | null | undefined) ?? null;

/** Rails' distance_of_time_in_words for a number of minutes, first letter capitalised. */
export function worktime(minutes: number | null | undefined): string | null {
  if (minutes == null) return null;
  const m = Math.round(minutes);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  let words: string;
  if (m <= 1) words = m === 0 ? "less than a minute" : "1 minute";
  else if (m < 45) words = `${m} minutes`;
  else if (m < 90) words = "about 1 hour";
  else if (m < 1440) words = `about ${Math.round(m / 60)} hours`;
  else if (m < 2520) words = "1 day";
  else if (m < 43200) words = `${Math.round(m / 1440)} days`;
  else if (m < 64800) words = "about 1 month";
  else if (m < 525600) words = `${Math.round(m / 43200)} months`;
  else words = `about ${plural(Math.round(m / 525600), "year")}`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The titles of the unfinished milestones a process waits on. */
async function waitingOn(ctx: Ctx, processId: number): Promise<string[]> {
  const process = await data.processById(ctx, processId);
  if (!process || process.completion_status === FINISHED) return [];
  const pre = await data.prerequisitesOf(ctx, process);
  return pre.filter((p) => p.completion_status !== FINISHED).map((p) => String(p.title ?? "").trim()).filter(Boolean);
}

export function processStatus(process: Row): string {
  if (process.completion_status === UNSTARTED) return process.dependency_cache === 1 ? "to do" : "up next";
  if (process.completion_status === STARTED) return "in progress";
  if (process.completion_status === FINISHED) return "done";
  throw new Error(`Unknown status for process ${process.id} ${process.completion_status} ${process.dependency_cache}`);
}

export const WorkflowSerializer: Serializer = {
  type: "workflow",
  attributes: { ...cols("name", "description"), version: "definition_version", ...cols("recurring", "visible") },
  // Rails declared an unnamed link whose value never varied; kept so the response is the same.
  links: () => ({ "": "/v1/workflow/workflows/external_identifier" }),
};

export const DocumentSerializer: Serializer = {
  type: "document",
  attributes: cols("inheritance_type", "title", "title_es", "link", "updated_at"),
};

export const DecisionOptionSerializer: Serializer = {
  type: "decisionOption",
  attributes: cols("description", "description_es"),
};

export const StepAssignmentSerializer: Serializer = {
  type: "assignment",
  id: (row) => String(row.id),
  attributes: { completed_at: true, assigned_at: "created_at" },
  relationships: {
    assignee: { kind: "one", serializer: () => PersonSerializer, get: (row, ctx) => personById(ctx, row.assignee_id) },
  },
};

const assignedTo = async (step: Row, ctx: Ctx, personId: number | null) =>
  personId != null && (await data.assignmentsOf(ctx, step)).some((a) => a.assignee_id === personId);
const completedByMe = async (step: Row, ctx: Ctx, personId: number | null) =>
  personId != null && (await data.assignmentsOf(ctx, step)).some((a) => a.assignee_id === personId && a.completed_at != null);

export async function completedFor(step: Row, ctx: Ctx, personId: number | null): Promise<boolean> {
  if (step.completion_type === "each_person") return completedByMe(step, ctx, personId);
  if (step.completion_type === "one_per_group") return (await data.assignmentsOf(ctx, step)).some((a) => a.completed_at != null);
  return false;
}

const ifDecision = (fn: (step: Row, ctx: Ctx) => unknown) => (step: Row, ctx: Ctx) => (data.isDecision(step) ? fn(step, ctx) : OMIT);

export const StepSerializer: Serializer = {
  type: "step",
  attributes: {
    ...cols("title", "title_es", "kind", "position", "description", "description_es", "completion_type"),
    min_worktime: (s) => (s.def_id != null ? worktime(s.def_min_worktime) : null),
    max_worktime: (s) => (s.def_id != null ? worktime(s.def_max_worktime) : null),
    is_decision: (s) => data.isDecision(s),
    decision_question: ifDecision((s) => s.def_decision_question ?? null),
    decision_question_es: ifDecision((s) => s.def_decision_question_es ?? null),
    // A choice is only kept once the step is completed.
    selected_option: ifDecision(async (s, ctx) => {
      const assignments = await data.assignmentsOf(ctx, s);
      const options = await data.decisionOptionsOf(ctx, s);
      const ext = (a: Row | undefined) => options.find((o) => o.id === a?.selected_option_id)?.external_identifier ?? null;
      if (s.completion_type === "each_person") return ext(assignments.find((a) => a.assignee_id === me(ctx)));
      const chosen = assignments.filter((a) => a.selected_option_id != null);
      chosen.sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at) || a.id - b.id);
      return ext(chosen[0]);
    }),
    is_assigned_to_me: (s, ctx) => assignedTo(s, ctx, me(ctx)),
    // "Can assign" means: can put yourself on the step.
    can_assign: async (s, ctx) => {
      const personId = me(ctx);
      if (personId == null || !(await data.canSelfAssign(ctx, s.process_id, personId))) return false;
      return !(await assignedTo(s, ctx, personId)) && !(await completedFor(s, ctx, personId));
    },
    can_unassign: (s, ctx) => assignedTo(s, ctx, me(ctx)),
    is_complete: (s, ctx) => completedFor(s, ctx, me(ctx)),
    // A step can't be finished while its milestone waits on others (actions.ts, mustBeReady), so the page greys it out.
    can_complete: async (s, ctx) => !(await completedFor(s, ctx, me(ctx))) && !(await waitingOn(ctx, s.process_id)).length,
    waiting_on: async (s, ctx) => waitingOn(ctx, s.process_id),
    can_uncomplete: async (s, ctx) => {
      const process = await data.processById(ctx, s.process_id);
      return process?.completed_at == null && (await completedByMe(s, ctx, me(ctx)));
    },
  },
  relationships: {
    process: { kind: "one", serializer: () => ProcessSerializer, get: (s, ctx) => data.processById(ctx, s.process_id) },
    documents: { kind: "many", serializer: () => DocumentSerializer, get: (s, ctx) => data.documentsOf(ctx, s) },
    assignments: { kind: "many", serializer: () => StepAssignmentSerializer, get: (s, ctx) => data.assignmentsOf(ctx, s) },
    decision_options: {
      kind: "many",
      serializer: () => DecisionOptionSerializer,
      get: (s, ctx) => data.decisionOptionsOf(ctx, s),
      if: (s) => data.isDecision(s),
    },
  },
};

export const ProcessSerializer: Serializer = {
  type: "process",
  attributes: {
    ...cols(
      "title", "title_es", "position", "steps_count", "completed_steps_count", "description", "description_es",
      "suggested_start_date", "due_date", "recurring_type",
    ),
    status: (p) => processStatus(p),
    categories: (p, ctx) => data.processTags(ctx, T.process, p.id, "categories"),
    phase: async (p, ctx) => (await data.processTags(ctx, T.process, p.id, "phase"))[0] ?? null,
    steps_assigned_count: async (p, ctx) => (await data.stepsOf(ctx, p)).filter((s) => s.assigned === true).length,
  },
  relationships: {
    workflow: { kind: "one", serializer: () => WorkflowSerializer, get: (p, ctx) => data.workflowById(ctx, p.workflow_id) },
    steps: { kind: "many", serializer: () => StepSerializer, get: (p, ctx) => data.stepsOf(ctx, p) },
    prerequisite_processes: {
      kind: "many",
      serializer: () => ProcessSerializer,
      get: (p, ctx) => data.prerequisitesOf(ctx, p),
      if: (_p, ctx) => !!ctx.params.prerequisites,
    },
  },
};

export const ResourceSerializer: Serializer = {
  type: "resource",
  attributes: {
    ...cols("title", "title_es", "link", "updated_at"),
    categories: (doc, ctx) => data.processTags(ctx, doc.proc_type, doc.proc_id, "categories"),
  },
};

/** The dashboard's milestone counts by phase, category and due date (V1::ProcessProgressSerializer). */
export async function processProgress(processes: Row[], ctx: Ctx) {
  const sorted = (statuses: string[]) => [...statuses].sort((a, b) => STATUS.indexOf(a) - STATUS.indexOf(b));
  type Bucket = { name: unknown; total: number; statuses: string[] };
  const add = (b: Bucket | undefined, status: string) => {
    if (!b) return;
    b.total += 1;
    b.statuses.push(status);
  };
  const parameterize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

  const byPhase = new Map<string, Bucket>(PHASES.map((p) => [p, { name: p, total: 0, statuses: [] }]));
  const byCategory = new Map<string, Bucket>(CATEGORIES.map((c) => [parameterize(c), { name: c, total: 0, statuses: [] }]));
  const byDue = new Map<string, Bucket>();
  for (const p of processes) {
    const status = processStatus(p);
    const phase = (await data.processTags(ctx, T.process, p.id, "phase"))[0];
    if (phase) add(byPhase.get(phase), status);
    for (const c of await data.processTags(ctx, T.process, p.id, "categories")) add(byCategory.get(parameterize(c)), status);
    if (p.due_date != null) {
      if (!byDue.has(p.due_date)) byDue.set(p.due_date, { name: p.due_date, total: 0, statuses: [] });
      add(byDue.get(p.due_date), status);
    }
  }
  const done = (m: Map<string, Bucket>) => [...m.values()].map((b) => ({ ...b, statuses: sorted(b.statuses) }));
  return { by_phase: done(byPhase), by_category: done(byCategory), by_due_month: done(byDue) };
}

/** Documents grouped for the resources page (V1::ResourcesByCategorySerializer). */
export async function resourcesByCategory(documents: Row[], ctx: Ctx) {
  await data.primeDocumentTags(ctx, documents);
  const byCategory = new Map<string, unknown[]>(CATEGORIES.map((c) => [c, []]));
  const byPhase = new Map<string, unknown[]>(PHASES.map((p) => [p, []]));
  for (const doc of documents) {
    const one = await serialize(ResourceSerializer, doc, ctx);
    for (const c of await data.processTags(ctx, doc.proc_type, doc.proc_id, "categories")) byCategory.get(c)?.push(one);
    for (const p of await data.processTags(ctx, doc.proc_type, doc.proc_id, "phase")) byPhase.get(p)?.push(one);
  }
  const list = (m: Map<string, unknown[]>) => [...m].map(([key, value]) => ({ [key]: value }));
  return { resources: { by_phase: list(byPhase), by_category: list(byCategory) } };
}
