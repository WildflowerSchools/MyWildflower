import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb, getPool, WISDOM_SCHEMA } from "./index.js";

// Wisdom's own migrations (copied from its old repository, with "public" changed to "wisdom"),
// applied to the "wisdom" schema of the app's database. Each runs once; drizzle records them in
// wisdom.__drizzle_migrations. They only ever add: never edit an old file, add a new one.
const here = dirname(fileURLToPath(import.meta.url));
const folders = [resolve(here, "migrations"), resolve(process.cwd(), "server", "wisdom", "db", "migrations")];

export async function migrateWisdom(): Promise<void> {
  const { existsSync } = await import("node:fs");
  // The bundled server (dist/index.js) does not carry the .sql files, so look beside the source too.
  const folder = folders.find((f) => existsSync(resolve(f, "meta", "_journal.json")));
  if (!folder) throw new Error("wisdom migrations not found");
  await getPool().query(`CREATE SCHEMA IF NOT EXISTS ${WISDOM_SCHEMA}`);
  await migrate(getDb(), { migrationsFolder: folder, migrationsSchema: WISDOM_SCHEMA });
}
