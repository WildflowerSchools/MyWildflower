#!/usr/bin/env node
// Copy the LIVE app's database into the STAGING copy, so large changes can be tried on real data.
// Run it in the Shell of the staging Repl (the one with MW_STAGING=1), never in the live Repl.
//
//   node scripts/staging-copy.mjs --dev    copy into the staging Repl's development database ($DATABASE_URL); then
//                                          republish, and Replit copies it into the staging app's production database
//   node scripts/staging-copy.mjs          copy into a database whose address you paste (the staging app's production
//                                          database, once it has one)
//
// It asks for the live app's production connection string (hidden as you type; or set STAGING_COPY_SOURCE) and only reads from it.
// The target is wiped and replaced: every schema in it is dropped, then the live data is restored, then the
// app's access rules are set up again. Live sign-in sessions, Claude connector tokens and emailed sign-in links
// are not copied, so nobody stays signed in.
//
// Safety checks: it refuses to run without MW_STAGING=1; when source and target are the same database; when the
// source is itself a staging copy; and when the target holds MyWildflower accounts but was never made by this
// script (that would be the live database pasted in the wrong place). It also asks you to type the target's host.
// Needs pg_dump and psql on the PATH, at least as new as the database server (the Repl has them).
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, createWriteStream, mkdtempSync, rmSync, statSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import pg from "pg";

const args = new Set(process.argv.slice(2));
if (args.has("-h") || args.has("--help")) {
  console.log("Usage: node scripts/staging-copy.mjs [--dev]   (run in the staging Repl)");
  process.exit(0);
}
const fail = (m) => { console.error(`Error: ${m}`); process.exit(1); };
if (!["1", "true"].includes(process.env.MW_STAGING ?? "")) fail("MW_STAGING is not set to 1. Run this in the staging Repl only.");

function askHidden(prompt) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(prompt)) rl.output.write(s); };
    rl.question(prompt, (a) => { rl.close(); process.stdout.write("\n"); done(a.trim()); });
  });
}
function ask(prompt) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (a) => { rl.close(); done(a.trim()); });
  });
}
const host = (url) => { try { return new URL(url).hostname; } catch { return null; } };
// Neon's "-pooler" address cannot run pg_dump's session settings; use the direct one.
const direct = (url) => url.replace(/^(postgres(?:ql)?:\/\/[^/]*?)-pooler\./, "$1.");
// Databases on the Repl's own network (Replit's development database host "helium", localhost) take no SSL.
const local = (url) => /host=\//.test(url) || (() => { try { const h = new URL(url).hostname; return h === "localhost" || h === "127.0.0.1" || !h.includes("."); } catch { return false; } })() || /sslmode=disable/.test(url);
const client = (url) => new pg.Client({ connectionString: direct(url), ssl: local(url) ? undefined : { rejectUnauthorized: false } });
const one = async (c, sql) => (await c.query(sql)).rows[0];
const MARKER = "public.mw_staging_copy";
export const NEON_ONLY = /^ALTER TABLE ONLY .+ ALTER COLUMN .+ SET \(pg_attver=\d+\);$/;

const source = process.env.STAGING_COPY_SOURCE || (await askHidden("Paste the LIVE app's PRODUCTION connection string (only read; input hidden): "));
if (!host(source)) fail("that does not look like a PostgreSQL connection string.");
let target = process.env.DATABASE_URL;
if (!args.has("--dev")) target = process.env.STAGING_COPY_TARGET || (await askHidden("Paste the STAGING app's PRODUCTION connection string (will be replaced; input hidden): "));
if (!target || !host(target)) fail("no target database.");
if (direct(source) === direct(target)) fail("source and target are the same database.");

const src = client(source); await src.connect();
const dst = client(target); await dst.connect();

const accounts = async (c) => (await one(c, "SELECT to_regclass('mywildflower.users') AS t")).t
  ? (await one(c, "SELECT count(*)::int AS n FROM mywildflower.users")).n : 0;
const isCopy = async (c) => Boolean((await one(c, `SELECT to_regclass('${MARKER}') AS t`)).t);

if (await isCopy(src)) fail(`the source (${host(source)}) is itself a staging copy. Paste the LIVE app's database as the source.`);
const srcAccounts = await accounts(src);
if (!srcAccounts) fail(`the source (${host(source)}) has no MyWildflower accounts. Is it the live app's production database?`);
const dstAccounts = await accounts(dst);
if (dstAccounts > 0 && !(await isCopy(dst))) {
  fail(`the target (${host(target)}) holds ${dstAccounts} MyWildflower accounts and was not made by this script. It may be the LIVE database: nothing was changed.`);
}

const srcVersion = Number((await one(src, "SHOW server_version_num")).server_version_num);
const dumpVersion = Number(/(\d+)\.(\d+)/.exec(spawnSync("pg_dump", ["--version"], { encoding: "utf8" }).stdout ?? "")?.[1] ?? 0);
if (!dumpVersion) fail("pg_dump is not on the PATH.");
if (dumpVersion < Math.floor(srcVersion / 10000)) fail(`pg_dump ${dumpVersion} is older than the live database (${Math.floor(srcVersion / 10000)}).`);

console.log(`Source (live, read only): ${host(source)}, ${srcAccounts} accounts.`);
console.log(`Target (staging, replaced): ${host(target)}${dstAccounts ? `, an earlier copy with ${dstAccounts} accounts` : ", empty or new"}.`);
if (!process.env.STAGING_COPY_YES) {
  const typed = await ask(`Type the target host (${host(target)}) to replace it with the live data: `);
  if (typed !== host(target)) fail("host not confirmed; nothing was changed.");
}

// 1. Empty the target: drop every schema, then put back an empty public schema.
const schemas = (await dst.query(`SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'`)).rows.map((r) => r.nspname);
console.log(`Dropping ${schemas.length} schemas in the target ...`);
for (const s of schemas) {
  try { await dst.query(`DROP SCHEMA IF EXISTS "${s.replace(/"/g, '""')}" CASCADE`); }
  // A schema this user does not own (often "public"): drop what is in it that this user owns instead.
  catch (e) { if (e.code !== "42501") fail(`emptying the target failed: ${e.message}`); await dst.query("DROP OWNED BY CURRENT_USER CASCADE").catch((e2) => fail(`emptying the target failed: ${e2.message}`)); }
}
await dst.query("CREATE SCHEMA IF NOT EXISTS public").catch((e) => fail(`preparing the target failed: ${e.message}`));
// The app's restricted role (its access rules depend on it). Roles are not part of a dump.
await dst.query(`DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wf_app') THEN CREATE ROLE wf_app NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  EXECUTE format('GRANT wf_app TO %I', current_user);
END $$`).catch((e) => fail(`preparing the target failed (role wf_app): ${e.message}`));

// 2. Copy everything except live sign-ins: data of sessions, connector tokens and board sign-in links stays behind.
console.log("Copying the live data (this can take a few minutes) ...");
// Replit's own bookkeeping schema "_system" stays behind: the staging database keeps its own.
const dumpArgs = [direct(source), "--no-owner", "--no-privileges", "--quote-all-identifiers", "--exclude-schema=_system",
  "--exclude-table-data=public.sessions", "--exclude-table-data=*.platform_mcp_tokens", "--exclude-table-data=*.platform_mcp_grants",
  "--exclude-table-data=*.board_sign_in_tokens"];
// Two steps, through a file, so a failure on either side is reported by name instead of breaking a pipe.
const dumpFile = join(mkdtempSync(join(tmpdir(), "staging-copy-")), "live.sql");
const sslEnv = (url) => ({ ...process.env, PGSSLMODE: local(url) ? (process.env.PGSSLMODE ?? "prefer") : "require" });
const run = (cmd, argv, env) => new Promise((done) => {
  const p = spawn(cmd, argv, { stdio: ["ignore", "inherit", "pipe"], env });
  let err = "";
  p.stderr.on("data", (d) => { err += d; process.stderr.write(d); });
  p.on("error", (e) => done({ code: -1, err: e.message }));
  p.on("exit", (code) => done({ code, err }));
});
const dumped = await run("pg_dump", [...dumpArgs, "--file", dumpFile], sslEnv(source));
if (dumped.code !== 0) fail(`reading the live database failed (pg_dump exit ${dumped.code}). Nothing in the target was copied over yet; it is empty. The lines above say why.`);
console.log(`Read ${(statSync(dumpFile).size / 1e6).toFixed(1)} MB.`);
// Replit's production databases (Neon) keep a column setting of their own, "pg_attver", which pg_dump writes out
// and other PostgreSQL servers (such as the development database) refuse. Leave those lines out.
const loadFile = `${dumpFile}.load`;
{
  const out = createWriteStream(loadFile);
  let dropped = 0;
  for await (const line of createInterface({ input: createReadStream(dumpFile), crlfDelay: Infinity })) {
    if (NEON_ONLY.test(line)) { dropped++; continue; }
    if (!out.write(line + "\n")) await once(out, "drain");
  }
  out.end(); await once(out, "finish");
  if (dropped) console.log(`Left out ${dropped} Neon-only column settings (pg_attver).`);
}
console.log("Loading it into the target ...");
const loaded = await run("psql", [direct(target), "-v", "ON_ERROR_STOP=1", "-q", "--single-transaction", "-f", loadFile], sslEnv(target));
rmSync(dumpFile, { force: true }); rmSync(loadFile, { force: true });
if (loaded.code !== 0) fail(`loading into the target failed (psql exit ${loaded.code}); nothing was loaded. The psql line above names the statement that failed.`);

// 3. Leave nobody signed in, and mark the target as a staging copy.
await dst.query(`UPDATE mywildflower.users SET authentication_token = NULL, authentication_token_created_at = NULL`).catch(() => {});
await dst.query(`CREATE TABLE ${MARKER} (copied_at timestamptz NOT NULL DEFAULT now(), source_host text NOT NULL)`);
await dst.query(`INSERT INTO ${MARKER} (source_host) VALUES ($1)`, [host(source)]);
// Make the app set up its access rules and grants again (they are not copied) the next time it starts, and now.
await dst.query("DELETE FROM platform.platform_meta WHERE key = 'sql_version'").catch(() => {});
await src.end(); await dst.end();

console.log("Setting up the app's access rules in the target ...");
const rules = spawnSync("npx", ["tsx", "-e", "import('./server/platform/db.ts').then(m => m.migratePlatform()).then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); })"],
  { stdio: "inherit", env: { ...process.env, DATABASE_URL: direct(target) } });
if (rules.status !== 0) fail("the copy is in place, but setting up access rules failed. Restart the staging app; it sets them up when it starts.");

const check = client(target); await check.connect();
// Have the app set its access rules up again at its next start too: when Replit copies this development database
// into a new production database on publishing, the role grants may not come along.
await check.query("DELETE FROM platform.platform_meta WHERE key = 'sql_version'").catch(() => {});
console.log(`Done: ${await accounts(check)} accounts copied into ${host(target)}.`);
await check.end();
console.log(args.has("--dev") ? "Next: republish the staging app. The first time, let Replit set up its production database from the development data." : "Next: restart (or republish) the staging app so it starts from the fresh copy.");
