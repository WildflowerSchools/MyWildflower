// Startup Journey milestones written to Field Guide (a stand-in Field Guide here; nothing leaves the machine): which
// milestones write what, finding the school from the person's menu, the stage and date sent for the person who
// completed it, and waiting and trying again when Field Guide can't be reached.
// Reuses the stub users, schools and workflows of support.test.ts, calendar.test.ts and menu.test.ts (run those first):
// tl1@school.org has the journey "ssj-c" at Clover.
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-journey.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";

const j = await import("../plan/journey");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform();
const [u] = await asSystem((q) => q<{ id: string }>("SELECT id FROM users WHERE email = 'tl1@school.org'"));
const tl = { userId: u.id, email: "tl1@school.org" };
const FG_SCHOOL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
await asSystem(async (q) => {
  await q("DELETE FROM journey_fact_writes");
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-c'", [FG_SCHOOL]);
  await q("DELETE FROM board_boards WHERE school_name = 'Clover'");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Clover board', 'Clover', 'tl1@school.org', $1) RETURNING id", [FG_SCHOOL]);
  await q(`INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active')
    ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'`, [b.id]);
});

let mode: "ok" | "down" = "ok";
const sent: Array<{ method: string; path: string; body: any; actingFor: string | null }> = [];
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const path = url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "");
  const body = init?.body ? JSON.parse(init.body) : null;
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (mode === "down") throw new TypeError("fetch failed");
  sent.push({ method: init?.method, path, body, actingFor: init?.headers?.["x-acting-for"] ?? null });
  if (path === `/schools/${FG_SCHOOL}/facts`) return json({ changed: Object.keys(body.facts), facts: [] });
  if (path === `/schools/${FG_SCHOOL}/facts/settle`) return json({ settled: body.keys ?? ["capacity", "program"], unchanged: [], facts: [] });
  if (path === `/schools/${FG_SCHOOL}/stage`) return json({ moved: true, stage: body.stage, status: "emerging" });
  return json({ error: `unexpected ${path}`, code: "unexpected" }, 500);
}) as any);

await check("knows which milestones write to Field Guide", () => {
  assert.deepEqual(j.milestoneWrites("Complete Visioning Advice Process"), { stage: "planning", dateFact: "visioningAdviceCompletedOn" });
  assert.deepEqual(j.milestoneWrites("Complete Planning Advice Process"), { dateFact: "planningAdviceCompletedOn", settleWorking: true });
  assert.deepEqual(j.milestoneWrites("Sign Wildflower Network Membership Agreement"), { stage: "startup" });
  assert.deepEqual(j.milestoneWrites("Open a bank account"), { profileSection: "startup" });
  assert.equal(j.milestoneWrites("Learn about the Wildflower school model"), null);
});

await check("a guide or a matching board name cannot authorize a school write", async () => {
  await j.milestoneCompleted({ ...tl, workflowKey: "ssj-c", title: "Complete Visioning Advice Process" });
  assert.equal(sent.length, 0);
  await asSystem(async q => {
    const [r] = await q("INSERT INTO mywildflower.school_relationships (person_id, school_id) VALUES (7001, 8003) RETURNING id");
    await q("INSERT INTO mywildflower.taggings(tag_id, taggable_type, taggable_id, context) VALUES (1,'SchoolRelationship',$1,'roles')", [r.id]);
  });
});

await check("the visioning advice process: the date, decided, then the stage, for the person who completed it", async () => {
  await j.milestoneCompleted({ ...tl, workflowKey: "ssj-c", title: "Complete Visioning Advice Process", completedOn: "2026-12-14" });
  assert.deepEqual(sent.map((s) => [s.method, s.path.replace(FG_SCHOOL, "S")]), [
    ["PUT", "/schools/S/facts"], ["POST", "/schools/S/facts/settle"], ["POST", "/schools/S/stage"],
  ]);
  assert.deepEqual(sent[0].body.facts, { visioningAdviceCompletedOn: "2026-12-14" });
  assert.equal(sent[0].body.source, "Startup Journey: Complete Visioning Advice Process");
  assert.deepEqual(sent[1].body, { status: "decided", keys: ["visioningAdviceCompletedOn"], source: "Startup Journey: Complete Visioning Advice Process", effectiveFrom: "2026-12-14" });
  assert.equal(sent[2].body.stage, "planning");
  assert.match(sent[2].body.requestKey, /^mw-journey-/);
  assert.ok(sent.every((s) => s.actingFor === "tl1@school.org"));
  const [row] = await asSystem((q) => q<{ written_at: unknown }>("SELECT written_at FROM journey_fact_writes WHERE milestone = 'Complete Visioning Advice Process'"));
  assert.ok(row.written_at);
});

await check("completing it again sends nothing more", async () => {
  const before = sent.length;
  await j.milestoneCompleted({ ...tl, workflowKey: "ssj-c", title: "Complete Visioning Advice Process" });
  assert.equal(sent.length, before);
});

await check("the planning advice process marks the working facts decided; it waits while Field Guide is down", async () => {
  mode = "down";
  await j.milestoneCompleted({ ...tl, workflowKey: "ssj-c", title: "Complete Planning Advice Process", completedOn: "2027-03-02" });
  const [row] = await asSystem((q) => q<{ written_at: unknown; last_error: string }>("SELECT written_at, last_error FROM journey_fact_writes WHERE milestone = 'Complete Planning Advice Process'"));
  assert.equal(row.written_at, null);
  assert.match(row.last_error, /could not be reached/);
  mode = "ok";
  const before = sent.length;
  assert.equal(await j.sendMilestones(), 1);
  const calls = sent.slice(before);
  assert.deepEqual(calls.map((s) => s.method), ["PUT", "POST", "POST"]);
  assert.equal(calls[2].body.keys, undefined, "every working fact");
  assert.match(calls[2].body.note, /Complete Planning Advice Process/);
});

await check("a journey that isn't the person's own, or a milestone that writes nothing, is left alone", async () => {
  const before = sent.length;
  await j.milestoneCompleted({ ...tl, workflowKey: "someone-elses", title: "Sign Wildflower Network Membership Agreement" });
  await j.milestoneCompleted({ ...tl, workflowKey: "ssj-c", title: "Open a bank account" });
  assert.equal(sent.length, before);
});

await asSystem(async q => {
  await q("DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id IN (SELECT id FROM mywildflower.school_relationships WHERE school_id=8003 AND person_id=7001)");
  await q("DELETE FROM mywildflower.school_relationships WHERE school_id=8003 AND person_id=7001");
  await q("UPDATE mywildflower.schools SET fg_school_id = NULL WHERE external_identifier = 'sup-c'");
});
console.log(`${n} checks passed`);
process.exit(0);
