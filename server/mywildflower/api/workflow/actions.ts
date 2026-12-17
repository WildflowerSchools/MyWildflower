/** Changes to steps: the services under app/services/workflow/instance in the Rails app. */
import { personMayActForWorkflow } from "../access";
import { isAssignable } from "./assignable";
import { ts } from "../db";
import type { Row } from "../jsonapi";
import { insert, newExternalId, nowOf, update, type Db } from "../records";
import type { MwOptions } from "../types";
import { FINISHED, OPEN_PHASE, PHASES, STARTED, STEP_INCREMENT, T, UNSTARTED } from "./data";

/** A request the rules do not allow, reported to the caller with this status. */
export class NotAllowed extends Error {
  constructor(message: string, public status = 400, public details: Record<string, unknown> = {}) {
    super(message);
  }
}

const one = async (db: Db, sql: string, args: unknown[]) => (await db.query(sql, args)).rows[0] as Row | undefined;
const processOf = async (db: Db, step: Row) =>
  (await one(db, "SELECT * FROM workflow_instance_processes WHERE id = $1 FOR UPDATE", [step.process_id])) as Row;

async function findOrCreateAssignment(db: Db, opts: MwOptions, step: Row, personId: number): Promise<Row> {
  return (
    (await one(db, "SELECT * FROM workflow_instance_step_assignments WHERE step_id = $1 AND assignee_id = $2 ORDER BY id LIMIT 1", [
      step.id, personId,
    ])) ?? (await insert(db, opts, "workflow_instance_step_assignments", { step_id: step.id, assignee_id: personId }))
  );
}

/** A process is "assigned and incomplete" when an unfinished step has someone on it. */
const assignedAndIncomplete = async (db: Db, processId: number) =>
  !!(await one(
    db,
    `SELECT 1 FROM workflow_instance_steps s WHERE s.process_id = $1 AND s.deleted_at IS NULL AND s.completed IS NOT TRUE
        AND EXISTS (SELECT 1 FROM workflow_instance_step_assignments a WHERE a.step_id = s.id) LIMIT 1`,
    [processId],
  ));

/** Recounts completed steps and sets the process to unstarted, started or finished. */
async function recount(db: Db, opts: MwOptions, process: Row): Promise<Row> {
  const count = (await one(
    db,
    "SELECT count(*)::int AS n FROM workflow_instance_steps WHERE process_id = $1 AND deleted_at IS NULL AND completed IS TRUE",
    [process.id],
  ))!.n as number;
  let status = STARTED;
  if (count === 0) status = (await assignedAndIncomplete(db, process.id)) ? STARTED : UNSTARTED;
  else if (count === process.steps_count) status = FINISHED;
  return update(db, opts, "workflow_instance_processes", process.id, { completed_steps_count: count, completion_status: status });
}

async function completeProcess(db: Db, opts: MwOptions, process: Row, personId: number | null) {
  const now = ts(nowOf(opts));
  await update(db, opts, "workflow_instance_processes", process.id, { completed_at: now, completion_status: FINISHED });

  // Processes waiting on this one become available once all they wait on is finished.
  const waiting = (
    await db.query(
      `SELECT p.id FROM workflow_instance_dependencies dep
         JOIN workflow_instance_processes p ON p.id = dep.workable_id AND p.deleted_at IS NULL
        WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
          AND dep.prerequisite_workable_id = $2`,
      [T.process, process.id],
    )
  ).rows;
  for (const w of waiting) {
    const unmet = await one(
      db,
      `SELECT 1 FROM workflow_instance_dependencies dep
         JOIN workflow_instance_processes p ON p.id = dep.prerequisite_workable_id AND p.deleted_at IS NULL
        WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
          AND dep.workable_id = $2 AND p.completion_status IS DISTINCT FROM $3 LIMIT 1`,
      [T.process, w.id, FINISHED],
    );
    if (!unmet) await update(db, opts, "workflow_instance_processes", w.id, { dependency_cache: 1 });
  }

  // Startup-journey processes (no due date): when a phase has nothing left, the workflow moves to the next phase.
  if (process.due_date == null) {
    const workflow = (await one(db, "SELECT * FROM workflow_instance_workflows WHERE id = $1", [process.workflow_id])) as Row;
    const left = await one(
      db,
      `SELECT 1 FROM workflow_instance_processes p WHERE p.workflow_id = $1 AND p.deleted_at IS NULL
          AND p.completion_status IS DISTINCT FROM $2
          AND EXISTS (SELECT 1 FROM taggings tg JOIN tags t ON t.id = tg.tag_id
                       WHERE tg.taggable_type = $3 AND tg.taggable_id = p.id AND tg.context = 'phase'
                         AND lower(t.name) = lower($4)) LIMIT 1`,
      [workflow.id, FINISHED, T.process, workflow.current_phase ?? ""],
    );
    const index = PHASES.indexOf(workflow.current_phase);
    if (!left && index >= 0) {
      const next = index === PHASES.length - 1 ? OPEN_PHASE : PHASES[index + 1];
      await update(db, opts, "workflow_instance_workflows", workflow.id, { current_phase: next });
    }
  }
}

/**
 * The milestones a process still waits on: its prerequisites that are not finished. A milestone that is "up next" can
 * be planned (put on someone's to-do list) but not done, so a school can't finish steps out of order (Matt, Dec 14 2026).
 */
export async function unmetPrerequisites(db: Db, processId: number): Promise<string[]> {
  const rows = (
    await db.query(
      `SELECT coalesce(nullif(p.title, ''), d.title, 'an earlier milestone') AS title FROM workflow_instance_dependencies dep
         JOIN workflow_instance_processes p ON p.id = dep.prerequisite_workable_id AND p.deleted_at IS NULL
         LEFT JOIN workflow_definition_processes d ON d.id = p.definition_id
        WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
          AND dep.workable_id = $2 AND p.completion_status IS DISTINCT FROM $3
        ORDER BY p.position NULLS LAST, p.id`,
      [T.process, processId, FINISHED],
    )
  ).rows;
  return rows.map((r) => String(r.title).trim());
}

/** Refuses to finish a step while its milestone waits on others, naming what to finish first. */
async function mustBeReady(db: Db, process: Row) {
  const waiting = await unmetPrerequisites(db, process.id);
  if (!waiting.length) return;
  const list = waiting.length === 1 ? `"${waiting[0]}"` : `${waiting.slice(0, -1).map((t) => `"${t}"`).join(", ")} and "${waiting[waiting.length - 1]}"`;
  const waits = await waitingOn(db, process.id);
  throw new NotAllowed(`Finish ${list} first. This milestone waits on ${waiting.length === 1 ? "it" : "them"}.`, 409, {
    waiting_on: waits.map((w) => ({ id: w.external_identifier, title: w.title })),
  });
}

/**
 * The earlier milestones this one still waits on, with their ids (for the connector and the 409's waiting_on): its
 * prerequisites that are not finished.
 */
export async function waitingOn(db: Db, processId: number): Promise<Row[]> {
  return (
    await db.query(
      `SELECT pre.external_identifier, pre.title FROM workflow_instance_dependencies dep
         JOIN workflow_instance_processes pre ON pre.id = dep.prerequisite_workable_id AND pre.deleted_at IS NULL
        WHERE dep.deleted_at IS NULL AND dep.workable_type = $1 AND dep.prerequisite_workable_type = $1
          AND dep.workable_id = $2 AND pre.completion_status IS DISTINCT FROM $3
        ORDER BY pre.position ASC NULLS LAST, pre.id`,
      [T.process, processId, FINISHED],
    )
  ).rows;
}

export async function completeStep(db: Db, opts: MwOptions, step: Row, personId: number) {
  const process = await processOf(db, step);
  if (step.completed !== true) await mustBeReady(db, process);
  const assignment = await findOrCreateAssignment(db, opts, step, personId);
  if (assignment.completed_at == null) {
    await update(db, opts, "workflow_instance_step_assignments", assignment.id, { completed_at: ts(nowOf(opts)) });
  }
  // On a shared or decision step, one person finishing it finishes it for everyone.
  if (step.completion_type === "one_per_group" || step.kind === "decision") {
    await db.query("DELETE FROM workflow_instance_step_assignments WHERE step_id = $1 AND completed_at IS NULL", [step.id]);
  }
  if (step.completed !== true) await update(db, opts, "workflow_instance_steps", step.id, { completed: true });

  const counted = await recount(db, opts, process);
  if (counted.completed_steps_count === 1) {
    await update(db, opts, "workflow_instance_processes", process.id, { started_at: ts(nowOf(opts)) });
  }
  if (counted.completed_steps_count === counted.steps_count) await completeProcess(db, opts, counted, personId);
}

export async function uncompleteStep(db: Db, opts: MwOptions, step: Row, personId: number) {
  const process = await processOf(db, step);
  if (process.completed_at != null) throw new NotAllowed("Process was completed", 422);
  await db.query(
    "UPDATE workflow_instance_step_assignments SET completed_at = NULL, updated_at = $3 WHERE step_id = $1 AND assignee_id = $2 AND completed_at IS NOT NULL",
    [step.id, personId, ts(nowOf(opts))],
  );
  const still = await one(db, "SELECT 1 FROM workflow_instance_step_assignments WHERE step_id = $1 AND completed_at IS NOT NULL LIMIT 1", [step.id]);
  if (!still && step.completed !== false) await update(db, opts, "workflow_instance_steps", step.id, { completed: false });
  await recount(db, opts, process);
}

export async function selectOption(db: Db, opts: MwOptions, step: Row, personId: number, option: Row) {
  await mustBeReady(db, await processOf(db, step));
  const assignment = await findOrCreateAssignment(db, opts, step, personId);
  await update(db, opts, "workflow_instance_step_assignments", assignment.id, { selected_option_id: option.id });
  await completeStep(db, opts, step, personId);
}

export async function assignStep(db: Db, opts: MwOptions, step: Row, person: Row) {
  const process = await processOf(db, step);
  // The person given the step must be someone who may act for this school themselves (access.ts), or one of the
  // school's current teacher leaders as Field Guide lists them (assignable.ts).
  if (
    !(await personMayActForWorkflow(opts, db, person.id, process.workflow_id)) &&
    !(await isAssignable(opts, db, process.workflow_id, person.id))
  ) {
    throw new NotAllowed(`Person email ${person.email} cannot be assigned to this step because not part of the team/school`, 403);
  }
  await findOrCreateAssignment(db, opts, step, person.id);
  if (step.assigned !== true) await update(db, opts, "workflow_instance_steps", step.id, { assigned: true });
  if (process.completion_status !== STARTED) {
    await update(db, opts, "workflow_instance_processes", process.id, { completion_status: STARTED });
  }
}

/** Takes a person off a step. The route has already checked that the person doing it may act for the school (access.ts). */
export async function unassignStep(db: Db, opts: MwOptions, step: Row, assignee: Row) {
  const process = await processOf(db, step);

  await db.query("DELETE FROM workflow_instance_step_assignments WHERE step_id = $1 AND assignee_id = $2", [step.id, assignee.id]);
  // The "assigned" mark follows the people on the step: off once nobody is left, on while anyone is. (Rails had this the
  // wrong way round: it cleared the mark while others remained and left it on an empty step.)
  const others = !!(await one(db, "SELECT 1 FROM workflow_instance_step_assignments WHERE step_id = $1 LIMIT 1", [step.id]));
  if (step.assigned !== others) await update(db, opts, "workflow_instance_steps", step.id, { assigned: others });
  // The milestone's status comes from its steps, so finished work isn't set back to "not started" by taking someone off.
  await recount(db, opts, process);
}

const MANUAL_STEP_FIELDS = ["title", "title_es", "description", "description_es", "completion_type", "decision_question", "decision_question_es"];

/** A step a school adds itself, placed after the last step of the process. */
export async function addManualStep(db: Db, opts: MwOptions, process: Row, params: Row): Promise<Row> {
  await processOf(db, { process_id: process.id });
  const last = await one(
    db,
    `SELECT coalesce(s.position, d.position) AS position FROM workflow_instance_steps s
       LEFT JOIN workflow_definition_steps d ON d.id = s.definition_id AND d.deleted_at IS NULL
      WHERE s.process_id = $1 AND s.deleted_at IS NULL ORDER BY s.id DESC LIMIT 1`,
    [process.id],
  );
  const values: Row = {
    process_id: process.id,
    position: (last?.position ?? 0) + STEP_INCREMENT,
    external_identifier: await newExternalId(db, "workflow_instance_steps"),
  };
  for (const key of MANUAL_STEP_FIELDS) if (params[key] !== undefined) values[key] = params[key];
  const step = await insert(db, opts, "workflow_instance_steps", values);
  await db.query("UPDATE workflow_instance_processes SET steps_count = coalesce(steps_count, 0) + 1 WHERE id = $1", [process.id]);
  return step;
}

/** Moves a school's own step to just after the given position. */
export async function reorderStep(db: Db, opts: MwOptions, step: Row, afterPosition: unknown) {
  if (step.def_id != null) throw new NotAllowed("Manually created steps cannot be reordered", 422);
  const after = parseInt(String(afterPosition ?? ""), 10) || 0;
  // Ordered by the step's own position; a step without one counts at its definition's position.
  const positions = (
    await db.query(
      `SELECT coalesce(s.position, d.position, 0) AS position FROM workflow_instance_steps s
         LEFT JOIN workflow_definition_steps d ON d.id = s.definition_id AND d.deleted_at IS NULL
        WHERE s.process_id = $1 AND s.deleted_at IS NULL ORDER BY s.position ASC, s.id`,
      [step.process_id],
    )
  ).rows.map((r) => r.position as number);
  let previous = 0;
  let position: number | null = null;
  for (const p of positions) {
    if (p > after) {
      position = Math.floor((previous + p) / 2);
      break;
    }
    previous = p;
  }
  await update(db, opts, "workflow_instance_steps", step.id, { position: position ?? previous + STEP_INCREMENT });
}
