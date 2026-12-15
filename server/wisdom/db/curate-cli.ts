// Apply a curation list to Wisdom: archive, move, mark dated or for review, and build courses (a series of series).
//
//   npx tsx server/wisdom/db/curate-cli.ts <list.csv>            shows what would change
//   npx tsx server/wisdom/db/curate-cli.ts <list.csv> --apply    makes the changes
//   add --to-production to work on the published app's database instead of $DATABASE_URL (the workspace's
//   development database): it asks for that database's connection string, hidden, and brings its Wisdom
//   schema up to date first.
//
// The list is kept outside this repository (it names real resources). One row per resource, with a header:
//
//   ref,action,value,note
//
// ref     which resource: its Wisdom id, its old Connected id ("post:123", "series:45", "question:6"), or
//         "title:" and its exact title. Connected ids and titles are the same in every copy of the database,
//         so one list works on staging and on the live site.
// action  archive  move every placement to an Archive sub-job (value: its key; default archive.past)
//         move     move every placement to the sub-job named in value (the old placements go)
//         dated    show it with a dated label (value: the label, e.g. "Last checked 2022")
//         review   mark it for review; note is kept as the staff note
//         keep     mark it reviewed and kept
//         hide     hide it from readers
//         course   a part of the course named in value, in the order the rows come; the course is made if
//                  there is none with that title, and placed where its first part is
// note    optional: the staff note (review), or the course's description (first row of a course)
//
// Every change goes in the audit log as "curation list". Running a list twice changes nothing the second time.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { and, auditLog, eq, getDb, itemMeta, items, placements, sql, subjobs, users } from "./index.js";
import { closeDb } from "./index.js";

const BY = "curation list";
const [file, ...flags] = process.argv.slice(2);
const apply = flags.includes("--apply");
const toProduction = flags.includes("--to-production");
if (!file) { console.error("Usage: curate-cli.ts <list.csv> [--apply] [--to-production]"); process.exit(2); }

function askHidden(prompt: string): Promise<string> {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => { if (s.includes(prompt)) process.stdout.write(s); };
    rl.question(prompt, (a) => { rl.close(); process.stdout.write("\n"); done(a.trim()); });
  });
}
const hostOf = (url: string | undefined) => { try { return url ? new URL(url).hostname : null; } catch { return null; } };

// The database connection opens on first use, so the target can still be chosen here.
if (toProduction) {
  const url = await askHidden("Paste the PRODUCTION connection string of THIS app (input hidden): ");
  if (!hostOf(url)) { console.error("That does not look like a PostgreSQL connection string."); process.exit(2); }
  if (url === process.env.DATABASE_URL) { console.error("That is the same database as $DATABASE_URL (development)."); process.exit(2); }
  process.env.WISDOM_DATABASE_URL = url;
}
console.log(`Database: ${hostOf(process.env.WISDOM_DATABASE_URL || process.env.DATABASE_URL) ?? "(not set)"}${toProduction ? " (production)" : ""}`);

/** CSV with quoted fields ("a, b" and "" inside quotes). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

interface Row { line: number; ref: string; action: string; value: string; note: string }
const ACTIONS = ["archive", "move", "dated", "review", "keep", "hide", "course"];

async function resolve(ref: string): Promise<{ id: string; title: string } | string> {
  const db = getDb();
  const sel = { id: items.id, title: items.title };
  const live = sql`${items.removedAt} is null`;
  let found: { id: string; title: string }[];
  const m = ref.match(/^(post|series|question):(\d+)$/);
  if (/^[0-9a-f-]{36}$/i.test(ref)) found = await db.select(sel).from(items).where(and(eq(items.id, ref), live));
  else if (m) found = await db.select(sel).from(items).where(and(live, sql`(${items.sourceKind} = ${m[1]} and ${items.sourceId} = ${Number(m[2])}) or ${items.importedFrom} @> ${JSON.stringify({ kind: m[1], sourceId: Number(m[2]) })}::jsonb`));
  else if (ref.startsWith("title:")) found = await db.select(sel).from(items).where(and(live, sql`lower(${items.title}) = lower(${ref.slice(6).trim()})`));
  else return `cannot read "${ref}"`;
  if (!found.length) return `no resource for ${ref}`;
  if (found.length > 1) return `${found.length} resources match ${ref}; use its id`;
  return found[0]!;
}

async function subjobId(key: string): Promise<string | null> {
  const [s] = await getDb().select({ id: subjobs.id }).from(subjobs).where(eq(subjobs.key, key));
  return s?.id ?? null;
}

/** Every placement of the item replaced by one primary placement in this sub-job. */
async function placeOnly(itemId: string, subId: string): Promise<boolean> {
  const db = getDb();
  const now = await db.select({ subjobId: placements.subjobId }).from(placements).where(eq(placements.itemId, itemId));
  if (now.length === 1 && now[0]!.subjobId === subId) return false;
  if (!apply) return true;
  await db.delete(placements).where(and(eq(placements.itemId, itemId), sql`${placements.subjobId} <> ${subId}`));
  await db.insert(placements).values({ itemId, subjobId: subId, isPrimary: true, source: "staff" }).onConflictDoUpdate({ target: [placements.itemId, placements.subjobId], set: { isPrimary: true } });
  return true;
}

async function setMeta(itemId: string, set: Record<string, unknown>): Promise<boolean> {
  const db = getDb();
  const [cur] = await db.select().from(itemMeta).where(eq(itemMeta.itemId, itemId));
  const same = cur && Object.entries(set).every(([k, v]) => (cur as Record<string, unknown>)[k] === v);
  if (same) return false;
  if (!apply) return true;
  const full = { ...set, reviewedBy: BY, reviewedAt: new Date(), updatedAt: new Date() };
  await db.insert(itemMeta).values({ itemId, ...full }).onConflictDoUpdate({ target: itemMeta.itemId, set: full });
  return true;
}

async function audit(target: string, detail: Record<string, unknown>) {
  if (apply) await getDb().insert(auditLog).values({ actor: BY, action: "item.curate", target, detail });
}

async function buildCourse(title: string, parts: { id: string; title: string }[], description: string | null): Promise<string> {
  const db = getDb();
  const ids = parts.map((p) => p.id);
  const [existing] = await db.select({ id: items.id, childItemIds: items.childItemIds }).from(items).where(and(eq(items.sourceKind, "native"), eq(items.nativeKind, "series"), sql`${items.removedAt} is null`, sql`lower(${items.title}) = lower(${title})`));
  const [first] = await db.select({ subjobId: placements.subjobId }).from(placements).where(and(eq(placements.itemId, ids[0]!))).orderBy(sql`${placements.isPrimary} desc`).limit(1);
  if (existing) {
    if (JSON.stringify(existing.childItemIds) === JSON.stringify(ids)) return `course "${title}": already up to date`;
    if (apply) { await db.update(items).set({ childItemIds: ids }).where(eq(items.id, existing.id)); await audit(existing.id, { course: title, parts: ids }); }
    return `course "${title}": parts set to ${ids.length}`;
  }
  if (!apply) return `course "${title}": would be made with ${ids.length} parts${first ? "" : " (its first part is on no sub-job, so the course would not be placed)"}`;
  // Made in a staff member's name, as one made on the Staff pages would be.
  const [staff] = await db.select({ id: users.id }).from(users).where(eq(users.role, "staff")).limit(1);
  if (!staff) return `course "${title}": not made, as there is no staff account to make it under`;
  const { createNativeItem } = await import("../api/routes/native.js");
  const { id } = await createNativeItem({ kind: "series", title, description, childItemIds: ids, status: "published", authorUserId: staff.id, by: BY });
  if (first) await db.insert(placements).values({ itemId: id, subjobId: first.subjobId, isPrimary: true, source: "staff" }).onConflictDoNothing();
  await audit(id, { course: title, parts: ids });
  return `course "${title}": made (${id}) with ${ids.length} parts`;
}

async function main() {
  const rows = parseCsv(readFileSync(file!, "utf8"));
  const head = rows.shift()?.map((h) => h.trim().toLowerCase()) ?? [];
  const col = (n: string) => head.indexOf(n);
  if (col("ref") < 0 || col("action") < 0) throw new Error('The list needs a header row with at least "ref" and "action"');
  const list: Row[] = rows.map((r, i) => ({ line: i + 2, ref: (r[col("ref")] ?? "").trim(), action: (r[col("action")] ?? "").trim().toLowerCase(), value: col("value") >= 0 ? (r[col("value")] ?? "").trim() : "", note: col("note") >= 0 ? (r[col("note")] ?? "").trim() : "" }));
  const problems: string[] = []; const done: string[] = []; let unchanged = 0;
  const courses = new Map<string, { parts: { id: string; title: string }[]; description: string | null }>();
  for (const r of list) {
    if (!ACTIONS.includes(r.action)) { problems.push(`line ${r.line}: unknown action "${r.action}"`); continue; }
    const it = await resolve(r.ref);
    if (typeof it === "string") { problems.push(`line ${r.line}: ${it}`); continue; }
    const say = (what: string) => done.push(`line ${r.line}: ${it.title}: ${what}`);
    let changed = false;
    if (r.action === "archive" || r.action === "move") {
      const key = r.value || (r.action === "archive" ? "archive.past" : "");
      const sid = key ? await subjobId(key) : null;
      if (!sid) { problems.push(`line ${r.line}: no sub-job "${key}"`); continue; }
      changed = await placeOnly(it.id, sid); if (changed) say(`${r.action} to ${key}`);
    } else if (r.action === "dated") {
      changed = await setMeta(it.id, { reviewStatus: "dated", datedLabel: r.value || "Dated", hidden: false }); if (changed) say(`dated "${r.value || "Dated"}"`);
    } else if (r.action === "review") {
      changed = await setMeta(it.id, { reviewStatus: "pending", ...(r.note || r.value ? { staffNote: r.note || r.value } : {}) }); if (changed) say("marked for review");
    } else if (r.action === "keep") {
      changed = await setMeta(it.id, { reviewStatus: "keep", hidden: false }); if (changed) say("kept");
    } else if (r.action === "hide") {
      changed = await setMeta(it.id, { reviewStatus: "hidden", hidden: true }); if (changed) say("hidden");
    } else if (r.action === "course") {
      if (!r.value) { problems.push(`line ${r.line}: a course row needs the course title in value`); continue; }
      const c = courses.get(r.value) ?? { parts: [], description: null };
      c.parts.push(it); if (!c.description && r.note) c.description = r.note; courses.set(r.value, c);
      continue;
    }
    if (changed) await audit(it.id, { action: r.action, value: r.value, note: r.note }); else unchanged++;
  }
  for (const [title, c] of courses) done.push(await buildCourse(title, c.parts, c.description));
  console.log(`${apply ? "Applied" : "Would apply (dry run; add --apply)"}: ${done.length} change(s), ${unchanged} already as listed.`);
  for (const d of done) console.log(`  ${d}`);
  if (problems.length) { console.log(`\n${problems.length} row(s) skipped:`); for (const p of problems) console.log(`  ${p}`); }
}

try {
  if (toProduction) { const { migrateWisdom } = await import("./migrate.js"); await migrateWisdom(); }
  await main();
} finally { await closeDb(); }
