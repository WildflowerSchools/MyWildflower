import { Router } from "express";
import { newCtx, pageParams, paginationMeta, serialize, snake, type SerializeOptions } from "../jsonapi";
import { SchoolRelationshipSerializer, SchoolSerializer } from "../serializers";
import { lower, personByExt, schoolByExt, taggedWith } from "../store";
import { supportedSchools } from "../supported";
import type { MwOptions } from "../types";
import { NOT_FOUND, present, wrap } from "./util";

export const SCHOOL_INCLUDE = ["people", "school_relationships", "address", "sister_schools"];

export function schoolRoutes(opts: MwOptions): Router {
  const router = Router();

  router.get(
    "/",
    wrap(async (req, res) => {
      const ctx = newCtx(opts);
      const options: SerializeOptions = {};
      if (present(req.query.serialization_fields)) {
        options.fields = { school: String(req.query.serialization_fields).split(",").map(snake) };
      }
      if (present(req.query.name_only)) options.fields = { school: ["name"] };

      const where = ["s.deleted_at IS NULL"];
      const args: unknown[] = [];
      const person = present(req.query.person_id) ? await personByExt(ctx, String(req.query.person_id)) : null;
      if (person) {
        args.push(person.id);
        // Current relationships only: an ended one (end_date set) is a past assignment.
        let sub = `SELECT sr.school_id FROM school_relationships sr
                    WHERE sr.person_id = $${args.length} AND sr.deleted_at IS NULL AND sr.end_date IS NULL`;
        if (present(req.query.role)) {
          args.push(lower([String(req.query.role)]));
          sub += ` AND ${taggedWith("SchoolRelationship", "sr.id", `$${args.length}`)}`;
        }
        where.push(`s.id IN (${sub})`);
      }
      if (present(req.query.status)) {
        args.push(String(req.query.status));
        where.push(`s.status = $${args.length}`);
      }
      const { page, perPage, offset } = pageParams(req.query, 50);
      const total = (await opts.pool.query(`SELECT count(*)::int AS n FROM schools s WHERE ${where.join(" AND ")}`, args)).rows[0].n;
      const { rows } = await opts.pool.query(
        `SELECT s.* FROM schools s WHERE ${where.join(" AND ")} ORDER BY s.name ASC, s.id ASC LIMIT ${perPage} OFFSET ${offset}`,
        args,
      );
      options.meta = paginationMeta(page, perPage, total);
      res.json(await serialize(SchoolSerializer, rows, ctx, options));
    }),
  );

  // Your Schools: the schools the signed-in person supports now, by Field Guide's support assignments (supported.ts).
  router.get(
    "/supported",
    wrap(async (req, res) => {
      if (!opts.fieldGuide) return res.status(503).json({ message: "MyWildflower isn't connected to Field Guide yet." });
      const user = req.mwUser!;
      try {
        res.json(await supportedSchools({ pool: opts.pool, fieldGuide: opts.fieldGuide }, { personId: user.person_id, email: user.email }));
      } catch (e: any) {
        if (typeof e?.status !== "number") throw e;
        console.error("[mw] your schools: Field Guide:", e.message);
        res.status(e.code === "not_configured" ? 503 : 502).json({ message: e.message || "Field Guide could not be reached." });
      }
    }),
  );

  router.get(
    "/:id",
    wrap(async (req, res) => {
      const ctx = newCtx(opts, { school_id: req.params.id });
      const school = await schoolByExt(ctx, String(req.params.id));
      if (!school) return res.status(404).json(NOT_FOUND);
      let options: SerializeOptions = { include: SCHOOL_INCLUDE };
      if (present(req.query.serialization_fields)) {
        const fields = String(req.query.serialization_fields).split(",").map(snake);
        options = {
          fields: { school: fields },
          include: ["school_relationships", "address", "sister_schools"].filter((f) => fields.includes(f)),
        };
      }
      res.json(await serialize(SchoolSerializer, school, ctx, options));
    }),
  );

  return router;
}

export function schoolRelationshipRoutes(opts: MwOptions): Router {
  const router = Router();
  const include = ["school", "person"];

  router.get(
    "/",
    wrap(async (_req, res) => {
      const { rows } = await opts.pool.query("SELECT * FROM school_relationships WHERE deleted_at IS NULL ORDER BY id");
      res.json(await serialize(SchoolRelationshipSerializer, rows, newCtx(opts), { include }));
    }),
  );

  router.get(
    "/:id",
    wrap(async (req, res) => {
      const { rows } = await opts.pool.query(
        "SELECT * FROM school_relationships WHERE external_identifier = $1 AND deleted_at IS NULL",
        [req.params.id],
      );
      if (!rows[0]) return res.status(404).json(NOT_FOUND);
      res.json(await serialize(SchoolRelationshipSerializer, rows[0], newCtx(opts), { include }));
    }),
  );

  return router;
}
