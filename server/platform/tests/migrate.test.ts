// The platform's SQL files are tracked one by one (db.ts migratePlatform): a file runs only when it is new or its text
// changed, a database set up by the older one-hash code is recognised without running anything, and a start told only
// to check refuses, naming what is waiting. Needs a scratch database (never the app's): it changes the tracking tables.
// Run: DATABASE_URL=... npx tsx server/platform/tests/migrate.test.ts

import assert from "node:assert/strict";
import { asSystem, closePlatformPool, migratePlatform, pendingPlatformSql } from "../db";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform({ apply: true });

await check("nothing is waiting once every file has run, and a second run does nothing", async () => {
  assert.deepEqual(await pendingPlatformSql(), []);
  assert.deepEqual((await migratePlatform({ apply: true })).applied, []);
});

await check("a file whose text changed is the only one that runs again", async () => {
  await asSystem((q) => q("UPDATE platform.platform_sql_files SET hash = 'earlier text' WHERE name = '001_platform.sql'"));
  assert.deepEqual(await pendingPlatformSql(), ["001_platform.sql"]);
  assert.deepEqual((await migratePlatform({ apply: true })).applied, ["001_platform.sql"]);
  assert.deepEqual(await pendingPlatformSql(), []);
});

await check("a new file is waiting until it runs, and a check-only start refuses and names it", async () => {
  await asSystem((q) => q("DELETE FROM platform.platform_sql_files WHERE name = '001_platform.sql'"));
  await assert.rejects(migratePlatform({ apply: false }), /001_platform\.sql.*npm run db:platform/);
  assert.deepEqual(await pendingPlatformSql(), ["001_platform.sql"]);
  await migratePlatform({ apply: true });
  assert.deepEqual((await migratePlatform({ apply: false })).applied, []);
});

await check("a database set up by the older code counts as up to date, and is recorded without running anything", async () => {
  await asSystem((q) => q("DROP TABLE platform.platform_sql_files"));
  assert.deepEqual(await pendingPlatformSql(), []);
  assert.deepEqual((await migratePlatform({ apply: false })).applied, []);
  const [c] = await asSystem((q) => q<{ n: number }>("SELECT count(*)::int AS n FROM platform.platform_sql_files"));
  assert.ok(c!.n > 1);
});

await check("an older database that is behind runs every file once", async () => {
  await asSystem(async (q) => { await q("DROP TABLE platform.platform_sql_files"); await q("UPDATE platform.platform_meta SET value = 'an earlier release' WHERE key = 'sql_version'"); });
  const waiting = await pendingPlatformSql();
  assert.ok(waiting.length > 1 && waiting[0] === "001_platform.sql");
  assert.deepEqual((await migratePlatform({ apply: true })).applied, waiting);
  assert.deepEqual(await pendingPlatformSql(), []);
});

console.log(`${n} migration checks passed`);
await closePlatformPool();
