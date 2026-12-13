// The school profile's answers kept as school facts in Field Guide (a stand-in here; nothing leaves the machine):
// reading Field Guide's values over MyWildflower's copy, saving every answer as a working fact, marking them decided,
// and saving here only when Field Guide refuses or can't be reached.
// Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-facts.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";

const facts = await import("../plan/facts");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org");
const FG_SCHOOL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
await asSystem(async (q) => {
  await q("DELETE FROM plan_exercises WHERE school_key = 'sup-a'");
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Facts test board', 'Acorn', 'tl1@school.org', $1) RETURNING id", [FG_SCHOOL]);
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active') ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'", [b.id]);
});

// A small Field Guide: one working and one in-force value per fact.
const store = new Map<string, { inForce: any; working: any }>();
let mode: "ok" | "down" | "refuse" = "ok";
const sent: Array<{ method: string; path: string; body: any; actingFor: string | null }> = [];
const list = () => [...store.entries()].map(([key, f]) => ({ key, inForce: f.inForce, working: f.working }));
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const path = url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "");
  const body = init?.body ? JSON.parse(init.body) : null;
  sent.push({ method: init?.method, path, body, actingFor: init?.headers?.["x-acting-for"] ?? null });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (mode === "down") throw new TypeError("fetch failed");
  if (mode === "refuse" && init?.method !== "GET") return json({ error: "not a teacher leader", code: "not_at_school" }, 403);
  if (path === `/schools/${FG_SCHOOL}/facts` && init?.method === "GET") return json({ facts: list() });
  if (path === `/schools/${FG_SCHOOL}/facts` && init?.method === "PUT") {
    for (const [key, value] of Object.entries(body.facts)) {
      const f = store.get(key) ?? { inForce: null, working: null };
      if (JSON.stringify(value) === JSON.stringify(f.inForce?.value ?? null)) f.working = null; else f.working = { value };
      store.set(key, f);
    }
    return json({ changed: [], facts: list() });
  }
  if (path === `/schools/${FG_SCHOOL}/facts/settle`) {
    const settled: string[] = [];
    for (const [key, f] of store) if (f.working) { f.inForce = { value: f.working.value, status: "decided", effectiveFrom: "2026-12-13" }; f.working = null; settled.push(key); }
    return json({ settled, unchanged: [], facts: list() });
  }
  return json({ error: `unexpected ${path}`, code: "unexpected" }, 500);
}) as any);

await check("with nothing in Field Guide yet, shows the answers kept here", async () => {
  const r = await facts.profile(tl, "sup-a");
  assert.deepEqual(r.fieldGuide, { connected: true, linked: true, saved: false, facts: {}, toDecide: 0, message: null });
});

await check("saves every answer to Field Guide as the teacher leader, a cleared one as empty", async () => {
  const r = await facts.saveProfile(tl, "sup-a", { answers: { capacity: 24, kind: "Independent" } });
  const put = sent.filter((s) => s.method === "PUT").at(-1)!;
  assert.equal(put.actingFor, "tl1@school.org");
  assert.equal(put.body.source, "MyWildflower School profile");
  assert.equal(put.body.facts.capacity, 24);
  assert.equal(put.body.facts.tuitionFull, null, "an unanswered question is sent as empty");
  assert.equal(r.fieldGuide.saved, true);
  assert.equal(r.fieldGuide.toDecide, 2);
  assert.deepEqual(r.fieldGuide.facts.capacity, { status: "working", changed: false, decidedOn: null });
});

await check("marks the answers decided, then a change shows as changed beside the decided value", async () => {
  const d = await facts.decideProfile(tl, "sup-a", { note: "Planning Advice Process" });
  assert.equal(d.settled, 2);
  assert.equal(sent.at(-1)!.body.note, "Planning Advice Process");
  assert.deepEqual(d.fieldGuide.facts.capacity, { status: "decided", changed: false, decidedOn: "2026-12-13" });
  const r = await facts.saveProfile(tl, "sup-a", { answers: { capacity: 30, kind: "Independent" } });
  assert.equal(r.answers.capacity, 30);
  assert.deepEqual(r.fieldGuide.facts.capacity, { status: "working", changed: true, decidedOn: "2026-12-13" });
  assert.equal(r.fieldGuide.toDecide, 1);
});

await check("Field Guide's value wins over the copy here", async () => {
  store.get("capacity")!.working = { value: 32 };
  const r = await facts.profile(tl, "sup-a");
  assert.equal(r.answers.capacity, 32);
  assert.ok(r.preview, "the first-year preview uses Field Guide's answers");
});

await check("saves here only, and says why, when Field Guide refuses or is down", async () => {
  mode = "refuse";
  const refused = await facts.saveProfile(tl, "sup-a", { answers: { capacity: 26 } });
  assert.equal(refused.answers.capacity, 26);
  assert.equal(refused.fieldGuide.saved, false);
  assert.match(refused.fieldGuide.message!, /only from its teacher leaders/);
  await rejects(facts.decideProfile(tl, "sup-a", {}), /Only the school's teacher leaders/, 403);
  mode = "down";
  assert.match((await facts.saveProfile(tl, "sup-a", { answers: { capacity: 27 } })).fieldGuide.message!, /couldn't be reached/);
  assert.match((await facts.profile(tl, "sup-a")).fieldGuide.message!, /couldn't be reached/);
  const [row] = await asSystem((q) => q<{ answers: any }>("SELECT answers FROM plan_exercises WHERE school_key = 'sup-a'"));
  assert.equal(row.answers.capacity, 27);
  mode = "ok";
});

await check("without the Field Guide connection, the profile works on its own", async () => {
  const url = process.env.FIELD_GUIDE_API_URL; delete process.env.FIELD_GUIDE_API_URL;
  const r = await facts.saveProfile(tl, "sup-a", { answers: { capacity: 28 } });
  assert.deepEqual(r.fieldGuide, { connected: false, linked: false, saved: false, facts: {}, toDecide: 0, message: null });
  await rejects(facts.decideProfile(tl, "sup-a", {}), /isn't linked/, 409);
  process.env.FIELD_GUIDE_API_URL = url;
});

await asSystem((q) => q("DELETE FROM board_boards WHERE name = 'Facts test board'"));
console.log(`${n} passed`);
process.exit(0);
