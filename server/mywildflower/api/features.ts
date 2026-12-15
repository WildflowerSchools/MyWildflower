import { Router, type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import type { MwOptions } from "./types";

// Beta switches (tables in server/platform/sql/003_features.sql). A switch is on for a person when it is
// on for everyone or the person is on its list. The tables live in the platform schema, which the
// platform creates at startup; until they exist every switch reads as off.

async function tablesExist(pool: Pool): Promise<boolean> {
  const { rows } = await pool.query<{ ok: boolean }>("SELECT to_regclass('platform.feature_flags') IS NOT NULL AS ok");
  return rows[0]?.ok === true;
}

/** The keys of the switches that are on for this MyWildflower user. */
export async function featuresFor(pool: Pool, mwUserId: number): Promise<string[]> {
  if (!(await tablesExist(pool))) return [];
  const { rows } = await pool.query<{ key: string }>(
    `SELECT f.key FROM platform.feature_flags f
      WHERE f.enabled_for_everyone
         OR EXISTS (SELECT 1 FROM platform.feature_flag_members m WHERE m.flag_key = f.key AND m.mw_user_id = $1)
      ORDER BY f.key`,
    [mwUserId],
  );
  return rows.map((r) => r.key);
}

/** For routes of a new part of the app: 404 unless the switch is on for the signed-in person (after requireUser). */
export function requireFeature(opts: MwOptions, key: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.mwUser || !(await featuresFor(opts.pool, req.mwUser.id)).includes(key)) {
        return res.status(404).json({ message: "Not found" });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

interface FlagRow { key: string; name: string; description: string | null; enabled_for_everyone: boolean; updated_at: Date }
interface MemberRow { flag_key: string; id: string; email: string; first_name: string | null; last_name: string | null; added_at: Date }

async function listFlags(pool: Pool) {
  const { rows: flags } = await pool.query<FlagRow>(
    "SELECT key, name, description, enabled_for_everyone, updated_at FROM platform.feature_flags ORDER BY name",
  );
  const { rows: members } = await pool.query<MemberRow>(
    `SELECT m.flag_key, u.external_identifier AS id, u.email, p.first_name, p.last_name, m.added_at
       FROM platform.feature_flag_members m
       JOIN users u ON u.id = m.mw_user_id AND u.deleted_at IS NULL
       LEFT JOIN people p ON p.id = u.person_id
      ORDER BY lower(coalesce(p.first_name, '')), lower(coalesce(p.last_name, '')), lower(u.email)`,
  );
  return flags.map((f) => ({
    key: f.key,
    name: f.name,
    description: f.description,
    enabledForEveryone: f.enabled_for_everyone,
    updatedAt: f.updated_at,
    members: members
      .filter((m) => m.flag_key === f.key)
      .map((m) => ({ id: m.id, email: m.email, firstName: m.first_name, lastName: m.last_name, addedAt: m.added_at })),
  }));
}

export class FeatureError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Every switch: whether it is on for everyone, and who is on its list. */
export const listFeatureFlags = listFlags;

/**
 * Put a person on a switch's list (on) or take them off it (off), by their sign-in address. The admin route and the
 * connector's administrator tool both change a switch this way. byUserId is the administrator making the change.
 */
export async function setFeatureFor(pool: Pool, key: string, email: string, on: boolean, byUserId: number) {
  if (!(await tablesExist(pool))) throw new FeatureError(503, "Beta switches are not set up in this database yet.");
  const address = String(email ?? "").trim().toLowerCase();
  if (!address) throw new FeatureError(422, "Give the person's email address.");
  const { rows: flags } = await pool.query("SELECT 1 FROM platform.feature_flags WHERE key = $1", [key]);
  if (!flags[0]) throw new FeatureError(404, "No such switch.");
  const { rows: users } = await pool.query<{ id: number }>("SELECT id FROM users WHERE lower(email) = $1 AND deleted_at IS NULL", [address]);
  if (!users[0]) throw new FeatureError(404, "Nobody in MyWildflower signs in with that email address.");
  if (on) {
    await pool.query(
      `INSERT INTO platform.feature_flag_members (flag_key, mw_user_id, added_by) VALUES ($1, $2, $3)
       ON CONFLICT (flag_key, mw_user_id) DO NOTHING`,
      [key, users[0].id, byUserId],
    );
  } else {
    await pool.query("DELETE FROM platform.feature_flag_members WHERE flag_key = $1 AND mw_user_id = $2", [key, users[0].id]);
  }
  return { flags: await listFlags(pool) };
}

/** /v1/features: administrators see the switches and change who has them. Mount after requireUser + requireAdmin. */
export function featureAdminRoutes(opts: MwOptions): Router {
  const router = Router();
  const pool = opts.pool;

  router.use(async (_req, res, next) => {
    try {
      if (!(await tablesExist(pool))) return res.status(503).json({ message: "Beta switches are not set up in this database yet." });
      next();
    } catch (err) {
      next(err);
    }
  });

  router.get("/", async (_req, res, next) => {
    try {
      res.json({ flags: await listFlags(pool) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:key", async (req, res, next) => {
    try {
      const on = req.body?.enabledForEveryone;
      if (typeof on !== "boolean") return res.status(422).json({ message: "enabledForEveryone must be true or false." });
      const { rowCount } = await pool.query(
        "UPDATE platform.feature_flags SET enabled_for_everyone = $2, updated_by = $3, updated_at = now() WHERE key = $1",
        [req.params.key, on, req.mwUser!.id],
      );
      if (!rowCount) return res.status(404).json({ message: "No such switch." });
      res.json({ flags: await listFlags(pool) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:key/members", async (req, res, next) => {
    try {
      res.json(await setFeatureFor(pool, String(req.params.key), typeof req.body?.email === "string" ? req.body.email : "", true, req.mwUser!.id));
    } catch (err) {
      if (err instanceof FeatureError) return res.status(err.status).json({ message: err.message });
      next(err);
    }
  });

  router.delete("/:key/members/:userId", async (req, res, next) => {
    try {
      await pool.query(
        `DELETE FROM platform.feature_flag_members m USING users u
          WHERE m.flag_key = $1 AND m.mw_user_id = u.id AND u.external_identifier = $2`,
        [req.params.key, req.params.userId],
      );
      res.json({ flags: await listFlags(pool) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
