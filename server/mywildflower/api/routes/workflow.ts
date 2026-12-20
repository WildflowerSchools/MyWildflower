/** The journey and checklist endpoints: /v1/workflow/* and /v1/dashboard/*. */
import { Router, type Request } from "express";
import { mayActForWorkflow, mayReviewWorkflow, NOT_YOUR_SCHOOL } from "../access";
import { requireAdmin } from "../auth/middleware";
import { newCtx, serialize, type Ctx, type Row } from "../jsonapi";
import { transaction, update } from "../records";
import type { MwOptions } from "../types";
import { mailError, newWorkflowMail } from "../mail";
import * as actions from "../workflow/actions";
import * as service from "../workflow/service";
import { CreateError, createWorkflowForSchool } from "../workflow/create";
import * as data from "../workflow/data";
import {
  processProgress, ProcessSerializer, ResourceSerializer, resourcesByCategory, StepSerializer, WorkflowSerializer,
} from "../workflow/serializers";
import { NOT_FOUND, present, railsQuery, wrap } from "./util";
import { PersonSerializer } from "../serializers";
import { assignablePeople } from "../workflow/assignable";
import { currentUser } from "../../../platform/auth";
import { milestoneCompleted, milestoneWrites } from "../../../platform/plan/journey";

const STEP_INCLUDE = ["process", "documents", "assignments", "assignments.assignee"];

export function workflowRoutes(opts: MwOptions): { workflow: Router; dashboard: Router } {
  const workflow = Router();
  const dashboard = Router();
  const admin = requireAdmin;
  const ctxFor = (req: Request, extra: Row = {}): Ctx => newCtx(opts, { personId: req.mwUser?.person_id ?? null, ...extra });

  /** The workflow named in the request, else the one of the signed-in person's startup team. */
  const workflowOf = async (ctx: Ctx, req: Request, ext: unknown): Promise<Row | null> =>
    present(ext)
      ? data.workflowByExt(ctx, String(ext))
      : data.workflowById(ctx, await data.teamWorkflowId(ctx, req.mwUser?.person_id ?? null));

  /**
   * Every read and change of a checklist or journey is for people who may act for its school (access.ts);
   * MyWildflower administrators and Wildflower staff may read them all.
   */
  const mayRead = (req: Request, workflowId: number) => mayReviewWorkflow(opts, req.mwUser, workflowId);

  const allDocuments = async (ctx: Ctx, wf: Row) => [
    ...(await data.instanceDocuments(ctx, wf.id)),
    ...(await data.definitionDocuments(ctx, wf.id)),
  ];

  // ---- workflows

  workflow.get(
    "/workflows/:id",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await data.workflowByExt(ctx, String(req.params.id));
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      res.json(await serialize(WorkflowSerializer, wf, ctx));
    }),
  );

  // Workflow::Create: gives an existing school a new workflow, such as the open-school checklist.
  workflow.post(
    "/workflows",
    admin,
    wrap(async (req, res) => {
      const params = req.body?.workflow;
      if (!params || typeof params !== "object") return res.status(400).json({ error: "param is missing or the value is empty: workflow" });
      let made;
      try {
        made = await transaction(opts, (db) => createWorkflowForSchool(db, opts, params.definition_id, params.school_id));
      } catch (err) {
        if (err instanceof CreateError) return res.status(err.status).json({ error: err.message });
        console.error("[mw] workflow create failed", err);
        return res.status(500).json({ error: "An unexpected error occurred" });
      }
      if (made.partners.length) {
        await opts
          .sendMail(newWorkflowMail(made.partners as never, opts.frontendUrl, opts.appName ?? "My Wildflower"))
          .catch((err) => console.error("[mw] mail failed", mailError(err)));
      }
      const ctx = ctxFor(req);
      res.json(await serialize(WorkflowSerializer, await data.workflowByExt(ctx, made.workflow.external_identifier), ctx));
    }),
  );

  const updateWorkflow = wrap(async (req, res) => {
    const ctx = ctxFor(req);
    const wf = await data.workflowByExt(ctx, String(req.params.id));
    if (!wf) return res.status(404).json(NOT_FOUND);
    if (!(await mayActForWorkflow(opts, req.mwUser, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
    const params = req.body?.workflow;
    if (!params || typeof params !== "object") return res.status(400).json({ error: "param is missing or the value is empty: workflow" });
    const changes: Row = {};
    if (params.visible !== undefined) changes.visible = params.visible === true || params.visible === "true" || params.visible === 1;
    if (Object.keys(changes).length) await update(opts.pool, opts, "workflow_instance_workflows", wf.id, changes);
    res.json(await serialize(WorkflowSerializer, await data.workflowByExt(ctx, wf.external_identifier), ctx));
  });
  workflow.put("/workflows/:id", admin, updateWorkflow);
  workflow.patch("/workflows/:id", admin, updateWorkflow);

  workflow.get(
    "/workflows/:workflow_id/processes",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await workflowOf(ctx, req, req.params.workflow_id);
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      const query = railsQuery(req);
      const limit = present(query.limit) ? `LIMIT ${Math.max(parseInt(String(query.limit), 10) || 0, 0)}` : "";
      let processes: Row[];
      if (present(query.phase)) {
        if (!data.PHASES.includes(String(query.phase))) return res.status(404).json(NOT_FOUND);
        processes = await data.findProcesses(
          ctx,
          `p.workflow_id = $1 AND EXISTS (SELECT 1 FROM taggings tg JOIN tags t ON t.id = tg.tag_id
             WHERE tg.taggable_type = '${data.T.process}' AND tg.taggable_id = p.id AND tg.context = 'phase'
               AND lower(t.name) = lower($2))`,
          [wf.id, String(query.phase)],
          `ORDER BY p.position ASC, p.id ${limit}`,
        );
      } else if (present(query.timeframe)) {
        const date = String(query.timeframe);
        if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(date) || Number.isNaN(Date.parse(date))) {
          return res.status(422).json({ error: `Invalid date format: ${date}` });
        }
        processes = await data.findProcesses(
          ctx, "p.workflow_id = $1 AND $2::date BETWEEN p.suggested_start_date AND p.due_date", [wf.id, date], `ORDER BY p.id ${limit}`,
        );
        if (present(query.include_overdue)) {
          // Items from earlier months of the same school year that are not done yet, so nothing missed drops out of sight.
          const shown = new Set(processes.map((p) => p.id));
          processes = [...(await data.overdueProcesses(ctx, wf.id, date)).filter((p) => !shown.has(p.id)), ...processes];
        }
        const kind = await data.schoolKindOfWorkflow(ctx, wf);
        processes = processes.filter((p) => data.fitsSchool(p.title, kind));
      } else {
        processes = await data.findProcesses(ctx, "p.workflow_id = $1", [wf.id], `ORDER BY p.position ASC, p.id ${limit}`);
      }
      const deep = !present(query.omit_include);
      await data.preloadProcesses(ctx, processes, deep);
      res.json(
        await serialize(ProcessSerializer, processes, ctx, {
          include: deep ? ["workflow", "steps", "steps.documents", "steps.assignments"] : undefined,
        }),
      );
    }),
  );

  workflow.get(
    "/workflows/:workflow_id/resources",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await workflowOf(ctx, req, req.params.workflow_id);
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      const documents = await allDocuments(ctx, wf);
      if (present(railsQuery(req).phase)) return res.json(await resourcesByCategory(documents, ctx));
      await data.primeDocumentTags(ctx, documents);
      res.json(await serialize(ResourceSerializer, documents, ctx));
    }),
  );

  // Who a step of this checklist or journey can be given to: the school's current teacher leaders and emerging
  // teacher leaders (workflow/assignable.ts). Anyone who may act for the school reads it, so an ops guide sees the names.
  workflow.get(
    "/workflows/:workflow_id/assignable_people",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await data.workflowByExt(ctx, String(req.params.workflow_id));
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      const found = await assignablePeople(opts, opts.pool, wf.id);
      const { rows } = await opts.pool.query(
        "SELECT * FROM people WHERE id = ANY($1::int[]) AND deleted_at IS NULL ORDER BY lower(coalesce(last_name, '')), lower(coalesce(first_name, '')), id",
        [found.personIds],
      );
      res.json(
        await serialize(PersonSerializer, rows, ctx, {
          fields: { person: ["first_name", "last_name", "image_url"] },
          meta: { field_guide: found.fieldGuide, not_in_mywildflower: found.notInMyWildflower },
        }),
      );
    }),
  );

  workflow.get(
    "/workflows/:workflow_id/assigned_steps",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await data.workflowByExt(ctx, String(req.params.workflow_id));
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      const query = railsQuery(req);
      const where = ["p.workflow_id = $1"];
      const args: unknown[] = [wf.id];
      if (present(query.assignee_id)) {
        args.push(parseInt(String(query.assignee_id), 10) || 0);
        where.push(`a.assignee_id = $${args.length}`);
      }
      if (present(query.current_user)) {
        args.push(req.mwUser?.person_id ?? 0);
        where.push(`a.assignee_id = $${args.length}`);
      }
      // One entry per open assignment, so a step shared by two people is listed twice, as before.
      const { rows } = await opts.pool.query(
        `SELECT a.step_id FROM workflow_instance_step_assignments a
           JOIN workflow_instance_steps s ON s.id = a.step_id AND s.deleted_at IS NULL
           JOIN workflow_instance_processes p ON p.id = s.process_id AND p.deleted_at IS NULL
          WHERE a.completed_at IS NULL AND ${where.join(" AND ")} ORDER BY a.id`,
        args,
      );
      const ids = rows.map((r) => r.step_id as number);
      const found = new Map((await data.findSteps(ctx, "s.id = ANY($1)", [ids])).map((s) => [s.id, s]));
      const steps = ids.map((id) => found.get(id)).filter((s): s is Row => !!s);
      await data.preloadSteps(ctx, [...found.values()]);
      res.json(
        await serialize(StepSerializer, steps, ctx, {
          include: [...STEP_INCLUDE, "decision_options"],
          fields: { process: ["title", "title_es"], person: ["first_name", "last_name", "image_url"] },
        }),
      );
    }),
  );

  // ---- processes

  workflow.get(
    "/processes/:id",
    wrap(async (req, res) => {
      const ctx = ctxFor(req, { prerequisites: true });
      const process = await data.processByExt(ctx, String(req.params.id));
      if (!process) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, process.workflow_id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      await data.preloadProcesses(ctx, [process], true);
      await data.preloadProcesses(ctx, await data.prerequisitesOf(ctx, process), false);
      res.json(
        await serialize(ProcessSerializer, process, ctx, {
          include: [
            "workflow", "steps", "steps.documents", "steps.decision_options", "steps.assignments",
            "steps.assignments.assignee", "prerequisite_processes",
          ],
        }),
      );
    }),
  );

  // ---- steps

  const renderStep = async (req: Request, ext: string) => {
    const ctx = ctxFor(req);
    return serialize(StepSerializer, await data.stepByExt(ctx, ext), ctx, { include: STEP_INCLUDE });
  };

  workflow.post(
    "/processes/:process_id/steps",
    wrap(async (req, res) => {
      const params = req.body?.step;
      if (!params || typeof params !== "object") {
        const process = await data.processByExt(ctxFor(req), String(req.params.process_id));
        if (!process) return res.status(404).json(NOT_FOUND);
        if (!(await mayRead(req, process.workflow_id))) return res.status(403).json(NOT_YOUR_SCHOOL);
        return res.status(400).json({ error: "param is missing or the value is empty: step" });
      }
      let step: Row;
      try {
        ({ step } = await service.addStep(opts, req.mwUser, String(req.params.process_id), params));
      } catch (err) {
        if (err instanceof service.NotFound) return res.status(404).json(NOT_FOUND);
        if (err instanceof actions.NotAllowed) return res.status(err.status).json({ error: err.message, ...err.details });
        throw err;
      }
      res.json(await renderStep(req, step.external_identifier));
    }),
  );

  workflow.get(
    "/processes/:process_id/steps/:id",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const step = await data.stepByExt(ctx, String(req.params.id));
      if (!step) return res.status(404).json(NOT_FOUND);
      const process = await data.processById(ctx, step.process_id);
      if (!process || !(await mayRead(req, process.workflow_id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      res.json(await renderStep(req, step.external_identifier));
    }),
  );

  /** Runs a change on one step (workflow/service.ts, shared with the connector) and answers with the step as it is afterwards. */
  const stepAction = (name: service.StepActionName, params: (req: Request) => service.StepActionParams = () => ({}),
    after?: (req: Request, stepId: string) => Promise<void>) =>
    workflow.put(
      `/steps/:id/${name}`,
      wrap(async (req, res) => {
        try {
          const { changed } = await service.runStepAction(opts, req.mwUser, String(req.params.id), name, params(req));
          if (changed && after) void after(req, String(req.params.id)).catch(() => {});
        } catch (err) {
          if (err instanceof actions.NotAllowed) return res.status(err.status).json({ error: err.message, ...err.details });
          if (err instanceof service.NotFound) return res.status(404).json(NOT_FOUND);
          throw err;
        }
        res.json(await renderStep(req, String(req.params.id)));
      }),
    );

  // A finished milestone that Field Guide tracks (the advice processes, the membership agreement) is written there:
  // the school's stage and the date it was completed (platform/plan/journey.ts).
  const milestoneToFieldGuide = async (req: Request, stepId: string) => {
    const user = currentUser(req);
    if (!user) return;
    const p = (await opts.pool.query(
      `SELECT p.title, p.completion_status, p.due_date, w.external_identifier AS workflow_key
         FROM workflow_instance_steps s JOIN workflow_instance_processes p ON p.id = s.process_id
         JOIN workflow_instance_workflows w ON w.id = p.workflow_id
        WHERE s.external_identifier = $1 AND p.deleted_at IS NULL`, [stepId])).rows[0];
    if (!p || p.completion_status !== data.FINISHED || p.due_date != null || !milestoneWrites(p.title)) return;
    await milestoneCompleted({ userId: user.dbUserId, email: user.claims.email, workflowKey: String(p.workflow_key), title: String(p.title) });
  };
  stepAction("complete", undefined, milestoneToFieldGuide);
  stepAction("uncomplete");
  stepAction("reorder", (req) => ({ afterPosition: req.body?.step?.after_position }));
  stepAction("select_option", (req) => ({ optionId: String(req.body?.step?.selected_option_id ?? "") }), milestoneToFieldGuide);
  stepAction("assign", (req) => {
    const ext = req.body?.person_id ?? railsQuery(req).person_id;
    return { personId: present(ext) ? String(ext) : undefined };
  });
  stepAction("unassign", (req) => ({ assigneeId: String(req.body?.assignee_id ?? railsQuery(req).assignee_id ?? "") }));

  workflow.delete(
    "/decision_options/:id",
    admin,
    wrap(async (req, res) => {
      const { rowCount } = await opts.pool.query("DELETE FROM workflow_decision_options WHERE id = $1", [parseInt(String(req.params.id), 10) || 0]);
      if (!rowCount) return res.status(404).json(NOT_FOUND);
      res.json({ message: "Successfully deleted decision option" });
    }),
  );

  // ---- dashboard

  dashboard.get(
    "/progress",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await workflowOf(ctx, req, railsQuery(req).workflow_id);
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      const processes = await data.findProcesses(ctx, "p.workflow_id = $1", [wf.id]);
      await data.primeProcessTags(ctx, processes.map((p) => p.id));
      const { rows } = await opts.pool.query(
        `SELECT count(*)::int AS n FROM workflow_instance_step_assignments a
           JOIN workflow_instance_steps s ON s.id = a.step_id AND s.deleted_at IS NULL
           JOIN workflow_instance_processes p ON p.id = s.process_id AND p.deleted_at IS NULL
          WHERE a.assignee_id = $1 AND a.completed_at IS NULL AND p.workflow_id = $2`,
        [req.mwUser?.person_id ?? 0, wf.id],
      );
      res.json({ ...(await processProgress(processes, ctx)), assigned_steps: rows[0].n });
    }),
  );

  dashboard.get(
    "/resources",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await workflowOf(ctx, req, railsQuery(req).workflow_id);
      if (!wf) return res.status(404).json(NOT_FOUND);
      if (!(await mayRead(req, wf.id))) return res.status(403).json(NOT_YOUR_SCHOOL);
      // Each step shows its own documents, or else the ones of the step it was made from.
      const own = await data.instanceDocuments(ctx, wf.id);
      const withOwn = new Set(own.map((d) => d.step_id));
      const { rows: inherited } = await opts.pool.query(
        `SELECT doc.*, $2::text AS proc_type, ds.process_id AS proc_id, s.id AS step_id
           FROM workflow_instance_steps s
           JOIN workflow_instance_processes p ON p.id = s.process_id AND p.deleted_at IS NULL
           JOIN workflow_definition_steps ds ON ds.id = s.definition_id AND ds.deleted_at IS NULL
           JOIN documents doc ON doc.documentable_type = $3 AND doc.documentable_id = ds.id
          WHERE s.deleted_at IS NULL AND p.workflow_id = $1 ORDER BY s.id, doc.id`,
        [wf.id, data.T.defProcess, data.T.defStep],
      );
      const documents = [...own, ...inherited.filter((d) => !withOwn.has(d.step_id))].sort((a, b) => a.step_id - b.step_id || a.id - b.id);
      res.json(await resourcesByCategory(documents, ctx));
    }),
  );

  return { workflow, dashboard };
}
