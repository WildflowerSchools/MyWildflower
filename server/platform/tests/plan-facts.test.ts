// Local and published planning revisions. Run after support, calendar and menu
// in an isolated PostgreSQL test database. Field Guide is simulated in memory.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asSystem, asUser, migratePlatform } from "../db";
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
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [FG_SCHOOL]);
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

const { planRouter } = await import("../plan/routes");
const other = P("other@example.org");
const staff = P("staff.member@wildflowerschools.org");
function route(method: string, path: string, body: any = {}, expected = 200, who = tl): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = { method, url: path, query: { school: "sup-a" }, body,
      isAuthenticated: () => true, user: { dbUserId: who.userId, claims: { email: who.email } } };
    let status = 0;
    const res = { status(s: number) { status = s; return this; }, json(data: any) {
      if (status !== expected) reject(new Error(method + " " + path + " expected " + expected + " got " + status + ": " + data.message));
      else resolve(JSON.parse(JSON.stringify(data)));
    }};
    planRouter(req as any, res as any, reject);
  });
}
const get = () => route("GET", "/vision");
const draft = (r: any, changes = {}) => ({ vision: { ...r.vision, ...changes }, sourceToken: r.sourceToken, expectedUpdatedAt: r.updatedAt });
const review = async (body: any) => {
  const seen = sent.length;
  const r = await route("POST", "/vision/preview", body);
  assert.equal(sent.length, seen, "no remote calls for previews");
  return { ...body, reviewToken: r.reviewToken, confirm: true };
};
const writes = () => sent.filter(r => r.method !== "GET");
const main = (body: any) => route("PUT", "/vision", body);
let plan: any;

await check("legacy patch stays local, explicit clear and independent stale patches preserve unrelated answers", async () => {
  const a = await facts.saveProfile(tl, "sup-a", { expectedUpdatedAt: null, answers: { capacity: 12, bankName: "Test bank", dayHours: "Morning" } });
  await facts.saveProfile(tl, "sup-a", { expectedUpdatedAt: a.updatedAt, answers: { bankName: null } });
  const b = await facts.saveProfile(tl, "sup-a", { expectedUpdatedAt: null, previous: { dayHours: "Morning" }, answers: { dayHours: "Afternoon" } });
  assert.equal(b.answers.capacity, 12);
  assert.equal(b.answers.bankName, undefined);
  await rejects(facts.saveProfile(tl, "sup-a", { expectedUpdatedAt: null, previous: { dayHours: "Morning" }, answers: { dayHours: "Stale" } }), /changed/, 409);
  assert.equal(writes().length, 0);
});

await check("preview has no writes and altered inputs cannot reuse a reviewed submission", async () => {
  store.set("bankName", { inForce: { value: "Old", status: "decided" }, working: null });
  store.set("opsHandbookUrl", { inForce: { value: "https://example.org/handbook", status: "ratified" }, working: null });
  const r = await get();
  assert.equal(r.stage, "open");
  assert.equal(r.hasMain, false);
  const body = draft(r);
  const submit = await review(body);
  assert.equal(r.reviewToken, submit.reviewToken, "an unchanged first plan can be confirmed directly from GET");
  await route("PUT", "/vision", body, 400);
  await route("PUT", "/vision", { ...submit, vision: { ...submit.vision, salaryTL1: 1234 } }, 409);
  await route("POST", "/vision/preview", { ...body, sourceToken: "fake" }, 409);
  assert.equal(writes().length, 0);
  plan = await main(submit);
  assert.equal(plan.hasMain, true);
  assert.equal(plan.canPublish, true);
  assert.equal(plan.fieldGuide.available, true);
  assert.deepEqual(plan.fieldGuide.pending, []);
  const put = writes().at(-1)!;
  assert.equal(put.actingFor, tl.email);
  assert.equal(put.body.facts.bankName, null);
  assert.equal(put.body.facts.capacity, 12);
  for (const key of ["programDetails", "vision", "opsHandbookUrl", "bankOpenedOn"]) assert.ok(!Object.hasOwn(put.body.facts, key));
  await route("PUT", "/vision", submit, 409);
  assert.equal(writes().length, 1);
});

await check("a stale field is isolated while unrelated reviewed changes publish", async () => {
  const submit = await review(draft(plan, { salaryTL1: 49000, salaryAssistant: 28000 }));
  store.get("salaryTL1")!.working = { value: 47000 };
  const r = await main(submit);
  assert.deepEqual(r.fieldGuide.conflicts, ["salaryTL1"]);
  assert.deepEqual(r.fieldGuide.pending, ["salaryTL1"]);
  assert.deepEqual(writes().at(-1)!.body.facts, { salaryAssistant: 28000 });
  plan = await get();
  assert.equal(plan.vision.salaryTL1, 49000);
  assert.deepEqual(plan.changes.map((v: any) => [v.key, v.before, v.after]), [["salaryTL1", 47000, 49000]]);
  plan = await main(await review(draft(plan)));
  assert.deepEqual(plan.fieldGuide.pending, []);
});

await check("Planning Advice settles every working fact, with no replay of a delayed publication", async () => {
  const submit = await review(draft(plan, { salaryTL1: 52000 }));
  store.set("otherWorkingFact", { working: { value: "unrelated" }, inForce: null });
  const r = await get();
  const done = await route("POST", "/exercises/decide", { confirm: true, sourceToken: r.sourceToken });
  assert.equal(done.settled, r.fieldGuide.toDecide);
  assert.equal(store.get("otherWorkingFact")!.inForce.status, "decided");
  assert.equal(store.get("opsHandbookUrl")!.inForce.status, "ratified");
  const before = writes().length;
  const late = await main(submit);
  assert.deepEqual(late.fieldGuide.conflicts, ["salaryTL1"]);
  assert.equal(writes().length, before);
  assert.equal(store.get("salaryTL1")!.working, null);
});

await check("failure, reconnection and an explicit retry preserve a local worksheet", async () => {
  mode = "down";
  const r = await get();
  const rooms = structuredClone(r.vision.rooms);
  rooms[0].days[4] = 0.5;
  const local = await main(await review(draft(r, { rooms })));
  assert.equal(local.fieldGuide.available, false);
  assert.ok(local.fieldGuide.pending.includes("salaryTL1"));
  mode = "refuse";
  const refused = await main(await review(draft(await get())));
  assert.equal(refused.fieldGuide.saved, false);
  mode = "ok";
  plan = await main(await review(draft(await get())));
  assert.equal(plan.vision.rooms[0].days[4], 0.5);
  assert.deepEqual(plan.fieldGuide.pending, []);
  assert.equal(store.get("salaryTL1")!.working.value, 52000);
  const before = writes().length;
  await main(await review(draft(plan)));
  assert.equal(writes().length, before);
});

await check("an unrelated outside correction is visible and survives a later local change", async () => {
  store.set("dayHours", { working: { value: "Revised hours" }, inForce: null });
  const r = await get();
  assert.ok(r.fieldGuide.conflicts.includes("dayHours"));
  const submit = await review(draft(r, { salaryAssistant: 28500 }));
  await main(submit);
  assert.deepEqual(writes().at(-1)!.body.facts, { salaryAssistant: 28500 });
  assert.equal(store.get("dayHours")!.working.value, "Revised hours");
});

await check("a revoked role or ambiguous link blocks sending a reviewed plan", async () => {
  const submit = await review(draft(await get(), { salaryAssistant: 29500 }));
  const count = sent.length;
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date = current_date - 1 WHERE person_id=7001 AND school_id=8001"));
  try {
    await route("PUT", "/vision", submit, 403);
  } finally {
    await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date = NULL WHERE person_id=7001 AND school_id=8001"));
  }
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-b'", [FG_SCHOOL]));
  try {
    await route("PUT", "/vision", submit, 409);
    assert.equal((await get()).fieldGuide.linked, false);
  } finally {
    await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id = NULL WHERE external_identifier = 'sup-b'"));
  }
  assert.equal(sent.length, count);
});

await check("concurrent main plans cannot both replace the same review", async () => {
  const r = await get();
  const proposals = [29000, 31000];
  const bodies = await Promise.all(proposals.map(salaryAssistant => review(draft(r, { salaryAssistant }))));
  const prior = writes().length;
  const outcomes = await Promise.allSettled(bodies.map(main));
  assert.equal(outcomes.filter(x => x.status === "fulfilled").length, 1);
  const error = outcomes.find(x => x.status === "rejected");
  assert.match(String(error?.reason), /got 409/);
  assert.equal(writes().length, prior + 1);
  assert.equal((await get()).vision.salaryAssistant, store.get("salaryAssistant")!.working.value);
});

await check("only a current chair or treasurer can read this board's detail and neither can publish", async () => {
  const board = await asSystem(async q => {
    const [b] = await q("INSERT INTO board_boards(name, school_name, creator_email, fg_school_id) VALUES ('Review board','Test school','reviewer@example.org',gen_random_uuid()) RETURNING id");
    await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [b.id]);
    await q("INSERT INTO board_members(board_id,email,kind,access,status,officer) VALUES ($1,$2,'director','view','active','chair')", [b.id, other.email]);
    return b.id;
  });
  try {
    for (const officer of ["chair", "treasurer"]) {
      await asSystem(q => q("UPDATE board_members SET officer = $2 WHERE board_id = $1 AND email = $3", [board, officer, other.email]));
      const r = await route("GET", "/vision", {}, 200, other);
      assert.equal(r.canPublish, false);
      assert.ok(r.vision.salaryAssistant > 0);
      await route("PUT", "/vision", { ...draft(r), confirm: true, reviewToken: r.reviewToken }, 403, other);
    }
    await asSystem(q => q("UPDATE board_members SET term_end = current_date - 1 WHERE board_id = $1", [board]));
    await route("GET", "/vision", {}, 403, other);
  } finally {
    await asSystem(async q => {
      await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [FG_SCHOOL]);
      await q("DELETE FROM board_boards WHERE id = $1", [board]);
    });
  }
});

await check("the migration can run twice over the saved plan and its prior revisions", async () => {
  const sql = readFileSync(new URL("../sql/054_plan_revisions.sql", import.meta.url), "utf8");
  const before = await get(), history = await route("GET", "/vision/history");
  await asSystem(async q => { await q(sql); await q(sql); });
  const current = await get();
  assert.deepEqual(current.answers, before.answers);
  assert.equal(current.updatedAt, before.updatedAt);
  assert.deepEqual(await route("GET", "/vision/history"), history);
});

await check("history and writes require current school access, no support or board-name fallback", async () => {
  const h = await route("GET", "/vision/history");
  assert.ok(h.length);
  const old = await route("GET", "/vision/history/" + h.at(-1).id);
  assert.equal(old.answers.capacity, 12);
  for (const user of [other, staff]) {
    await route("GET", "/vision", {}, 403, user);
    await route("GET", "/vision/history/" + h[0].id, {}, 403, user);
    const rows = await asUser(user.userId, q => q("SELECT 1 FROM plan_exercise_history WHERE school_key = 'sup-a'"));
    assert.equal(rows.length, 0);
  }
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id = NULL WHERE external_identifier = 'sup-a'"));
  const count = sent.length;
  const local = await get();
  assert.equal(local.fieldGuide.linked, false);
  const r = await main(await review(draft(local, { salaryTL1: 51000 })));
  assert.ok(r.fieldGuide.pending.includes("salaryTL1"));
  assert.equal(sent.length, count);
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [FG_SCHOOL]));
});
console.log(n + " passed");
process.exit(0);
