/** Reads of the legacy tables, with the same hidden-row rules Rails applied (deleted_at IS NULL). */
import { memo, type Ctx, type Row } from "./jsonapi";

export const ROLES = {
  OPS_GUIDE: "Ops Guide",
  RGL: "Regional Entrepreneur",
  ETL: "Emerging Teacher Leader",
  TL: "Teacher Leader",
  BOARD_MEMBER: "Board Member",
} as const;
export const FOUNDATION_PARTNER = "foundation partner";

const q = async (ctx: Ctx, sql: string, args: unknown[] = []): Promise<Row[]> => (await ctx.opts.pool.query(sql, args)).rows;

/** SQL condition: the row has any of the given tags, in any context, compared without case (tagged_with any: true). */
export const taggedWith = (type: string, idExpr: string, arg: string) =>
  `EXISTS (SELECT 1 FROM taggings tg JOIN tags t ON t.id = tg.tag_id
            WHERE tg.taggable_type = '${type}' AND tg.taggable_id = ${idExpr} AND lower(t.name) = ANY(${arg}))`;
export const lower = (names: string[]) => names.map((n) => n.toLowerCase());

/** All tag names of a record, by context, in the order they were added. */
export function tags(ctx: Ctx, type: string, id: number): Promise<Record<string, string[]>> {
  return memo(ctx, `tags:${type}:${id}`, async () => {
    const rows = await q(
      ctx,
      `SELECT tg.context, t.name FROM taggings tg JOIN tags t ON t.id = tg.tag_id
        WHERE tg.taggable_type = $1 AND tg.taggable_id = $2 ORDER BY tg.id`,
      [type, id],
    );
    const out: Record<string, string[]> = {};
    for (const r of rows) (out[r.context] ??= []).push(r.name);
    return out;
  });
}
export const tagList = async (ctx: Ctx, type: string, id: number, context: string) => (await tags(ctx, type, id))[context] ?? [];

export const addressOf = (ctx: Ctx, type: "Person" | "School", id: number) =>
  memo(ctx, `address:${type}:${id}`, async () => {
    const rows = await q(
      ctx,
      "SELECT * FROM addresses WHERE addressable_type = $1 AND addressable_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1",
      [type, id],
    );
    return rows[0] ?? null;
  });

export async function location(ctx: Ctx, type: "Person" | "School", id: number): Promise<string | null> {
  const a = await addressOf(ctx, type, id);
  if (!a) return null;
  const city = (a.city ?? "").trim() ? a.city : null;
  const state = (a.state ?? "").trim() ? a.state : null;
  if (city && state) return `${city}, ${state}`;
  return state ?? city ?? null;
}

export const attachment = (ctx: Ctx, type: string, id: number, name: string) =>
  memo(ctx, `att:${type}:${id}:${name}`, async () => {
    const rows = await q(
      ctx,
      `SELECT b.* FROM active_storage_attachments a JOIN active_storage_blobs b ON b.id = a.blob_id
        WHERE a.record_type = $1 AND a.record_id = $2 AND a.name = $3 ORDER BY a.id DESC LIMIT 1`,
      [type, id, name],
    );
    return rows[0] ?? null;
  });

export const personByExt = async (ctx: Ctx, ext: string) =>
  (await q(ctx, "SELECT * FROM people WHERE external_identifier = $1 AND deleted_at IS NULL", [ext]))[0] ?? null;
export const personById = (ctx: Ctx, id: number | null) =>
  memo(ctx, `person:${id}`, async () =>
    id == null ? null : ((await q(ctx, "SELECT * FROM people WHERE id = $1 AND deleted_at IS NULL", [id]))[0] ?? null),
  );
export const schoolByExt = async (ctx: Ctx, ext: string) =>
  (await q(ctx, "SELECT * FROM schools WHERE external_identifier = $1 AND deleted_at IS NULL", [ext]))[0] ?? null;
export const schoolById = (ctx: Ctx, id: number | null) =>
  memo(ctx, `school:${id}`, async () =>
    id == null ? null : ((await q(ctx, "SELECT * FROM schools WHERE id = $1 AND deleted_at IS NULL", [id]))[0] ?? null),
  );

const NETWORK_ROLES = lower([ROLES.ETL, ROLES.TL, ROLES.BOARD_MEMBER]);

export const schoolsOfPerson = (ctx: Ctx, personId: number, network = false) =>
  q(
    ctx,
    `SELECT s.* FROM schools s JOIN school_relationships sr ON sr.school_id = s.id
      WHERE sr.person_id = $1 AND sr.deleted_at IS NULL AND s.deleted_at IS NULL
        ${network ? `AND ${taggedWith("SchoolRelationship", "sr.id", "$2")}` : ""}
      ORDER BY sr.id`,
    network ? [personId, NETWORK_ROLES] : [personId],
  );

export const relationshipsOfPerson = (ctx: Ctx, personId: number, network = false) =>
  q(
    ctx,
    `SELECT sr.* FROM school_relationships sr
      WHERE sr.person_id = $1 AND sr.deleted_at IS NULL
        ${network ? `AND ${taggedWith("SchoolRelationship", "sr.id", "$2")}` : ""}
      ORDER BY sr.id`,
    network ? [personId, NETWORK_ROLES] : [personId],
  );

export const relationshipsOfSchool = (ctx: Ctx, schoolId: number) =>
  q(ctx, "SELECT * FROM school_relationships WHERE school_id = $1 AND deleted_at IS NULL ORDER BY id", [schoolId]);

export const peopleOfSchool = (ctx: Ctx, schoolId: number) =>
  q(
    ctx,
    `SELECT p.* FROM people p JOIN school_relationships sr ON sr.person_id = p.id
      WHERE sr.school_id = $1 AND sr.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY sr.id`,
    [schoolId],
  );

export const sisterSchools = (ctx: Ctx, school: Row) =>
  school.charter_id == null
    ? Promise.resolve([] as Row[])
    : q(ctx, "SELECT * FROM schools WHERE charter_id = $1 AND deleted_at IS NULL ORDER BY id", [school.charter_id]);

/**
 * People tied to a school by a relationship in the given state and holding one of the roles
 * (the person's own tags). Rails could list an invited partner twice; here each appears once.
 */
export const schoolPeopleWithRole = (ctx: Ctx, schoolId: number, roles: string[], state: "active" | "invited") =>
  q(
    ctx,
    `SELECT DISTINCT p.* FROM people p JOIN school_relationships sr ON sr.person_id = p.id
      WHERE sr.school_id = $1 AND sr.deleted_at IS NULL AND p.deleted_at IS NULL
        AND sr.end_date IS NULL AND sr.start_date IS ${state === "active" ? "NOT NULL" : "NULL"}
        AND ${taggedWith("Person", "p.id", "$2")}
      ORDER BY p.id`,
    [schoolId, lower(roles)],
  );

export const partnerCount = async (ctx: Ctx, schoolId: number): Promise<number> =>
  (
    await q(
      ctx,
      `SELECT count(*)::int AS n FROM school_relationships sr
        WHERE sr.school_id = $1 AND sr.deleted_at IS NULL AND ${taggedWith("SchoolRelationship", "sr.id", "$2")}`,
      [schoolId, lower([ROLES.TL, ROLES.ETL])],
    )
  )[0].n;

export const workflowsOfSchool = (ctx: Ctx, schoolId: number) =>
  memo(ctx, `wf:${schoolId}`, () =>
    q(ctx, "SELECT * FROM workflow_instance_workflows WHERE school_id = $1 AND deleted_at IS NULL ORDER BY id", [schoolId]),
  );
