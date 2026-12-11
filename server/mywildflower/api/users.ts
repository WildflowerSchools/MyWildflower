import { Router } from "express";
import { serializeUser } from "./serializers/user";
import type { MwOptions, UserRow } from "./types";

/** GET /v1/users/:id. PATCH/PUT /v1/users/:id were routed in Rails but had no action behind them. */
export function userRoutes(opts: MwOptions): Router {
  const router = Router();
  router.get("/:id", async (req, res, next) => {
    try {
      const { rows } = await opts.pool.query<UserRow>(
        "SELECT * FROM users WHERE external_identifier = $1 AND deleted_at IS NULL",
        [req.params.id],
      );
      if (!rows[0]) return res.status(404).json({ message: "Record not found" });
      res.json((await serializeUser(rows[0], opts, { self: rows[0].id === req.mwUser?.id })).body);
    } catch (err) {
      next(err);
    }
  });
  return router;
}
