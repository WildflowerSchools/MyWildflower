// Database access for the platform modules.
//
// Rules about who can see and change what live in Postgres (row-level security in sql/001_platform.sql).
// Every query made on behalf of a person goes through asUser(): one transaction, switched to the
// restricted wf_app role, with app.user_id set. Code here never filters by user itself, so a forgotten
// WHERE clause cannot leak another school's data: the database returns only what that person may see.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { isStaging } from "../staging";

// The platform keeps its own small pool on the plain Postgres driver. The app's main pool uses the
// serverless WebSocket driver, which can throw an uncaught error (and leave the caller waiting forever)
// when a connection fails while the server is starting; this one fails with an ordinary error we can retry.
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 15_000,
  idleTimeoutMillis: 30_000,
  keepAlive: true,
});
pool.on("error", (err) => console.error("[platform] idle database connection error:", err.message));

/**
 * Wait until the database answers, for up to maxMs. A database that has been idle can take a while to wake, and the
 * first connections of a start used to time out against it one by one in different parts of the app. Each try is its
 * own short-lived connection, so a try that hangs is dropped instead of being waited on. Never throws: after maxMs the
 * start goes on, and each part's own retries take over.
 */
export async function databaseAwake(maxMs = 90_000, log: (line: string) => void = () => {}): Promise<boolean> {
  const began = Date.now();
  for (let attempt = 1; ; attempt++) {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8_000, query_timeout: 8_000 });
    client.on("error", () => {});
    try {
      await client.connect();
      await client.query("SELECT 1");
      if (attempt > 1) log(`database answered on try ${attempt}, after ${Math.round((Date.now() - began) / 1000)}s`);
      return true;
    } catch (err) {
      log(`database not answering yet (try ${attempt}): ${(err as Error).message}`);
      if (Date.now() - began > maxMs) return false;
      await new Promise((r) => setTimeout(r, Math.min(5_000, 1_000 * attempt)));
    } finally {
      void client.end().catch(() => {});
    }
  }
}

export type Q = <T = any>(text: string, params?: unknown[]) => Promise<T[]>;

type Client = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>; release: () => void };

async function inTransaction<T>(setup: (c: Client) => Promise<void>, fn: (q: Q) => Promise<T>): Promise<T> {
  const client = (await pool.connect()) as unknown as Client;
  try {
    await client.query("BEGIN");
    // Platform tables live in their own schema (see sql/001_platform.sql); public stays reachable.
    await client.query("SET LOCAL search_path = platform, public");
    await setup(client);
    const q: Q = async (text, params) => (await client.query(text, params)).rows;
    const out = await fn(q);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* connection already gone */ }
    throw e;
  } finally {
    client.release();
  }
}

/** Run fn as this person. Row-level security decides what every query inside can see or change. */
export function asUser<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("asUser needs a user id");
  return inTransaction(async (c) => {
    await c.query("SET LOCAL ROLE wf_app");
    await c.query("SELECT set_config('app.user_id', $1, true)", [userId]);
  }, fn);
}

/**
 * Run fn as the server itself. Only for sign-in, the Claude connector's token tables, sending the
 * board's queued changes to Field Guide (board/fieldguide.ts), and the finance sign-ins and the numbers read with them
 * (finance/service.ts, after checking the person is at the school), none of which a person reads directly.
 * Never use it to read or write school data for a person.
 */
export function asSystem<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  return inTransaction(async () => {}, fn);
}

const here = dirname(fileURLToPath(import.meta.url));

type SqlFile = { name: string; text: string; hash: string };

/** The platform's SQL files in name order (001_platform.sql first), each with a hash of its text. */
function platformSqlFiles(): SqlFile[] {
  // The bundled server (esbuild, dist/index.js) does not carry .sql files, so look beside the source too.
  for (const d of [join(here, "sql"), join(process.cwd(), "server", "platform", "sql")]) {
    try {
      const names = readdirSync(d).filter((f) => f.endsWith(".sql")).sort();
      if (!names.includes("001_platform.sql")) continue;
      return names.map((name) => {
        const text = readFileSync(join(d, name), "utf8");
        return { name, text, hash: createHash("sha256").update(text).digest("hex") };
      });
    } catch { /* try next */ }
  }
  throw new Error("platform migration file not found");
}

/** How this was recorded before each file was tracked: one hash for all the files joined together. */
const bundleVersion = (files: SqlFile[]) => createHash("sha256").update(files.map((f) => `-- ${f.name}\n${f.text}`).join("\n")).digest("hex");

/**
 * The SQL files this database has not run yet, or whose text has changed since it ran them. Reads only.
 * A database last set up by the older code (one hash for everything) counts as having run every file when that
 * hash matches these files, so the change to per-file tracking runs nothing by itself.
 */
export async function pendingPlatformSql(): Promise<string[]> {
  const files = platformSqlFiles();
  return asSystem(async (q) => {
    const [t] = await q<{ files: boolean; meta: boolean }>(
      "SELECT to_regclass('platform.platform_sql_files') IS NOT NULL AS files, to_regclass('platform.platform_meta') IS NOT NULL AS meta");
    if (t?.files) {
      const done = new Map((await q<{ name: string; hash: string }>("SELECT name, hash FROM platform.platform_sql_files")).map((r) => [r.name, r.hash]));
      return files.filter((f) => done.get(f.name) !== f.hash).map((f) => f.name);
    }
    if (t?.meta) {
      const [m] = await q<{ value: string }>("SELECT value FROM platform.platform_meta WHERE key = 'sql_version'");
      if (m?.value === bundleVersion(files)) return [];
    }
    return files.map((f) => f.name);
  });
}

/**
 * Bring the database up to date with the platform's SQL files, then check the restricted role.
 *
 * Each file is recorded by name with a hash of its text (platform.platform_sql_files), and a file runs only when it is
 * new or its text changed, in its own transaction. Before, every file was joined into one script that ran in one
 * transaction whenever any file changed: one new file re-ran all of them under exclusive locks, which is what made
 * publishes time out, and a run that failed part-way kept nothing. Every file must still be safe to run again.
 *
 * It is meant to be run on purpose before a publish that carries new SQL (npm run db:platform, see migrate-cli.ts), so
 * the new server starts with nothing to do. A start still applies what is waiting unless PLATFORM_SQL_AT_START=check,
 * which makes the start refuse instead and say which files are waiting.
 */
export async function migratePlatform(opts: { apply?: boolean; lockTimeout?: string; log?: (line: string) => void } = {}): Promise<{ applied: string[] }> {
  const apply = opts.apply ?? process.env.PLATFORM_SQL_AT_START !== "check";
  const lockTimeout = /^\d+(ms|s|min)$/.test(opts.lockTimeout ?? "") ? opts.lockTimeout! : "15s";
  const files = platformSqlFiles();
  const waiting = new Set(await pendingPlatformSql());
  const applied: string[] = [];
  if (waiting.size && !apply) {
    throw new Error(`the database has not run ${Array.from(waiting).join(", ")}; run "npm run db:platform" against it, then start again`);
  }
  if (waiting.size || !(await trackingInPlace())) {
    for (const f of files) {
      await asSystem(async (q) => {
        await q(`SET LOCAL lock_timeout = '${lockTimeout}'`); // give up rather than queue behind (and block) live requests; the caller retries
        // one process at a time per file; the other waits here, then finds the file done
        await q("SELECT pg_advisory_xact_lock(hashtext('platform_sql'), hashtext($1))", [f.name]);
        if (waiting.has(f.name)) {
          const [t] = await q<{ ok: boolean }>("SELECT to_regclass('platform.platform_sql_files') IS NOT NULL AS ok");
          const [done] = t?.ok ? await q<{ hash: string }>("SELECT hash FROM platform.platform_sql_files WHERE name = $1", [f.name]) : [];
          if (done?.hash !== f.hash) {
            // Transaction-local. A staging-only file must also verify the copy marker in the target database.
            await q("SELECT set_config('app.staging_origin', $1, true)",
              [isStaging() ? (process.env.STAGING_APP_BASE_URL ?? "").replace(/\/+$/, "") : ""]);
            await q(f.text);
            applied.push(f.name);
            opts.log?.(`ran ${f.name}`);
          }
        }
        await q("CREATE TABLE IF NOT EXISTS platform.platform_sql_files (name text PRIMARY KEY, hash text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
        await q(`INSERT INTO platform.platform_sql_files(name, hash) VALUES ($1, $2)
          ON CONFLICT (name) DO UPDATE SET hash = EXCLUDED.hash, applied_at = now() WHERE platform_sql_files.hash <> EXCLUDED.hash`, [f.name, f.hash]);
      });
    }
    // The one-hash record is kept up to date too, so the older code (after a rollback) finds nothing to do.
    await asSystem(async (q) => {
      await q("CREATE TABLE IF NOT EXISTS platform.platform_meta (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())");
      await q("INSERT INTO platform.platform_meta(key, value) VALUES ('sql_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [bundleVersion(files)]);
    });
  }
  // Fail closed: if the restricted role is missing, nothing that depends on it may start.
  const [r] = await asSystem((q) => q<{ ok: boolean }>("SELECT pg_has_role(current_user, 'wf_app', 'MEMBER') AS ok"));
  if (!r?.ok) throw new Error("database role wf_app is not available to the app's user; access rules cannot be enforced");
  return { applied };
}

const trackingInPlace = async () => (await asSystem((q) => q<{ ok: boolean }>("SELECT to_regclass('platform.platform_sql_files') IS NOT NULL AS ok")))[0]?.ok === true;

/** For scripts: let the process end once it has finished with the database. */
export const closePlatformPool = () => pool.end();
