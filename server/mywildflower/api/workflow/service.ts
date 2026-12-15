/**
 * Changes to a checklist or startup journey step, as one function each, so the REST routes (routes/workflow.ts) and
 * the assistant connector (connector-actions.ts) make them the same way: find the step, check that the person may act
 * for its school (access.ts), then run the change in workflow/actions.ts inside one transaction.
 */
import { mayActForWorkflow, NOT_YOUR_SCHOOL } from "../access";
import { newCtx, type Row } from "../jsonapi";
import { transaction, type Db } from "../records";
import { personByExt, personById } from "../store";
import type { MwOptions, UserRow } from "../types";
import * as actions from "./actions";
import * as data from "./data";

/** The record named in the request does not exist (answered as 404). */
export class NotFound extends Error {
  constructor(message = "Record not found") {
    super(message);
  }
}

export type StepActionName = "complete" | "uncomplete" | "reorder" | "select_option" | "assign" | "unassign";

export interface StepActionParams {
  /** reorder: the position to move after. */
  afterPosition?: unknown;
  /** select_option: the decision option's id (external identifier). */
  optionId?: string;
  /** assign: the person to put on the step (external identifier); the signed-in person when left out. */
  personId?: string;
  /** unassign: the person to take off the step (external identifier). */
  assigneeId?: string;
}

/** Whether the person has already done this step (for a shared or decision step: whether anyone has). */
async function alreadyDone(db: Db, step: Row, personId: number): Promise<boolean> {
  if (step.completion_type === "each_person") {
    return !!(
      await db.query("SELECT 1 FROM workflow_instance_step_assignments WHERE step_id = $1 AND assignee_id = $2 AND completed_at IS NOT NULL LIMIT 1", [
        step.id, personId,
      ])
    ).rows[0];
  }
  return step.completed === true;
}

/**
 * Run one change on a step as the signed-in user. Throws NotFound for a missing step, person or option, and
 * actions.NotAllowed (with its HTTP status) when the rules refuse it: 403 for another school's step, 409 with
 * details.waiting_on while the milestone waits on earlier ones. Answers whether anything changed: completing a step
 * that is already done, or choosing the option already chosen, changes nothing.
 */
export async function runStepAction(
  opts: MwOptions,
  user: UserRow | undefined,
  stepId: string,
  action: StepActionName,
  params: StepActionParams = {},
): Promise<{ changed: boolean }> {
  const ctx = newCtx(opts, { personId: user?.person_id ?? null });
  const me = await personById(ctx, user?.person_id ?? null);
  if (!me) throw new NotFound();
  return transaction(opts, async (db) => {
    const step = (await data.findSteps(ctx, "s.external_identifier = $1", [String(stepId)], "FOR UPDATE OF s", db.query.bind(db)))[0];
    if (!step) throw new NotFound();
    const { workflow_id } = (await db.query("SELECT workflow_id FROM workflow_instance_processes WHERE id = $1", [step.process_id])).rows[0] ?? {};
    if (workflow_id == null || !(await mayActForWorkflow(opts, user, workflow_id, db))) {
      throw new actions.NotAllowed(NOT_YOUR_SCHOOL.error, 403);
    }
    switch (action) {
      case "complete":
        if (await alreadyDone(db, step, me.id)) return { changed: false };
        await actions.completeStep(db, opts, step, me.id);
        return { changed: true };
      case "uncomplete":
        await actions.uncompleteStep(db, opts, step, me.id);
        return { changed: true };
      case "reorder":
        await actions.reorderStep(db, opts, step, params.afterPosition);
        return { changed: true };
      case "select_option": {
        const option = (await db.query("SELECT * FROM workflow_decision_options WHERE external_identifier = $1", [String(params.optionId ?? "")])).rows[0];
        if (!option) throw new NotFound();
        const chosen = (
          await db.query("SELECT selected_option_id FROM workflow_instance_step_assignments WHERE step_id = $1 AND completed_at IS NOT NULL AND selected_option_id IS NOT NULL ORDER BY id LIMIT 1", [step.id])
        ).rows[0];
        if (chosen && step.completed === true) {
          if (chosen.selected_option_id === option.id) return { changed: false };
          // The site does not offer changing a decision once made; people are asked to write to Wildflower instead.
          throw new actions.NotAllowed("This decision has already been made. To change it, write to Wildflower support.", 409);
        }
        await actions.selectOption(db, opts, step, me.id, option);
        return { changed: true };
      }
      case "assign": {
        const person = params.personId ? await personByExt(ctx, String(params.personId)) : me;
        if (!person) throw new NotFound();
        await actions.assignStep(db, opts, step, person);
        return { changed: true };
      }
      case "unassign": {
        const assignee = await personByExt(ctx, String(params.assigneeId ?? ""));
        if (!assignee) throw new NotFound();
        await actions.unassignStep(db, opts, step, assignee);
        return { changed: true };
      }
    }
  });
}

/**
 * A step a school adds itself to one of its milestones. With ifAbsent, a step with the same title already on the
 * milestone is answered instead of adding a second (so a retried request does not add it twice).
 */
export async function addStep(
  opts: MwOptions,
  user: UserRow | undefined,
  processId: string,
  params: Row,
  { ifAbsent = false } = {},
): Promise<{ step: Row; added: boolean }> {
  const ctx = newCtx(opts, { personId: user?.person_id ?? null });
  const process = await data.processByExt(ctx, String(processId));
  if (!process) throw new NotFound();
  if (!(await mayActForWorkflow(opts, user, process.workflow_id))) throw new actions.NotAllowed(NOT_YOUR_SCHOOL.error, 403);
  return transaction(opts, async (db) => {
    if (ifAbsent && typeof params.title === "string") {
      const same = (
        await db.query(
          "SELECT * FROM workflow_instance_steps WHERE process_id = $1 AND deleted_at IS NULL AND lower(trim(title)) = lower(trim($2)) ORDER BY id LIMIT 1",
          [process.id, params.title],
        )
      ).rows[0];
      if (same) return { step: same, added: false };
    }
    return { step: await actions.addManualStep(db, opts, process, params), added: true };
  });
}
