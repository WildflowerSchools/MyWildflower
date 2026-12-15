#!/usr/bin/env node
// Copy the Wildflower Wisdom library from its old database (the Wisdom app's production database,
// where its tables are in "public") into the "wisdom" schema of this app's database, for the Library.
//
//   node scripts/wisdom-copy.mjs                   copy into development ($DATABASE_URL)
//   node scripts/wisdom-copy.mjs --to-production   copy into a database whose address you paste
//
// It asks for the Wisdom database's connection string (hidden as you type). It only reads from that
// database. In the target it first sets up the "wisdom" schema (Wisdom's own migrations), then
// empties the wisdom tables and copies every row across, table by table. Nothing outside the
// "wisdom" schema is touched. It refuses when the two databases are at different migration levels,
// and when the target already holds library resources (pass --replace to copy over them).
// If it stops part way, run it again: it starts by emptying the wisdom tables.
// Needs psql on the PATH (the Repl has it).
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import pg from "pg";

const args = new Set(process.argv.slice(2));
if (args.has("-h") || args.has("--help")) {
  console.log("Usage: node scripts/wisdom-copy.mjs [--to-production] [--replace]");
  process.exit(0);
}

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
const direct = (url) => url.replace(/^(postgres(?:ql)?:\/\/[^/]*?)-pooler\./, "$1.");
const fail = (m) => { console.error(`Error: ${m}`); process.exit(1); };

const source = await askHidden("Paste the WISDOM database connection string (input hidden): ");
if (!host(source)) fail("that does not look like a PostgreSQL connection string.");
let target = process.env.DATABASE_URL;
if (args.has("--to-production")) target = await askHidden("Paste the PRODUCTION connection string of THIS app (input hidden): ");
if (!target || !host(target)) fail("no target database (DATABASE_URL is not set).");
if (direct(source) === direct(target)) fail("source and target are the same database.");

const src = new pg.Client({ connectionString: direct(source), ssl: /localhost|127\.0\.0\.1|host=\//.test(source) ? undefined : { rejectUnauthorized: false } });
await src.connect();
const srcItems = await src.query("SELECT to_regclass('public.items') AS t").then((r) => r.rows[0].t);
if (!srcItems) fail(`${host(source)} has no Wisdom tables (public.items is missing). Is this the Wisdom database?`);
const srcLevel = await src.query("SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations").then((r) => r.rows[0].n).catch(() => null);
const srcCount = await src.query("SELECT count(*)::int AS n FROM public.items").then((r) => r.rows[0].n);
console.log(`Source ${host(source)}: ${srcCount} resources, ${srcLevel ?? "?"} migrations applied.`);

// Set up the wisdom schema in the target with Wisdom's migrations (the same code the app runs at start).
console.log(`Setting up schema "wisdom" in ${host(target)} ...`);
await new Promise((done, failed) => {
  const p = spawn("npx", ["tsx", "server/wisdom/db/migrate-cli.ts"], { stdio: "inherit", env: { ...process.env, DATABASE_URL: target, WISDOM_DATABASE_URL: target } });
  p.on("exit", (c) => (c === 0 ? done() : failed(new Error(`migrations failed (exit ${c})`))));
});

const dst = new pg.Client({ connectionString: direct(target), ssl: /localhost|127\.0\.0\.1|host=\//.test(target) ? undefined : { rejectUnauthorized: false } });
await dst.connect();
const dstLevel = await dst.query("SELECT count(*)::int AS n FROM wisdom.__drizzle_migrations").then((r) => r.rows[0].n);
// The Library has migrations of its own after Wisdom's last one (bookmarks onward), so the target may be ahead.
if (srcLevel !== null && srcLevel > dstLevel) fail(`the Wisdom database has ${srcLevel} migrations applied and the target only ${dstLevel}. Update this app first.`);
const dstCount = await dst.query("SELECT count(*)::int AS n FROM wisdom.items").then((r) => r.rows[0].n);
if (dstCount > 0 && !args.has("--replace")) fail(`the target already holds ${dstCount} library resources. Run again with --replace to copy over them.`);

// Tables to copy: every wisdom table except drizzle's own record, parents before children.
const tables = (await dst.query(`SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'wisdom' AND c.relkind = 'r' AND c.relname <> '__drizzle_migrations' ORDER BY 1`)).rows.map((r) => r.name);
const fks = (await dst.query(`SELECT cl.relname AS child, pa.relname AS parent FROM pg_constraint k
  JOIN pg_class cl ON cl.oid = k.conrelid JOIN pg_class pa ON pa.oid = k.confrelid JOIN pg_namespace n ON n.oid = cl.relnamespace
  WHERE k.contype = 'f' AND n.nspname = 'wisdom' AND cl.relname <> pa.relname`)).rows;
const order = []; const placed = new Set();
while (order.length < tables.length) {
  const next = tables.filter((t) => !placed.has(t) && fks.every((f) => f.child !== t || placed.has(f.parent) || !tables.includes(f.parent)));
  if (!next.length) fail("could not order the tables by their references.");
  for (const t of next) { order.push(t); placed.add(t); }
}
const missing = [];
for (const t of order) if (!(await src.query("SELECT to_regclass($1) AS t", [`public.${t}`])).rows[0].t) missing.push(t);
if (missing.length) console.log(`Not in the Wisdom database, left empty: ${missing.join(", ")}`);

const plan = order.filter((t) => !missing.includes(t));
const answer = await ask(`Type YES to empty the ${order.length} wisdom tables in ${host(target)} and copy ${plan.length} tables from ${host(source)}: `);
if (answer !== "YES") { console.log("Aborted."); process.exit(1); }

await dst.query(`TRUNCATE ${order.map((t) => `wisdom."${t}"`).join(", ")} CASCADE`);

const psqlCopy = (url, sql) => spawn("psql", [url, "-v", "ON_ERROR_STOP=1", "-q", "-c", sql], { stdio: ["pipe", "pipe", "inherit"] });
for (const t of plan) {
  // Only columns both sides have and the target can write (a generated column such as items.fts is rebuilt).
  const cols = (await dst.query(`SELECT a.attname FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'wisdom' AND c.relname = $1 AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' ORDER BY a.attnum`, [t])).rows.map((r) => r.attname);
  const have = new Set((await src.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t])).rows.map((r) => r.column_name));
  const both = cols.filter((c) => have.has(c));
  const list = both.map((c) => `"${c}"`).join(", ");
  const out = psqlCopy(direct(source), `\\copy (SELECT ${list} FROM public."${t}") TO STDOUT`);
  const inn = psqlCopy(direct(target), `\\copy wisdom."${t}" (${list}) FROM STDIN`);
  out.stdout.pipe(inn.stdin);
  const codes = await Promise.all([out, inn].map((p) => new Promise((d) => p.on("exit", d))));
  if (codes.some((c) => c !== 0)) fail(`copying ${t} failed. Nothing outside schema "wisdom" was changed; run the script again.`);
  const [a, b] = await Promise.all([src.query(`SELECT count(*)::int AS n FROM public."${t}"`), dst.query(`SELECT count(*)::int AS n FROM wisdom."${t}"`)]);
  console.log(`${t}: ${b.rows[0].n} of ${a.rows[0].n} rows${a.rows[0].n === b.rows[0].n ? "" : "  <-- MISMATCH"}`);
}

// Counters (serial columns) carry on from the copied rows.
const seqs = (await dst.query(`SELECT c.relname AS tbl, a.attname AS col, pg_get_serial_sequence(format('wisdom.%I', c.relname), a.attname) AS seq
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
  WHERE n.nspname = 'wisdom' AND c.relkind = 'r' AND a.attnum > 0 AND pg_get_serial_sequence(format('wisdom.%I', c.relname), a.attname) IS NOT NULL`)).rows;
for (const s of seqs) await dst.query(`SELECT setval($1, coalesce((SELECT max("${s.col}") FROM wisdom."${s.tbl}"), 0) + 1, false)`, [s.seq]);
// Native items number themselves from their own sequence, which no column owns, so it is moved on by hand.
await dst.query(`SELECT setval('wisdom.native_item_seq', GREATEST((SELECT coalesce(max(source_id), 999999999) FROM wisdom.items WHERE source_kind = 'native'), (SELECT last_value FROM wisdom.native_item_seq)))`);

await src.end(); await dst.end();
console.log(`Done. The Library's data is in schema "wisdom" of ${host(target)}. Restart the app (with MW_LIBRARY=1) to load the search index.`);
