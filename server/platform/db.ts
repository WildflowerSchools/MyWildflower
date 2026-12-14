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

/** Apply the platform's SQL (idempotent) if it has changed, and check the restricted role. Called at startup. */
export async function migratePlatform(): Promise<void> {
  // The bundled server (esbuild, dist/index.js) does not carry .sql files, so look beside the source too.
  // Every .sql file in the folder runs, in name order (001_platform.sql first); each must be safe to run again.
  const dirs = [join(here, "sql"), join(process.cwd(), "server", "platform", "sql")];
  let sql: string | null = null;
  for (const d of dirs) {
    try {
      const files = readdirSync(d).filter((f) => f.endsWith(".sql")).sort();
      if (!files.includes("001_platform.sql")) continue;
      sql = files.map((f) => `-- ${f}\n${readFileSync(join(d, f), "utf8")}`).join("\n");
      break;
    } catch { /* try next */ }
  }
  if (!sql) throw new Error("platform migration file not found");
  const version = createHash("sha256").update(sql).digest("hex");
  // The SQL changes table definitions, which needs exclusive locks. Run it only when it has changed
  // since the last start, so an ordinary restart or publish never waits on (or blocks) people using the app.
  const applied = await asSystem(async (q) => {
    const [t] = await q<{ ok: boolean }>("SELECT to_regclass('platform.platform_meta') IS NOT NULL AS ok");
    if (!t?.ok) return null;
    const [m] = await q<{ value: string }>("SELECT value FROM platform.platform_meta WHERE key = 'sql_version'");
    return m?.value ?? null;
  });
  if (applied !== version) {
    await asSystem(async (q) => {
      await q("SET LOCAL lock_timeout = '15s'"); // give up rather than queue behind (and block) live requests; the caller retries
      await q(sql!);
      await q("CREATE TABLE IF NOT EXISTS platform.platform_meta (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())");
      await q("INSERT INTO platform.platform_meta(key, value) VALUES ('sql_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [version]);
    });
  }
  // Fail closed: if the restricted role is missing, nothing that depends on it may start.
  const [r] = await asSystem((q) => q<{ ok: boolean }>("SELECT pg_has_role(current_user, 'wf_app', 'MEMBER') AS ok"));
  if (!r?.ok) throw new Error("database role wf_app is not available to the app's user; access rules cannot be enforced");
}
