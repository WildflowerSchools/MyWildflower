// The shared left menu: the person's schools (own, guided, boards they sit on), each school's stage, and
// boards matched to schools so "Board" opens that school's board. Reuses support.test.ts's stub
// MyWildflower users and schools and calendar.test.ts's stub workflows.
// Run: DATABASE_URL=... npx tsx server/platform/tests/menu.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { menuFor, isSelected } from "../menu/service";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform();
await asSystem(async (q) => {
  await q("CREATE TABLE IF NOT EXISTS mywildflower.tags (id integer PRIMARY KEY, name text)");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.taggings (id serial PRIMARY KEY, tag_id integer, taggable_type text, taggable_id integer, context text)");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.ssj_teams (id integer PRIMARY KEY, workflow_id integer, ops_guide_id integer, regional_growth_lead_id integer, deleted_at timestamptz)");
  await q("INSERT INTO mywildflower.tags VALUES (1, 'Teacher Leader') ON CONFLICT DO NOTHING");
  await q("DELETE FROM mywildflower.taggings WHERE taggable_type = 'SchoolRelationship'");
  await q(`INSERT INTO mywildflower.taggings (tag_id, taggable_type, taggable_id, context)
           SELECT 1, 'SchoolRelationship', id, 'roles' FROM mywildflower.school_relationships WHERE person_id = 7001 AND school_id = 8001`);
  // A startup school that tl1 guides.
  await q("INSERT INTO mywildflower.schools (id, external_identifier, name, workflow_id) VALUES (8003, 'sup-c', 'Clover', 5003) ON CONFLICT (id) DO UPDATE SET workflow_id = 5003");
  await q("INSERT INTO mywildflower.workflow_definition_workflows VALUES (2, false) ON CONFLICT DO NOTHING");
  await q("INSERT INTO mywildflower.workflow_instance_workflows VALUES (5003, 'ssj-c', 2, NULL, NULL) ON CONFLICT DO NOTHING");
  await q("INSERT INTO mywildflower.ssj_teams VALUES (1, 5003, 7001, NULL, NULL) ON CONFLICT DO NOTHING");
  await q("DELETE FROM board_boards WHERE name IN ('Acorn Montessori board', 'Daisy board')");
  // A school's board is the board with its Field Guide id, whatever either is called.
  const [a] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Acorn Montessori board', 'Some other name', 'tl1@school.org', gen_random_uuid()) RETURNING id");
  await q("ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS fg_school_id uuid");
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE id = 8001", [a.id]);
  const [d] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Daisy board', 'Daisy', 'someone@else.org', gen_random_uuid()) RETURNING id");
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active'), ($2, 'tl1@school.org', 'director', 'view', 'active') ON CONFLICT DO NOTHING", [a.id, d.id]);
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const tl = U.find((u) => u.email === "tl1@school.org")!.id;
const other = U.find((u) => u.email === "other@example.org")!.id;

await check("own school first, with its board; then guided schools; then other boards", async () => {
  const m = await menuFor(tl);
  const names = m.schools.map((s) => `${s.relation}:${s.name}`);
  assert.equal(names[0], "teacher_leader:Acorn");
  assert.ok(names.includes("guide:Clover"));
  assert.ok(names.includes("board:Daisy"));
  const acorn = m.schools[0];
  assert.equal(acorn.stage, "open");
  assert.ok(acorn.boardId, "the Acorn board is matched to Acorn by name");
  const items = acorn.sections.flatMap((s) => s.items);
  assert.equal(items.find((i) => i.key === "planning")!.href, "/school/sup-a/profile");
  assert.equal(items.find((i) => i.key === "board")!.href, `/board/${acorn.boardId}`);
  assert.ok(items.find((i) => i.key === "checklist")!.href.startsWith("/school/sup-a/open-school/osc-a/checklist/"));
  const daisy = m.schools.find((s) => s.name === "Daisy")!;
  assert.equal(daisy.home, `/board/${daisy.boardId}`);
  const clover = m.schools.find((s) => s.name === "Clover")!;
  assert.equal(clover.stage, "startup");
  assert.ok(!clover.sections.some((s) => s.label === "Startup Journey"), "no journey section; the home page leads into it");
  const cloverHome = clover.sections.flatMap((s) => s.items).find((i) => i.key === "home")!;
  assert.ok(cloverHome.match.some((m) => m.endsWith("/ssj/")), "Home stays selected inside the journey");
  assert.ok(m.wildflower.some((i) => i.key === "your-schools"), "guides see Your Schools");
});

await check("someone else sees only their own school", async () => {
  const m = await menuFor(other);
  assert.deepEqual(m.schools.map((s) => s.name), ["Birch"]);
  assert.ok(!m.wildflower.some((i) => i.key === "your-schools"));
});

await check("selected item: exact or prefix", () => {
  assert.equal(isSelected({ key: "home", label: "Home", href: "/school/a", icon: "home", match: ["=/school/a"] }, "/school/a"), true);
  assert.equal(isSelected({ key: "home", label: "Home", href: "/school/a", icon: "home", match: ["=/school/a"] }, "/school/a/support"), false);
  assert.equal(isSelected({ key: "s", label: "S", href: "/school/a/support", icon: "", match: ["/school/a/support"] }, "/school/a/support/123"), true);
});

await asSystem((q) => q("DELETE FROM board_boards WHERE name IN ('Acorn Montessori board', 'Daisy board')"));
console.log(`\n${n} checks passed`);
process.exit(0);
