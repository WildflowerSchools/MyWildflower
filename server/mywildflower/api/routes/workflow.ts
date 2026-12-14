/** The journey and checklist endpoints: /v1/workflow/* and /v1/dashboard/*. */
import { Router, type Request } from "express";
import { requireAdmin } from "../auth/middleware";
import { newCtx, serialize, type Ctx, type Row } from "../jsonapi";
import { transaction, update } from "../records";
import { personByExt, personById } from "../store";
import type { MwOptions } from "../types";
import { newWorkflowMail } from "../mail";
import * as actions from "../workflow/actions";
import { CreateError, createWorkflowForSchool } from "../workflow/create";
import * as data from "../workflow/data";
import {
  processProgress, ProcessSerializer, ResourceSerializer, resourcesByCategory, StepSerializer, WorkflowSerializer,
} from "../workflow/serializers";
import { NOT_FOUND, present, railsQuery, wrap } from "./util";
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
          .catch((err) => console.error("[mw] mail failed", err));
      }
      const ctx = ctxFor(req);
      res.json(await serialize(WorkflowSerializer, await data.workflowByExt(ctx, made.workflow.external_identifier), ctx));
    }),
  );

  const updateWorkflow = wrap(async (req, res) => {
    const ctx = ctxFor(req);
    const wf = await data.workflowByExt(ctx, String(req.params.id));
    if (!wf) return res.status(404).json(NOT_FOUND);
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
      const documents = await allDocuments(ctx, wf);
      if (present(railsQuery(req).phase)) return res.json(await resourcesByCategory(documents, ctx));
      await data.primeDocumentTags(ctx, documents);
      res.json(await serialize(ResourceSerializer, documents, ctx));
    }),
  );

  workflow.get(
    "/workflows/:workflow_id/assigned_steps",
    wrap(async (req, res) => {
      const ctx = ctxFor(req);
      const wf = await data.workflowByExt(ctx, String(req.params.workflow_id));
      if (!wf) return res.status(404).json(NOT_FOUND);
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
      const process = await data.processByExt(ctxFor(req), String(req.params.process_id));
      if (!process) return res.status(404).json(NOT_FOUND);
      const params = req.body?.step;
      if (!params || typeof params !== "object") return res.status(400).json({ error: "param is missing or the value is empty: step" });
      const step = await transaction(opts, (db) => actions.addManualStep(db, opts, process, params));
      res.json(await renderStep(req, step.external_identifier));
    }),
  );

  workflow.get(
    "/processes/:process_id/steps/:id",
    wrap(async (req, res) => {
      const step = await data.stepByExt(ctxFor(req), String(req.params.id));
      if (!step) return res.status(404).json(NOT_FOUND);
      res.json(await renderStep(req, step.external_identifier));
    }),
  );

  /** Runs a change on one step inside a transaction and answers with the step as it is afterwards. */
  const stepAction = (name: string, run: (db: Parameters<Parameters<typeof transaction>[1]>[0], step: Row, me: Row, req: Request) => Promise<void>,
    after?: (req: Request, step: Row) => Promise<void>) =>
    workflow.put(
      `/steps/:id/${name}`,
      wrap(async (req, res) => {
        const ctx = ctxFor(req);
        const me = await personById(ctx, req.mwUser?.person_id ?? null);
        if (!me) return res.status(404).json(NOT_FOUND);
        try {
          let changed: Row | null = null;
          const found = await transaction(opts, async (db) => {
            const step = (await data.findSteps(ctx, "s.external_identifier = $1", [String(req.params.id)], "FOR UPDATE OF s", db.query.bind(db)))[0];
            if (!step) return false;
            await run(db, step, me, req);
            changed = step;
            return true;
          });
          if (changed && after) void after(req, changed).catch(() => {});
          if (!found) return res.status(404).json(NOT_FOUND);
        } catch (err) {
          if (err instanceof actions.NotAllowed) return res.status(err.status).json({ error: err.message });
          if (err instanceof Missing) return res.status(404).json(NOT_FOUND);
          throw err;
        }
        res.json(await renderStep(req, String(req.params.id)));
      }),
    );
  class Missing extends Error {}

  // A finished milestone that Field Guide tracks (the advice processes, the membership agreement) is written there:
  // the school's stage and the date it was completed (platform/plan/journey.ts).
  const milestoneToFieldGuide = async (req: Request, step: Row) => {
    const user = currentUser(req);
    if (!user) return;
    const p = (await opts.pool.query(
      `SELECT p.title, p.completion_status, p.due_date, w.external_identifier AS workflow_key
         FROM workflow_instance_processes p JOIN workflow_instance_workflows w ON w.id = p.workflow_id
        WHERE p.id = $1 AND p.deleted_at IS NULL`, [step.process_id])).rows[0];
    if (!p || p.completion_status !== data.FINISHED || p.due_date != null || !milestoneWrites(p.title)) return;
    await milestoneCompleted({ userId: user.dbUserId, email: user.claims.email, workflowKey: String(p.workflow_key), title: String(p.title) });
  };
  stepAction("complete", (db, step, me) => actions.completeStep(db, opts, step, me.id), milestoneToFieldGuide);
  stepAction("uncomplete", (db, step, me) => actions.uncompleteStep(db, opts, step, me.id));
  stepAction("reorder", (db, step, _me, req) => actions.reorderStep(db, opts, step, req.body?.step?.after_position));
  stepAction("select_option", async (db, step, me, req) => {
    const ext = String(req.body?.step?.selected_option_id ?? "");
    const option = (await db.query("SELECT * FROM workflow_decision_options WHERE external_identifier = $1", [ext])).rows[0];
    if (!option) throw new Missing();
    await actions.selectOption(db, opts, step, me.id, option);
  }, milestoneToFieldGuide);
  stepAction("assign", async (db, step, me, req) => {
    const ext = req.body?.person_id ?? railsQuery(req).person_id;
    const person = present(ext) ? await personByExt(ctxFor(req), String(ext)) : me;
    if (!person) throw new Missing();
    await actions.assignStep(db, opts, step, person);
  });
  stepAction("unassign", async (db, step, me, req) => {
    const assignee = await personByExt(ctxFor(req), String(req.body?.assignee_id ?? railsQuery(req).assignee_id ?? ""));
    if (!assignee) throw new Missing();
    await actions.unassignStep(db, opts, step, assignee, me);
  });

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
