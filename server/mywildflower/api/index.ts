import express, { Router, type NextFunction, type Request, type Response } from "express";
import { requireUser, requireUserOrCookie } from "./auth/middleware";
import { authRoutes } from "./auth/routes";
import type { MwOptions } from "./types";
import { userRoutes } from "./users";
import { peopleRoutes } from "./routes/people";
import { schoolRelationshipRoutes, schoolRoutes } from "./routes/schools";
import { searchRoutes } from "./routes/search";
import { writeRoutes } from "./routes/writes";
import { workflowRoutes } from "./routes/workflow";
import { fileRoutes } from "./routes/files";
import { definitionRoutes } from "./routes/definition";
import { requireAdmin } from "./auth/middleware";
import { featureAdminRoutes } from "./features";
export { featuresFor, requireFeature, setFeatureFor, FeatureError } from "./features";
export { inviteSchool, createWorkflowForSchool, CreateError } from "./workflow/create";
export { ssjInviteMail, newWorkflowMail, tidyRecipients, mailError } from "./mail";

export { createPool } from "./db";
import { authCookie, userFromRequest } from "./auth/middleware";
/** The signed-in user of the site's "auth" cookie (or of the Authorization header), or null. */
export const userFromCookie = (req: Request, opts: Pick<MwOptions, "pool" | "jwtSecret">) =>
  userFromRequest(req, opts as MwOptions).then((u) => u ?? userFromRequest(req, opts as MwOptions, authCookie(req)));
export { createSchoolYearItems, startSchoolYearRollOver } from "./workflow/create";
export * as connector from "./connector";
export * as connectorActions from "./connector-actions";
export type { Mail, MwOptions, PersonRow, UserRow } from "./types";

/**
 * The MyWildflower API as one Express router. Mount it where the site's API_URL points
 * (in the WildflowerOS app: app.use("/mw", createMyWildflowerRouter({...}))).
 * Paths under it are the same as on api.wildflowerschools.org.
 */
export function createMyWildflowerRouter(opts: MwOptions): Router {
  const router = Router();
  const files = fileRoutes(opts);
  router.use(files.uploads);
  router.use(express.json({ limit: "10mb" }));
  router.use(files.downloads);
  router.use(authRoutes(opts));
  router.use(express.urlencoded({ extended: true }));
  // Rails left search open to anyone; here it needs a sign-in. The site calls it without a
  // token header, so its own cookie counts too.
  router.use("/v1/search", requireUserOrCookie(opts), searchRoutes(opts));
  router.use("/v1/users", requireUser(opts), userRoutes(opts));
  const writes = writeRoutes(opts);
  router.use("/v1/people", requireUser(opts), peopleRoutes(opts), writes.people);
  router.use("/v1/schools", requireUser(opts), schoolRoutes(opts), writes.schools);
  router.use("/v1/school_relationships", requireUser(opts), schoolRelationshipRoutes(opts), writes.relationships);

  const journey = workflowRoutes(opts);
  const editor = definitionRoutes(opts);
  router.use("/v1/workflow/definition", requireUser(opts), requireAdmin, editor.definition);
  router.use("/v1/tags", requireUser(opts), requireAdmin, editor.tags);
  router.use("/v1/features", requireUser(opts), requireAdmin, featureAdminRoutes(opts));
  // V1::DocumentsController#destroy (hard delete by numeric id, admins only). Its create served the unused advice process.
  router.delete("/v1/documents/:id", requireUser(opts), requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const gone = Number.isSafeInteger(id) ? (await opts.pool.query("DELETE FROM documents WHERE id = $1", [id])).rowCount : 0;
      if (gone) res.status(200).end();
      else res.status(404).json({ message: "Record not found" });
    } catch (err) {
      next(err);
    }
  });
  router.use("/v1/workflow", requireUser(opts), journey.workflow);
  router.use("/v1/dashboard", requireUser(opts), journey.dashboard);

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[mw]", err);
    res.status(500).json({ status: 500, error: "Internal Server Error" });
  });
  return router;
}
