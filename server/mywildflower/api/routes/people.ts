import { Router } from "express";
import { newCtx, pageParams, paginationMeta, serialize, viewerParams } from "../jsonapi";
import { PersonBasicSerializer, PersonSerializer } from "../serializers";
import { lower, personByExt, ROLES, taggedWith } from "../store";
import type { MwOptions } from "../types";
import { NOT_FOUND, present, wrap } from "./util";

export function peopleRoutes(opts: MwOptions): Router {
  const router = Router();

  router.get(
    "/",
    wrap(async (req, res) => {
      const ctx = newCtx(opts, viewerParams(req));
      const where = ["p.deleted_at IS NULL"];
      const args: unknown[] = [];
      for (const [param, role] of [["ops_guide", ROLES.OPS_GUIDE], ["rgl", ROLES.RGL], ["etl", ROLES.ETL]] as const) {
        if (!present(req.query[param])) continue;
        args.push(lower([role]));
        where.push(taggedWith("Person", "p.id", `$${args.length}`));
      }
      const { page, perPage, offset } = pageParams(req.query, 100);
      const total = (await opts.pool.query(`SELECT count(*)::int AS n FROM people p WHERE ${where.join(" AND ")}`, args)).rows[0].n;
      const { rows } = await opts.pool.query(
        `SELECT p.* FROM people p WHERE ${where.join(" AND ")} ORDER BY p.first_name ASC, p.id ASC LIMIT ${perPage} OFFSET ${offset}`,
        args,
      );
      const light = present(req.query.etl) || present(req.query.lightweight);
      res.json(
        await serialize(light ? PersonBasicSerializer : PersonSerializer, rows, ctx, {
          meta: paginationMeta(page, perPage, total),
        }),
      );
    }),
  );

  router.get(
    "/:id",
    wrap(async (req, res) => {
      const network = present(req.query.network);
      const ctx = newCtx(opts, { ...viewerParams(req), ...(network ? { network: true } : {}) });
      const person = await personByExt(ctx, String(req.params.id));
      if (!person) return res.status(404).json(NOT_FOUND);
      const include = network
        ? ["schools", "school_relationships", "address"]
        : present(req.query.included)
          ? ["schools", "school_relationships"]
          : undefined;
      res.json(await serialize(PersonSerializer, person, ctx, { include }));
    }),
  );

  return router;
}
