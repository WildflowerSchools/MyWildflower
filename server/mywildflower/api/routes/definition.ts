/** The workflow editor (admins only): /v1/workflow/definition/*, and /v1/tags. */
import { Router, type Request, type Response } from "express";
import { newCtx, serialize, type Ctx, type Row } from "../jsonapi";
import { insert, transaction, update, type Db } from "../records";
import type { MwOptions } from "../types";
import * as def from "../workflow/definition";
import {
  DefinitionProcessSerializer, DefinitionStepSerializer, DefinitionWorkflowSerializer, SelectedProcessSerializer,
} from "../workflow/definition";
import * as editor from "../workflow/editor";
import { EditorError } from "../workflow/editor";
import { NOT_FOUND, railsQuery, wrap } from "./util";

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
/**
 * The record's fields from a request body. Rails wrapped a JSON body that left out the record's key
 * (ParamsWrapper), and the editor screens rely on it: saving a milestone sends { title: ... }, not
 * { process: { title: ... } }. So a body without the key counts as the record's fields.
 */
const paramsOf = (req: Request, key: string): Row => {
  const body = obj(req.body);
  const wrapped = body[key];
  return wrapped && typeof wrapped === "object" && !Array.isArray(wrapped) ? (wrapped as Row) : body;
};
const WORKFLOW_INCLUDE = ["processes", "processes.selected_processes"];
const PROCESS_INCLUDE = ["steps", "selected_processes", "prerequisites", "workable_dependencies"];
const STEP_INCLUDE = ["documents", "decision_options"];

export function definitionRoutes(opts: MwOptions): { definition: Router; tags: Router } {
  const router = Router();
  const ctxFor = (workflowId?: unknown): Ctx => newCtx(opts, workflowId == null ? {} : { workflow_id: workflowId });

  /**
   * Runs a change in a transaction. A refused change answers with its message under the key
   * the Rails action used ("error" or "message") and, unless the rule sets its own, this status.
   */
  const change = async <T>(res: Response, key: "error" | "message", status: number | null, work: (db: Db) => Promise<T>): Promise<T | undefined> => {
    try {
      return await transaction(opts, work);
    } catch (err) {
      if (!(err instanceof EditorError)) throw err;
      if (err.status === 404) res.status(404).json(NOT_FOUND);
      else res.status(status ?? err.status).json({ [key]: err.message });
      return undefined;
    }
  };

  const renderWorkflow = async (res: Response, id: number, scope?: unknown) => {
    const ctx = ctxFor(scope);
    res.json(await serialize(DefinitionWorkflowSerializer, await def.workflowById(ctx, id), ctx, { include: WORKFLOW_INCLUDE }));
  };
  const renderProcess = async (res: Response, id: number, include: string[], scope?: unknown) => {
    const ctx = ctxFor(scope);
    const process = await def.processById(ctx, id);
    if (!process) return res.status(404).json(NOT_FOUND);
    await def.preload(ctx, [process]);
    res.json(await serialize(DefinitionProcessSerializer, process, ctx, { include }));
  };
  const renderStep = async (res: Response, id: number) => {
    const ctx = ctxFor();
    const step = await def.stepById(ctx, id);
    if (!step) return res.status(404).json(NOT_FOUND);
    res.json(await serialize(DefinitionStepSerializer, step, ctx, { include: STEP_INCLUDE }));
  };

  // ---- workflows

  router.get(
    "/workflows",
    wrap(async (_req, res) => {
      const ctx = ctxFor();
      res.json(await serialize(DefinitionWorkflowSerializer, await def.latestWorkflows(ctx), ctx, { include: WORKFLOW_INCLUDE }));
    }),
  );

  router.get(
    "/workflows/:id",
    wrap(async (req, res) => {
      const workflow = await def.workflowById(ctxFor(), req.params.id);
      if (!workflow) return res.status(404).json(NOT_FOUND);
      await renderWorkflow(res, workflow.id, workflow.id);
    }),
  );

  router.post(
    "/workflows",
    wrap(async (req, res) => {
      const made = await change(res, "error", null, (db) => editor.createWorkflow(db, opts, paramsOf(req, "workflow")));
      if (made) await renderWorkflow(res, made.id);
    }),
  );

  const updateWorkflow = wrap(async (req, res) => {
    const saved = await change(res, "message", null, (db) => editor.updateWorkflow(db, opts, req.params.id, paramsOf(req, "workflow")));
    if (saved) await renderWorkflow(res, saved.id, saved.id);
  });
  router.put("/workflows/:id", updateWorkflow);
  router.patch("/workflows/:id", updateWorkflow);

  router.delete(
    "/workflows/:id",
    wrap(async (req, res) => {
      const done = await change(res, "message", null, async (db) => (await editor.deleteWorkflow(db, opts, req.params.id), true));
      if (done) res.json({ message: "Successfully deleted workflow" });
    }),
  );

  router.post(
    "/workflows/:workflow_id/new_version",
    wrap(async (req, res) => {
      const draft = await change(res, "error", null, (db) => editor.newWorkflowVersion(db, opts, req.params.workflow_id));
      if (draft) await renderWorkflow(res, draft.id);
    }),
  );

  // Validates now, then rolls the version out to every school in the background; the editor polls for the end.
  router.put(
    "/workflows/:workflow_id/publish",
    wrap(async (req, res) => {
      const ok = await change(res, "error", 422, (db) => editor.validatePublish(db, req.params.workflow_id));
      if (!ok) return;
      const work = editor.publishWorkflow(opts, ok.id).catch((err) => console.error("[mw] publish failed", err));
      opts.background?.(work);
      res.json({ message: "Rollout in progress" });
    }),
  );

  const processOf = (req: Request) => paramsOf(req, "process");
  const BRIEF = ["steps", "selected_processes", "prerequisites"];

  router.post(
    "/workflows/:workflow_id/add_process",
    wrap(async (req, res) => {
      const made = await change(res, "error", 422, (db) => editor.createProcessInWorkflow(db, opts, req.params.workflow_id, processOf(req)));
      if (made) await renderProcess(res, made.id, BRIEF);
    }),
  );

  router.put(
    "/workflows/:workflow_id/add_process/:process_id",
    wrap(async (req, res) => {
      const placements = processOf(req).selected_processes_attributes;
      const last = Array.isArray(placements) ? placements[placements.length - 1] : placements ? Object.values(placements).pop() : undefined;
      const added = await change(res, "error", 422, (db) =>
        editor.addProcess(db, opts, req.params.workflow_id, req.params.process_id, (last as Row | undefined)?.position ?? null),
      );
      if (added) await renderProcess(res, added.id, BRIEF);
    }),
  );

  router.put(
    "/workflows/:workflow_id/remove_process/:process_id",
    wrap(async (req, res) => {
      const done = await change(res, "error", 422, async (db) => (await editor.removeProcess(db, opts, req.params.workflow_id, req.params.process_id), true));
      if (done) res.json({ message: "Successfully removed process" });
    }),
  );

  router.post(
    "/workflows/:workflow_id/new_version/:process_id",
    wrap(async (req, res) => {
      const copy = await change(res, "error", 422, (db) => editor.newProcessVersion(db, opts, req.params.workflow_id, req.params.process_id));
      if (copy) await renderProcess(res, copy.id, BRIEF);
    }),
  );

  router.get(
    "/workflows/:workflow_id/processes/:id",
    wrap(async (req, res) => void (await renderProcess(res, Number(req.params.id), PROCESS_INCLUDE, req.params.workflow_id))),
  );

  // ---- processes

  router.get(
    "/processes",
    wrap(async (_req, res) => {
      const ctx = ctxFor();
      const processes = await def.findProcesses(ctx);
      await def.preload(ctx, processes);
      res.json(await serialize(DefinitionProcessSerializer, processes, ctx));
    }),
  );

  router.get(
    "/processes/:id",
    wrap(async (req, res) => void (await renderProcess(res, Number(req.params.id), PROCESS_INCLUDE, railsQuery(req).workflow_id))),
  );

  router.post(
    "/processes",
    wrap(async (req, res) => {
      const made = await change(res, "error", null, (db) => editor.createProcess(db, opts, processOf(req)));
      if (made) await renderProcess(res, made.id, PROCESS_INCLUDE);
    }),
  );

  const updateProcess = wrap(async (req, res) => {
    const saved = await change(res, "message", null, (db) => editor.updateProcess(db, opts, req.params.id, processOf(req)));
    if (saved) await renderProcess(res, saved.id, PROCESS_INCLUDE);
  });
  router.put("/processes/:id", updateProcess);
  router.patch("/processes/:id", updateProcess);

  router.delete(
    "/processes/:id",
    wrap(async (req, res) => {
      const done = await change(res, "message", 422, async (db) => (await editor.deleteProcess(db, opts, req.params.id), true));
      if (done) res.json({ message: "Process deleted successfully" });
    }),
  );

  // ---- steps

  router.get("/processes/:process_id/steps/:id", wrap(async (req, res) => void (await renderStep(res, Number(req.params.id)))));

  router.post(
    "/processes/:process_id/steps",
    wrap(async (req, res) => {
      const made = await change(res, "error", null, (db) => editor.createStep(db, opts, req.params.process_id, paramsOf(req, "step")));
      if (made) await renderStep(res, made.id);
    }),
  );

  const updateStep = wrap(async (req, res) => {
    const saved = await change(res, "message", 422, (db) => editor.updateStep(db, opts, req.params.id, req.params.process_id, paramsOf(req, "step")));
    if (saved) await renderStep(res, saved.id);
  });
  router.put("/processes/:process_id/steps/:id", updateStep);
  router.patch("/processes/:process_id/steps/:id", updateStep);

  router.delete(
    "/processes/:process_id/steps/:id",
    wrap(async (req, res) => {
      const done = await change(res, "message", null, async (db) => (await editor.deleteStep(db, opts, req.params.id), true));
      if (done) res.json({ message: "Step deleted successfully" });
    }),
  );

  // ---- prerequisites and placements

  router.delete(
    "/dependencies/:id",
    wrap(async (req, res) => {
      const { rowCount } = await opts.pool.query(
        "UPDATE workflow_definition_dependencies SET deleted_at = now() AT TIME ZONE 'UTC' WHERE id = $1 AND deleted_at IS NULL", [parseInt(String(req.params.id), 10) || 0],
      );
      if (!rowCount) return res.status(404).json(NOT_FOUND);
      res.json({ message: "Successfully deleted dependency" });
    }),
  );

  const renderSelected = async (res: Response, row: Row) => res.json(await serialize(SelectedProcessSerializer, row, ctxFor()));

  router.put(
    "/selected_processes/:id",
    wrap(async (req, res) => {
      const moved = await change(res, "error", 422, (db) =>
        editor.repositionSelectedProcess(db, opts, req.params.id, paramsOf(req, "selected_process").position),
      );
      if (moved) await renderSelected(res, moved);
    }),
  );

  router.put(
    "/selected_processes/:selected_process_id/revert",
    wrap(async (req, res) => {
      const reverted = await change(res, "error", 422, (db) => editor.revertSelectedProcess(db, opts, req.params.selected_process_id));
      if (reverted) await renderSelected(res, reverted);
    }),
  );

  // ---- tags (the names offered for categories and phases)

  const tags = Router();
  const tagId = (req: Request) => parseInt(String(req.params.id), 10) || 0;
  const tagName = (req: Request) => String(obj(req.body?.tag).name ?? "").trim();

  tags.get(
    "/",
    wrap(async (req, res) => {
      const { rows } = await opts.pool.query(
        "SELECT t.name FROM tags t WHERE EXISTS (SELECT 1 FROM taggings tg WHERE tg.tag_id = t.id AND tg.context = $1) ORDER BY t.id",
        [String(railsQuery(req).context ?? "")],
      );
      res.json({ data: rows.map((r) => r.name) });
    }),
  );
  tags.post(
    "/",
    wrap(async (req, res) => {
      const name = tagName(req);
      if (!name) return res.status(422).json({ error: "Validation failed: Name can't be blank" });
      if ((await opts.pool.query("SELECT 1 FROM tags WHERE lower(name) = lower($1)", [name])).rows.length) {
        return res.status(422).json({ error: "Validation failed: Name has already been taken" });
      }
      res.json({ data: (await insert(opts.pool, opts, "tags", { name })).name });
    }),
  );
  const renameTag = wrap(async (req, res) => {
    const name = tagName(req);
    if (!name) return res.status(422).json({ error: "Validation failed: Name can't be blank" });
    if (!(await opts.pool.query("SELECT 1 FROM tags WHERE id = $1", [tagId(req)])).rows.length) return res.status(404).json(NOT_FOUND);
    res.json({ data: (await update(opts.pool, opts, "tags", tagId(req), { name })).name });
  });
  tags.put("/:id", renameTag);
  tags.patch("/:id", renameTag);
  tags.delete(
    "/:id",
    wrap(async (req, res) => {
      const done = await transaction(opts, async (db) => {
        await db.query("DELETE FROM taggings WHERE tag_id = $1", [tagId(req)]);
        return (await db.query("DELETE FROM tags WHERE id = $1", [tagId(req)])).rowCount;
      });
      if (!done) return res.status(404).json(NOT_FOUND);
      res.json({ message: "successfully removed" });
    }),
  );

  return { definition: router, tags };
}
