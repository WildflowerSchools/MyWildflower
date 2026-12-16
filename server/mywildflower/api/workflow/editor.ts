/**
 * The workflow editor's changes: the services under app/services/workflow/definition in the
 * Rails app, and the model rules they relied on. Each exported function runs inside the
 * caller's transaction, except publishWorkflow, which opens one per school workflow.
 */
import { ts } from "../db";
import type { Row } from "../jsonapi";
import { insert, newExternalId, nowOf, setTags, tagNames, today, transaction, update, type Db } from "../records";
import type { MwOptions } from "../types";
import { createDependencyInstance, createProcesses, definitionParts, dueDate } from "./create";
import { T, UNSTARTED, FINISHED } from "./data";

/** A change the rules do not allow, reported with this status. */
export class EditorError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}
export class NotFound extends EditorError {
  constructor(what: string) {
    super(`Couldn't find ${what}`, 404);
  }
}

const SP_INCREMENT = 1000;
const STEP_INCREMENT = 1000;
const many = async (db: Db, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows as Row[];
const first = async (db: Db, sql: string, args: unknown[] = []) => (await many(db, sql, args))[0] as Row | undefined;
const int = (v: unknown) => parseInt(String(v ?? ""), 10) || 0;
const list = (v: unknown): Row[] => (v == null ? [] : Array.isArray(v) ? v : typeof v === "object" ? Object.values(v as object) : []);
const pick = (src: Row, keys: string[]): Row => Object.fromEntries(keys.filter((k) => src[k] !== undefined).map((k) => [k, src[k]]));
const softDelete = (db: Db, opts: MwOptions, table: string, where: string, args: unknown[]) =>
  db.query(`UPDATE ${table} SET deleted_at = $1 WHERE deleted_at IS NULL AND ${where}`, [ts(nowOf(opts)), ...args]);

const workflowRow = async (db: Db, id: unknown) => {
  const row = await first(db, "SELECT * FROM workflow_definition_workflows WHERE id = $1 AND deleted_at IS NULL", [int(id)]);
  if (!row) throw new NotFound("Workflow::Definition::Workflow");
  return row;
};
const processRow = async (db: Db, id: unknown) => {
  const row = await first(db, "SELECT * FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [int(id)]);
  if (!row) throw new NotFound("Workflow::Definition::Process");
  return row;
};
const selectedRow = async (db: Db, id: unknown) => {
  const row = await first(db, "SELECT * FROM workflow_definition_selected_processes WHERE id = $1 AND deleted_at IS NULL", [int(id)]);
  if (!row) throw new NotFound("Workflow::Definition::SelectedProcess");
  return row;
};
const instanceCount = async (db: Db, processId: number) =>
  (await first(db, "SELECT count(*)::int AS n FROM workflow_instance_processes WHERE definition_id = $1 AND deleted_at IS NULL", [processId]))!.n as number;

// ---- selected-process states (the AASM state machine of the Rails model)

const EVENTS: Record<string, [string[], string]> = {
  replicate: [["initialized"], "replicated"],
  remove: [["replicated", "repositioned"], "removed"],
  reposition: [["added", "replicated", "repositioned"], "repositioned"],
  revert: [["removed", "upgraded", "repositioned"], "replicated"],
  upgrade: [["replicated", "repositioned"], "upgraded"],
  add: [["initialized"], "added"],
};
async function fire(db: Db, opts: MwOptions, sp: Row, event: keyof typeof EVENTS): Promise<Row> {
  const [from, to] = EVENTS[event];
  if (!from.includes(sp.state)) throw new EditorError(`Event '${event}' cannot transition from '${sp.state}'.`);
  return update(db, opts, "workflow_definition_selected_processes", sp.id, { state: to });
}

async function createSelectedProcess(db: Db, opts: MwOptions, workflowId: number, processId: number, position: unknown): Promise<Row> {
  let pos = position == null || position === "" ? null : int(position);
  if (pos == null) {
    const last = await first(
      db, "SELECT position FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND deleted_at IS NULL ORDER BY position DESC NULLS LAST LIMIT 1", [workflowId],
    );
    pos = (last?.position ?? 0) + SP_INCREMENT;
  }
  return insert(db, opts, "workflow_definition_selected_processes", { workflow_id: workflowId, process_id: processId, position: pos, state: "initialized" });
}

// ---- steps

const STEP_COLUMNS = [
  "title", "title_es", "description", "description_es", "kind", "position", "completion_type", "min_worktime", "max_worktime",
  "decision_question", "decision_question_es",
];
const KINDS = ["decision", "default"];
const COMPLETION_TYPES = ["each_person", "one_per_group"];

/** Creates or updates a step with its nested documents and decision options (accepts_nested_attributes_for). */
export async function saveStep(db: Db, opts: MwOptions, existing: Row | null, processId: number, params: Row, prefix = ""): Promise<Row> {
  const changes = pick(params, STEP_COLUMNS);
  const next = { ...(existing ?? {}), ...changes };
  const problems: string[] = [];
  if (!next.kind) problems.push(`${prefix}Kind can't be blank`);
  if (!KINDS.includes(next.kind)) problems.push(`${prefix}Kind is not included in the list`);
  if (!next.completion_type) problems.push(`${prefix}Completion type can't be blank`);
  if (!COMPLETION_TYPES.includes(next.completion_type)) problems.push(`${prefix}Completion type is not included in the list`);
  if (problems.length) throw new EditorError(`Validation failed: ${problems.join(", ")}`);

  let step: Row;
  if (existing) {
    step = Object.keys(changes).length ? await update(db, opts, "workflow_definition_steps", existing.id, changes) : existing;
  } else {
    if (changes.position == null) {
      const last = await first(
        db, "SELECT position FROM workflow_definition_steps WHERE process_id = $1 AND deleted_at IS NULL ORDER BY position DESC NULLS LAST LIMIT 1", [processId],
      );
      changes.position = (last?.position ?? 0) + STEP_INCREMENT;
    }
    step = await insert(db, opts, "workflow_definition_steps", { ...changes, process_id: processId });
  }
  for (const d of list(params.decision_options_attributes)) {
    const values = pick(d, ["description", "description_es"]);
    if (d.id != null) {
      const found = await first(db, "SELECT id FROM workflow_decision_options WHERE id = $1 AND decision_id = $2", [int(d.id), step.id]);
      if (!found) throw new NotFound("Workflow::DecisionOption");
      await update(db, opts, "workflow_decision_options", found.id, values);
    } else {
      await insert(db, opts, "workflow_decision_options", { ...values, decision_id: step.id, external_identifier: await newExternalId(db, "workflow_decision_options") });
    }
  }
  for (const d of list(params.documents_attributes)) {
    const values = pick(d, ["title", "title_es", "link"]);
    if (d.id != null) {
      const found = await first(db, "SELECT id FROM documents WHERE id = $1 AND documentable_type = $2 AND documentable_id = $3", [int(d.id), T.defStep, step.id]);
      if (!found) throw new NotFound("Document");
      await update(db, opts, "documents", found.id, values);
    } else {
      await insert(db, opts, "documents", { ...values, documentable_type: T.defStep, documentable_id: step.id, external_identifier: await newExternalId(db, "documents") });
    }
  }
  return step;
}

const INSTANT_STEP = [
  "title", "title_es", "description", "description_es", "position", "completion_type", "min_worktime", "max_worktime",
  "decision_question", "decision_question_es",
];
const STEP_PARAMS = ["id", "process_id", ...STEP_COLUMNS, "decision_options_attributes", "documents_attributes"];

/** Changes a step. In a published process the change also reaches every school's copy of the step at once. */
export async function updateStep(db: Db, opts: MwOptions, stepId: unknown, processId: unknown, params: Row): Promise<Row> {
  const step = await first(db, "SELECT * FROM workflow_definition_steps WHERE id = $1 AND process_id = $2 AND deleted_at IS NULL", [int(stepId), int(processId)]);
  if (!step) throw new NotFound("Workflow::Definition::Step");
  const process = await first(db, "SELECT * FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [step.process_id]);
  const given = pick(params, STEP_PARAMS);
  if (process?.published_at != null) {
    const refused = Object.keys(given).filter((k) => !INSTANT_STEP.includes(k) && !k.endsWith("_attributes"));
    if (refused.length) throw new EditorError(`Attribute(s) cannot be an instantaneously changed: ${refused.join(", ")}`);
    const saved = await saveStep(db, opts, step, step.process_id, given);
    const scalar = pick(given, INSTANT_STEP);
    const keys = Object.keys(scalar);
    if (keys.length) {
      await db.query(
        `UPDATE workflow_instance_steps SET ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(", ")} WHERE definition_id = $1 AND deleted_at IS NULL`,
        [step.id, ...keys.map((k) => scalar[k])],
      );
    }
    return saved;
  }
  if (given.position != null && (String(int(given.position)) !== String(given.position) || int(given.position) < 1)) {
    throw new EditorError("position must be an integer greater than 0");
  }
  return saveStep(db, opts, step, step.process_id, given);
}

export async function createStep(db: Db, opts: MwOptions, processId: unknown, params: Row): Promise<Row> {
  const process = await processRow(db, processId);
  return saveStep(db, opts, null, process.id, pick(params, STEP_PARAMS));
}

export async function deleteStep(db: Db, opts: MwOptions, stepId: unknown) {
  const { rowCount } = await softDelete(db, opts, "workflow_definition_steps", "id = $2", [int(stepId)]);
  if (!rowCount) throw new NotFound("Workflow::Definition::Step");
}

// ---- processes

const PROCESS_COLUMNS = ["version", "title", "title_es", "description", "description_es", "recurring", "duration", "due_months"];
const tagList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : String(v ?? "").split(",")).map((s) => s.trim()).filter(Boolean);

/** Creates or updates a process with its tags, steps, workflow placements and prerequisites. */
export async function saveProcess(db: Db, opts: MwOptions, existing: Row | null, params: Row): Promise<Row> {
  const changes = pick(params, PROCESS_COLUMNS);
  if (changes.due_months !== undefined) changes.due_months = changes.due_months == null ? null : list(changes.due_months).map(int);
  if (changes.recurring !== undefined) changes.recurring = changes.recurring === true || changes.recurring === "true" || changes.recurring === 1;
  const next = { ...(existing ?? {}), ...changes };
  if (next.previous_version_id != null) {
    const previous = await first(db, "SELECT recurring FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [next.previous_version_id]);
    if (previous && !!next.recurring !== !!previous.recurring) {
      throw new EditorError(next.recurring ? "Cannot be recurring if previous version is not" : "Must be recurring if previous version is");
    }
  }
  const process = existing
    ? Object.keys(changes).length ? await update(db, opts, "workflow_definition_processes", existing.id, changes) : existing
    : await insert(db, opts, "workflow_definition_processes", changes);
  if (params.phase_list !== undefined) await setTags(db, opts, T.defProcess, process.id, "phase", tagList(params.phase_list));
  if (params.category_list !== undefined) await setTags(db, opts, T.defProcess, process.id, "categories", tagList(params.category_list));

  for (const s of list(params.steps_attributes)) {
    let step: Row | null = null;
    if (s.id != null) {
      step = (await first(db, "SELECT * FROM workflow_definition_steps WHERE id = $1 AND process_id = $2 AND deleted_at IS NULL", [int(s.id), process.id])) ?? null;
      if (!step) throw new NotFound("Workflow::Definition::Step");
    }
    await saveStep(db, opts, step, process.id, s, "Steps ");
  }
  for (const sp of list(params.selected_processes_attributes)) {
    if (sp.id != null) {
      const found = await first(db, "SELECT id FROM workflow_definition_selected_processes WHERE id = $1 AND process_id = $2 AND deleted_at IS NULL", [int(sp.id), process.id]);
      if (!found) throw new NotFound("Workflow::Definition::SelectedProcess");
      await update(db, opts, "workflow_definition_selected_processes", found.id, pick(sp, ["workflow_id", "position"]));
    } else {
      if (sp.workflow_id == null) throw new EditorError("Validation failed: Selected processes workflow must exist");
      await workflowRow(db, sp.workflow_id);
      await createSelectedProcess(db, opts, int(sp.workflow_id), process.id, sp.position);
    }
  }
  for (const d of list(params.workable_dependencies_attributes)) {
    const values = pick(d, ["workflow_id", "prerequisite_workable_type", "prerequisite_workable_id"]);
    if (d.id != null) {
      const found = await first(
        db, "SELECT id FROM workflow_definition_dependencies WHERE id = $1 AND workable_type = $2 AND workable_id = $3 AND deleted_at IS NULL", [int(d.id), T.defProcess, process.id],
      );
      if (!found) throw new NotFound("Workflow::Definition::Dependency");
      await update(db, opts, "workflow_definition_dependencies", found.id, values);
    } else {
      if (values.workflow_id == null) throw new EditorError("Validation failed: Workable dependencies workflow must exist");
      if (values.prerequisite_workable_id == null) throw new EditorError("Validation failed: Workable dependencies prerequisite workable must exist");
      await insert(db, opts, "workflow_definition_dependencies", {
        prerequisite_workable_type: T.defProcess, ...values, workable_type: T.defProcess, workable_id: process.id,
      });
    }
  }
  return process;
}

const PROCESS_PARAMS = [...PROCESS_COLUMNS, "phase_list", "category_list", "steps_attributes", "selected_processes_attributes", "workable_dependencies_attributes"];
const INSTANT_PROCESS = ["title", "title_es", "description", "description_es", "category_list"];

export const createProcess = (db: Db, opts: MwOptions, params: Row) => saveProcess(db, opts, null, pick(params, PROCESS_PARAMS));

/** Changes a process. Once published, only wording and categories can change, and they reach every school's copy at once. */
export async function updateProcess(db: Db, opts: MwOptions, processId: unknown, params: Row): Promise<Row> {
  const process = await processRow(db, processId);
  const given = pick(params, PROCESS_PARAMS);
  if (process.published_at == null) return saveProcess(db, opts, process, given);

  const refused = Object.keys(given).filter((k) => !INSTANT_PROCESS.includes(k));
  if (refused.length) throw new EditorError(`Attribute(s) cannot be an instantaneously changed: ${refused.join(", ")}`, 400);
  const saved = await saveProcess(db, opts, process, given);
  const scalar = pick(given, ["title", "title_es", "description", "description_es"]);
  const keys = Object.keys(scalar);
  if (keys.length) {
    await db.query(
      `UPDATE workflow_instance_processes SET ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(", ")} WHERE definition_id = $1 AND deleted_at IS NULL`,
      [process.id, ...keys.map((k) => scalar[k])],
    );
  }
  if (given.category_list !== undefined) {
    const instances = await many(db, "SELECT id FROM workflow_instance_processes WHERE definition_id = $1 AND deleted_at IS NULL", [process.id]);
    for (const i of instances) await setTags(db, opts, T.process, i.id, "categories", tagList(given.category_list));
  }
  return saved;
}

async function destroyProcess(db: Db, opts: MwOptions, process: Row) {
  if (await instanceCount(db, process.id)) throw new EditorError("Cannot destroy process with existing instances");
  await softDelete(db, opts, "workflow_definition_processes", "id = $2", [process.id]);
}

export async function deleteProcess(db: Db, opts: MwOptions, processId: unknown) {
  const process = await processRow(db, processId);
  if (await instanceCount(db, process.id)) throw new EditorError("Cannot delete process because it has instances");
  await softDelete(db, opts, "workflow_definition_processes", "id = $2", [process.id]);
}

// ---- workflows

async function assertUniqueVersion(db: Db, name: unknown, version: unknown) {
  const taken = await first(
    db, "SELECT 1 FROM workflow_definition_workflows WHERE name IS NOT DISTINCT FROM $1 AND version IS NOT DISTINCT FROM $2 AND deleted_at IS NULL", [name ?? null, version ?? null],
  );
  if (taken) throw new EditorError("Validation failed: name and version combination must be unique for non-deleted records");
}
const workflowParams = (params: Row) => {
  const out = pick(params, ["version", "name", "description"]);
  if (out.version != null) out.version = int(String(out.version).replace(/^v/i, ""));
  return out;
};

export async function createWorkflow(db: Db, opts: MwOptions, params: Row): Promise<Row> {
  const values = workflowParams(params);
  await assertUniqueVersion(db, values.name, values.version);
  return insert(db, opts, "workflow_definition_workflows", values);
}

export async function updateWorkflow(db: Db, opts: MwOptions, id: unknown, params: Row): Promise<Row> {
  const workflow = await workflowRow(db, id);
  if (workflow.published_at != null) throw new EditorError("Cannot update a published workflow");
  return update(db, opts, "workflow_definition_workflows", workflow.id, workflowParams(params));
}

export async function deleteWorkflow(db: Db, opts: MwOptions, id: unknown) {
  const workflow = await workflowRow(db, id);
  const used = await first(db, "SELECT 1 FROM workflow_instance_workflows WHERE definition_id = $1 AND deleted_at IS NULL LIMIT 1", [workflow.id]);
  if (workflow.published_at != null || used) throw new EditorError("Cannot delete a published workflow");
  await softDelete(db, opts, "workflow_definition_workflows", "id = $2", [workflow.id]);
}

/** A draft of the next version: same processes and prerequisites, ready to be changed and then published. */
export async function newWorkflowVersion(db: Db, opts: MwOptions, id: unknown): Promise<Row> {
  const workflow = await workflowRow(db, id);
  const version = (workflow.version ?? 0) + 1;
  await assertUniqueVersion(db, workflow.name, version);
  const draft = await insert(db, opts, "workflow_definition_workflows", {
    version_string: workflow.version_string, name: workflow.name, description: workflow.description, recurring: workflow.recurring,
    previous_version_id: workflow.id, version, needs_support: false,
  });
  const selected = await many(db, "SELECT * FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND deleted_at IS NULL AND state <> 'removed' ORDER BY id", [workflow.id]);
  for (const sp of selected) {
    await insert(db, opts, "workflow_definition_selected_processes", {
      workflow_id: draft.id, process_id: sp.process_id, position: sp.position, previous_version_id: sp.id, state: "replicated",
    });
  }
  const dependencies = await many(db, "SELECT * FROM workflow_definition_dependencies WHERE workflow_id = $1 AND deleted_at IS NULL ORDER BY id", [workflow.id]);
  for (const d of dependencies) {
    await insert(db, opts, "workflow_definition_dependencies", {
      workflow_id: draft.id, workable_type: d.workable_type, workable_id: d.workable_id,
      prerequisite_workable_type: d.prerequisite_workable_type, prerequisite_workable_id: d.prerequisite_workable_id,
    });
  }
  return draft;
}

const assertDraft = (workflow: Row, message: string) => {
  if (workflow.published_at != null) throw new EditorError(message);
};

/** A brand-new process created inside a draft workflow. */
export async function createProcessInWorkflow(db: Db, opts: MwOptions, workflowId: unknown, raw: Row): Promise<Row> {
  const workflow = await workflowRow(db, workflowId);
  assertDraft(workflow, "Cannot add processes to a published workflow. Please create a new version to continue.");
  const params = pick(raw, PROCESS_PARAMS);
  const recurring = params.recurring === true || params.recurring === "true";
  if (recurring) {
    if (params.duration == null) throw new EditorError("Must create recurring process with duration");
    if (params.due_months == null) throw new EditorError("Must create recurring process with due_months");
    params.selected_processes_attributes = [{}];
  }
  if (params.selected_processes_attributes == null) throw new EditorError("Must create process with selected_processes_attributes");
  const placements: Row[] = list(params.selected_processes_attributes).map((sp) => ({ ...sp, workflow_id: sp.workflow_id ?? workflow.id }));
  for (const sp of placements) if (sp.position == null && !recurring) throw new EditorError("Missing position in selected_processes_attributes");
  const process = await saveProcess(db, opts, null, { ...params, version: "v1", selected_processes_attributes: [] });
  for (const sp of placements) {
    await workflowRow(db, sp.workflow_id);
    await fire(db, opts, await createSelectedProcess(db, opts, int(sp.workflow_id), process.id, sp.position), "add");
  }
  return process;
}

/** An existing process placed into a draft workflow. */
export async function addProcess(db: Db, opts: MwOptions, workflowId: unknown, processId: unknown, position: unknown): Promise<Row> {
  const workflow = await workflowRow(db, workflowId);
  const process = await processRow(db, processId);
  assertDraft(workflow, "Cannot add processes to a published workflow. Please create a new version to continue.");
  if (!process.recurring && position == null) throw new EditorError("Cannot add process to a workflow without a position");
  if (process.recurring && !workflow.recurring) throw new EditorError("Cannot add recurring process to a non recurring workflow");
  await fire(db, opts, await createSelectedProcess(db, opts, workflow.id, process.id, position), "add");
  return process;
}

const dependenciesOf = (workflowId: number, side: "workable" | "prerequisite_workable") =>
  `workflow_id = ${workflowId} AND ${side}_type = '${T.defProcess}'`;

/** Puts a changed, removed or moved process back to how the previous version had it. */
export async function revertSelectedProcess(db: Db, opts: MwOptions, selectedId: unknown): Promise<Row> {
  const sp = await selectedRow(db, selectedId);
  const previous = sp.previous_version_id == null ? undefined
    : await first(db, "SELECT * FROM workflow_definition_selected_processes WHERE id = $1 AND deleted_at IS NULL", [sp.previous_version_id]);
  if (!previous) throw new EditorError("no previous version to revert to");
  if (!EVENTS.revert[0].includes(sp.state)) throw new EditorError(`Event 'revert' cannot transition from '${sp.state}'.`);
  const stamp = ts(nowOf(opts));
  // Prerequisite links of the newer process, including ones a removal deleted, go back to the original process.
  for (const side of ["workable", "prerequisite_workable"] as const) {
    await db.query(
      `UPDATE workflow_definition_dependencies SET deleted_at = NULL, ${side}_id = $2, updated_at = $3 WHERE ${dependenciesOf(sp.workflow_id, side)} AND ${side}_id = $1`,
      [sp.process_id, previous.process_id, stamp],
    );
  }
  if (sp.state === "upgraded") {
    // The newer process version was made only for this draft.
    const newer = await first(db, "SELECT * FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [sp.process_id]);
    if (newer) await destroyProcess(db, opts, newer);
  }
  return update(db, opts, "workflow_definition_selected_processes", sp.id, { process_id: previous.process_id, position: previous.position, state: "replicated" });
}

export async function removeProcess(db: Db, opts: MwOptions, workflowId: unknown, processId: unknown) {
  const workflow = await workflowRow(db, workflowId);
  const process = await processRow(db, processId);
  assertDraft(workflow, "cannot remove processes from a published workflow. Please create a new version to continue.");
  const needed = await first(
    db, `SELECT 1 FROM workflow_definition_dependencies WHERE deleted_at IS NULL AND ${dependenciesOf(workflow.id, "prerequisite_workable")} AND prerequisite_workable_id = $1 LIMIT 1`, [process.id],
  );
  if (needed) throw new EditorError("cannot remove process that is a prerequisite of other processes");
  let sp = await first(db, "SELECT * FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND process_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1", [workflow.id, process.id]);
  if (!sp) throw new EditorError("process is not part of this workflow");
  if (sp.state === "removed") return;
  if (sp.state === "upgraded") sp = await revertSelectedProcess(db, opts, sp.id);

  if (sp.state === "added" || sp.state === "initialized") {
    const own = (await first(db, "SELECT * FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [sp.process_id])) as Row;
    // A process created just for this draft goes away with it.
    if (own.published_at == null && !(await instanceCount(db, own.id))) await softDelete(db, opts, "workflow_definition_processes", "id = $2", [own.id]);
    await softDelete(db, opts, "workflow_definition_selected_processes", "id = $2", [sp.id]);
  } else if (sp.state === "replicated") {
    for (const side of ["workable", "prerequisite_workable"] as const) {
      await softDelete(db, opts, "workflow_definition_dependencies", `${dependenciesOf(sp.workflow_id, side)} AND ${side}_id = $2`, [sp.process_id]);
    }
    await fire(db, opts, sp, "remove");
  } else if (sp.state === "repositioned") {
    await fire(db, opts, sp, "remove");
  } else {
    throw new EditorError("selected process is in an invalid state to be removed");
  }
}

/** A new version of one process inside a draft workflow, with copies of its steps, documents and decision options. */
export async function newProcessVersion(db: Db, opts: MwOptions, workflowId: unknown, processId: unknown): Promise<Row> {
  const workflow = await workflowRow(db, workflowId);
  const process = await processRow(db, processId);
  const sp = await first(db, "SELECT * FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND process_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1", [workflow.id, process.id]);
  if (!sp) throw new EditorError("Couldn't find Workflow::Definition::SelectedProcess");
  if (process.version == null) throw new EditorError("process must have a version");
  if (workflow.published_at != null) throw new EditorError("workflow cannot be published");

  const copy = await insert(db, opts, "workflow_definition_processes", {
    title: process.title, title_es: process.title_es, description: process.description, description_es: process.description_es,
    recurring: process.recurring, due_months: process.due_months, duration: process.duration,
    previous_version_id: process.id, version: `v${int(String(process.version).slice(1)) + 1}`,
  });
  for (const context of ["phase", "categories"]) {
    await setTags(db, opts, T.defProcess, copy.id, context, await tagNames(db, T.defProcess, process.id, context));
  }
  const steps = await many(db, "SELECT * FROM workflow_definition_steps WHERE process_id = $1 AND deleted_at IS NULL ORDER BY id", [process.id]);
  for (const step of steps) {
    const made = await insert(db, opts, "workflow_definition_steps", { ...pick(step, STEP_COLUMNS), process_id: copy.id });
    for (const doc of await many(db, "SELECT * FROM documents WHERE documentable_type = $1 AND documentable_id = $2 ORDER BY id", [T.defStep, step.id])) {
      await insert(db, opts, "documents", {
        ...pick(doc, ["documentable_type", "inheritance_type", "title", "title_es", "link"]), documentable_id: made.id,
        external_identifier: await newExternalId(db, "documents"),
      });
    }
    for (const option of await many(db, "SELECT * FROM workflow_decision_options WHERE decision_id = $1 ORDER BY id", [step.id])) {
      await insert(db, opts, "workflow_decision_options", {
        description: option.description, description_es: option.description_es, decision_id: made.id,
        external_identifier: await newExternalId(db, "workflow_decision_options"),
      });
    }
  }
  // The draft's prerequisite links now point at the new version.
  for (const side of ["workable", "prerequisite_workable"] as const) {
    await db.query(
      `UPDATE workflow_definition_dependencies SET ${side}_id = $2, updated_at = $3 WHERE deleted_at IS NULL AND ${dependenciesOf(workflow.id, side)} AND ${side}_id = $1`,
      [process.id, copy.id, ts(nowOf(opts))],
    );
  }
  if (!EVENTS.upgrade[0].includes(sp.state)) throw new EditorError(`Event 'upgrade' cannot transition from '${sp.state}'.`);
  await update(db, opts, "workflow_definition_selected_processes", sp.id, { process_id: copy.id, state: "upgraded" });
  return copy;
}

// ---- moving a process within a workflow

const positions = (db: Db, workflowId: number) =>
  many(db, "SELECT * FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND deleted_at IS NULL AND position IS NOT NULL ORDER BY position, id", [workflowId]);
const tooClose = (rows: Row[]) => {
  let last = 0;
  for (const sp of rows) {
    if (sp.position - last < 2) return true;
    last = sp.position;
  }
  return false;
};

export async function repositionSelectedProcess(db: Db, opts: MwOptions, selectedId: unknown, position: unknown): Promise<Row> {
  const sp = await selectedRow(db, selectedId);
  const workflow = await workflowRow(db, sp.workflow_id);
  if (String(int(position)) !== String(position)) throw new EditorError("new position must be an integer");
  if (int(position) === 0) throw new EditorError("new position cannot be 0");
  if (tooClose(await positions(db, workflow.id))) throw new EditorError("cannot reposition selected process because of potential collision");
  const published = workflow.published_at != null;

  /** In a published workflow a move reaches every school's copy at once. */
  const propagate = (row: Row) =>
    db.query(
      `UPDATE workflow_instance_processes p SET position = $3 FROM workflow_instance_workflows w
        WHERE w.id = p.workflow_id AND w.definition_id = $1 AND w.deleted_at IS NULL AND p.definition_id = $2 AND p.deleted_at IS NULL`,
      [workflow.id, row.process_id, row.position],
    );

  const changes: Row = { position: int(position) };
  if (!published && !["upgraded", "added", "initialized"].includes(sp.state)) {
    if (!EVENTS.reposition[0].includes(sp.state)) throw new EditorError(`Event 'reposition' cannot transition from '${sp.state}'.`);
    changes.state = "repositioned";
  }
  const moved = await update(db, opts, "workflow_definition_selected_processes", sp.id, changes);
  if (published) await propagate(moved);

  const after = await positions(db, workflow.id);
  if (tooClose(after)) {
    // Spread everything out again so later moves have room.
    for (const [i, row] of after.entries()) {
      const renumbered: Row = { position: SP_INCREMENT * (i + 1) };
      if (!published && row.state === "replicated") renumbered.state = "repositioned";
      const saved = await update(db, opts, "workflow_definition_selected_processes", row.id, renumbered);
      if (published) await propagate(saved);
    }
  }
  return (await selectedRow(db, sp.id)) as Row;
}

// ---- publishing: rolling a new version out to every school on the previous one

export async function validatePublish(db: Db, workflowId: unknown): Promise<Row> {
  const workflow = await workflowRow(db, workflowId);
  if (workflow.published_at != null) throw new EditorError(`workflow id ${workflow.id} is already published`);
  const changed = await first(db, "SELECT 1 FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND deleted_at IS NULL AND state <> 'replicated' LIMIT 1", [workflow.id]);
  if (!changed) throw new EditorError(`no changes made to the previous version of this workflow id: ${workflow.id}`);
  return workflow;
}

export interface PublishStats { added: number; removed: number; upgraded: number; repositioned: number; error_raised: boolean; warn_raised: number }

export async function publishWorkflow(opts: MwOptions, workflowId: unknown): Promise<PublishStats> {
  const pool: Db = opts.pool;
  const workflow = await validatePublish(pool, workflowId);
  const stats: PublishStats = { added: 0, removed: 0, upgraded: 0, repositioned: 0, error_raised: false, warn_raised: 0 };
  await update(pool, opts, "workflow_definition_workflows", workflow.id, { rollout_started_at: ts(nowOf(opts)) });
  try {
    return await rollOut(opts, workflow, stats);
  } catch (err) {
    // Without this the editor would show "Publishing in progress" for good: mark it for support instead.
    await update(pool, opts, "workflow_definition_workflows", workflow.id, { needs_support: true }).catch(() => undefined);
    throw err;
  }
}

async function rollOut(opts: MwOptions, workflow: Row, stats: PublishStats): Promise<PublishStats> {
  const pool: Db = opts.pool;
  const previousDefinition = workflow.previous_version_id == null ? undefined
    : await first(pool, "SELECT * FROM workflow_definition_workflows WHERE id = $1 AND deleted_at IS NULL", [workflow.previous_version_id]);
  const instances = previousDefinition
    ? await many(pool, "SELECT * FROM workflow_instance_workflows WHERE definition_id = $1 AND deleted_at IS NULL ORDER BY id", [previousDefinition.id])
    : [];
  const selected = await many(pool, "SELECT * FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND deleted_at IS NULL ORDER BY id", [workflow.id]);
  const inState = (state: string) => selected.filter((sp) => sp.state === state);
  const todayIs = today(opts);
  const anyFutureDueDate = (process: Row) => !!process.recurring && list(process.due_months).some((m) => dueDate(opts, Number(m)) > todayIs);

  for (const instance of instances) {
    try {
      await transaction(opts, async (db) => {
        const definition = async (id: number | null) =>
          id == null ? undefined : first(db, "SELECT * FROM workflow_definition_processes WHERE id = $1 AND deleted_at IS NULL", [id]);
        const previousOf = async (sp: Row) =>
          sp.previous_version_id == null ? undefined
            : first(db, "SELECT * FROM workflow_definition_selected_processes WHERE id = $1 AND deleted_at IS NULL", [sp.previous_version_id]);
        const instancesOf = (definitionId: number, position: number | null | undefined, anyPosition = false) =>
          many(
            db,
            `SELECT * FROM workflow_instance_processes WHERE workflow_id = $1 AND deleted_at IS NULL AND definition_id = $2
               ${anyPosition ? "" : "AND position IS NOT DISTINCT FROM $3"} ORDER BY id`,
            anyPosition ? [instance.id, definitionId] : [instance.id, definitionId, position ?? null],
          );
        const publishProcess = (id: number) =>
          db.query("UPDATE workflow_definition_processes SET published_at = $2, updated_at = $2 WHERE id = $1", [id, ts(nowOf(opts))]);
        const queued = new Set<number>();
        const later: (() => Promise<void>)[] = [];

        const addProcessAndDependencies = async (sp: Row, process: Row) => {
          const { steps, tags } = await definitionParts(db, [process.id]);
          const made = await createProcesses(db, opts, process, sp.position, instance.id, steps, tags, true);
          if (process.recurring) return;
          const waitsOn = await many(db, `SELECT * FROM workflow_definition_dependencies WHERE deleted_at IS NULL AND ${dependenciesOf(workflow.id, "workable")} AND workable_id = $1 ORDER BY id`, [process.id]);
          const neededBy = await many(db, `SELECT * FROM workflow_definition_dependencies WHERE deleted_at IS NULL AND ${dependenciesOf(workflow.id, "prerequisite_workable")} AND prerequisite_workable_id = $1 ORDER BY id`, [process.id]);
          for (const created of made) {
            for (const dep of waitsOn) {
              if (queued.has(dep.id)) continue;
              queued.add(dep.id);
              later.push(() => createDependencyInstance(db, opts, dep, instance.id, created, undefined));
            }
            for (const dep of neededBy) {
              if (queued.has(dep.id)) continue;
              queued.add(dep.id);
              later.push(() => createDependencyInstance(db, opts, dep, instance.id, undefined, created));
            }
            if (!waitsOn.length) await update(db, opts, "workflow_instance_processes", created.id, { dependency_cache: 1 });
          }
        };
        const removeProcessAndDependencies = async (process: Row) => {
          await softDelete(
            db, opts, "workflow_instance_dependencies",
            "workflow_id = $2 AND ((workable_type = $3 AND workable_id = $4) OR (prerequisite_workable_type = $3 AND prerequisite_workable_id = $4))",
            [instance.id, T.process, process.id],
          );
          await softDelete(db, opts, "workflow_instance_steps", "process_id = $2", [process.id]);
          await softDelete(db, opts, "workflow_instance_processes", "id = $2", [process.id]);
        };

        // New processes: only where the school has not already finished the process just before it.
        for (const sp of inState("added")) {
          const process = await definition(sp.process_id);
          if (!process) throw new Error(`process definition ${sp.process_id} is missing`);
          let canAdd: boolean;
          if (previousDefinition?.recurring) canAdd = anyFutureDueDate(process);
          else {
            const before = await first(
              db, "SELECT completion_status FROM workflow_instance_processes WHERE workflow_id = $1 AND deleted_at IS NULL AND position < $2 ORDER BY position DESC LIMIT 1", [instance.id, sp.position],
            );
            canAdd = !before || before.completion_status !== FINISHED;
          }
          if (canAdd) {
            await addProcessAndDependencies(sp, process);
            stats.added += 1;
          }
          await publishProcess(process.id);
        }

        // Removed processes: only copies nobody has started.
        for (const sp of inState("removed")) {
          const previous = await previousOf(sp);
          const copies = await instancesOf(sp.process_id, previous?.position);
          if (!copies.length) stats.warn_raised += 1;
          for (const copy of copies) {
            if (copy.completion_status !== UNSTARTED) continue;
            await removeProcessAndDependencies(copy);
            stats.removed += 1;
          }
        }

        // New versions of a process: replace copies nobody has started.
        for (const sp of inState("upgraded")) {
          const previous = await previousOf(sp);
          const before = await definition(previous?.process_id ?? null);
          const process = await definition(sp.process_id);
          if (!previous || !before || !process) throw new Error(`selected process ${sp.id} has no previous version to upgrade from`);
          const copies = await instancesOf(before.id, previous.position, !!before.recurring);
          if (!copies.length) stats.warn_raised += 1;
          let replace = false;
          for (const copy of copies) {
            const canUpgrade = copy.completion_status === UNSTARTED && (!before.recurring || anyFutureDueDate(process));
            if (!canUpgrade) continue;
            replace = true;
            await removeProcessAndDependencies(copy);
          }
          if (replace) {
            await addProcessAndDependencies(sp, process);
            stats.upgraded += 1;
            await publishProcess(process.id);
          }
        }

        for (const sp of inState("repositioned")) {
          const previous = await previousOf(sp);
          if (!previous) continue;
          const { rowCount } = await db.query(
            `UPDATE workflow_instance_processes SET position = $4, updated_at = $5
              WHERE workflow_id = $1 AND deleted_at IS NULL AND definition_id = $2 AND position IS NOT DISTINCT FROM $3`,
            [instance.id, previous.process_id, previous.position, sp.position, ts(nowOf(opts))],
          );
          stats.repositioned += rowCount ?? 0;
        }

        for (const run of later) await run();
        await update(db, opts, "workflow_instance_workflows", instance.id, { version: String(workflow.version ?? ""), definition_id: workflow.id });
      });
    } catch (err) {
      stats.error_raised = true;
      console.error(`[mw] rolling out workflow definition ${workflow.id} to workflow ${instance.id} failed`, err);
    }
  }

  const stamp = ts(nowOf(opts));
  await update(pool, opts, "workflow_definition_workflows", workflow.id, stats.error_raised ? { needs_support: true } : { published_at: stamp, rollout_completed_at: stamp });
  console.log(`[mw] finished rollout of workflow definition ${workflow.id}`, stats);
  return stats;
}
