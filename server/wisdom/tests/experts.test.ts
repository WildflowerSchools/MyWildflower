// The Experts tab on a scratch database (never the app's): people from a stand-in network directory,
// placed on topics by what they wrote, answered and look after, and by what they name themselves.
//   DATABASE_URL=... npx tsx server/wisdom/tests/experts.test.ts
import express from "express";
import { mountLibrary } from "../mount";
import { getPool } from "../db/index";
import { answerersIn, expertsForItems, levelOf, scoreOf } from "../api/services/experts";

const ok = (c: unknown, m: string) => { console.log(c ? "PASS" : "FAIL", m); if (!c) process.exitCode = 1; };
const who: Record<string, { mwUserId: number; email: string; name: string; isAdmin: boolean; features: string[] }> = {
  tess: { mwUserId: 902, email: "tessa@x.org", name: "Tessa Expertson", isAdmin: false, features: ["library"] },
  sam: { mwUserId: 904, email: "sam.e@wildflowerschools.org", name: "Sam Staff", isAdmin: true, features: ["library"] },
  newt: { mwUserId: 905, email: "newt@x.org", name: "Newt Newcomer", isAdmin: false, features: ["library"] },
};
const directory = [
  { id: 101, name: "Tessa Expertson", email: "tessa@x.org", kind: "tl" as const, roles: ["Teacher Leader"], school: "Cloud School", place: "Minneapolis, MN", image: null },
  { id: 102, name: "Sam Staff", email: "sam.e@wildflowerschools.org", kind: "staff" as const, roles: ["Foundation Partner"], school: null, place: null, image: null },
  { id: 103, name: "Quiet Person", email: "q@x.org", kind: "tl" as const, roles: ["Teacher Leader"], school: null, place: null, image: null },
];

// Pure pieces first.
ok(answerersIn('<section class="answer"><h3>Answer from Sam Staff</h3><p>x</p></section><section class="answer"><h3>Answer from O&#39;Neil Ann</h3></section><h3>Answer</h3>').join("|") === "Sam Staff|O'Neil Ann", "answerers read from answer headings");
ok(levelOf(0) === 0 && levelOf(scoreOf({ docs: 0, answers: 0, stewarded: 0, claim: "done" })) === 1 && levelOf(scoreOf({ docs: 3, answers: 0, stewarded: 0, claim: null })) === 3 && levelOf(30) === 4, "levels from scores");

const app = express();
ok(await mountLibrary(app, { identify: async (req) => who[String(req.get("x-who"))] ?? null, listPeople: async () => directory }), "mounts");
const db = getPool();
await db.query("delete from wisdom.expertise_claims; delete from wisdom.placements; delete from wisdom.items where source_id between 880000 and 889999");
const [{ id: subjob, key: subKey, job_key: jobKey }] = (await db.query("select s.id, s.key, j.key job_key from wisdom.subjobs s join wisdom.jobs j on j.id = s.job_id where not j.hidden and not j.staff_only and j.key <> 'archive' order by s.key limit 1")).rows;
const item = async (sourceId: number, kind: string, title: string, author: string | null, body = "") => {
  const [{ id }] = (await db.query(`insert into wisdom.items (source_kind, source_id, title, url, author_name, body_html, language) values ($1, $2, $3, 'https://example.org', $4, $5, 'en') returning id`, [kind, sourceId, title, author, body])).rows;
  await db.query("insert into wisdom.placements (item_id, subjob_id, is_primary) values ($1, $2, true)", [id, subjob]);
  return id as string;
};
await item(880001, "post", "Budget one", "Tessa Expertson");
await item(880002, "post", "Budget two", "tessa  expertson");
const q = await item(880003, "question", "How do I budget?", null, "<h3>Answer from Sam Staff</h3><p>Like this.</p>");
const stewarded = await item(880004, "post", "Old guide", "Someone Gone");

const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/library-api`;
const call = async (method: string, p: string, as?: string, body?: unknown) => {
  const r = await fetch(base + p, { method, headers: { ...(as ? { "x-who": as } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return [r.status, await r.json().catch(() => null)] as const;
};

// Sam must have a Library user row before stewarding.
await call("GET", "/me", "sam");
const [{ id: samUser }] = (await db.query("select id from wisdom.users where email = 'sam.e@wildflowerschools.org'")).rows;
await db.query("insert into wisdom.item_meta (item_id, steward_user_id) values ($1, $2) on conflict (item_id) do update set steward_user_id = $2", [stewarded, samUser]);

ok((await call("GET", "/experts"))[0] === 404, "signed out: 404");
let [s, b] = await call("GET", "/experts", "tess");
ok(s === 200 && b.jobs.length > 0 && b.levels.length === 4, "map: jobs and levels");
const tess = b.people.find((p: any) => p.key === "p101");
ok(tess && tess.kind === "tl" && tess.totals.docs === 2, "Tess: two resources written (name matched loosely)");
ok(tess.topics.find((t: any) => t.key === subKey)?.docs === 2 && tess.topics.find((t: any) => t.key === jobKey)?.docs === 2, "Tess: counted on the sub-job and its job");
ok(b.me.key === "p101", "the reader is recognised on the map");
const sam = b.people.find((p: any) => p.key === "p102");
ok(sam && sam.kind === "staff" && sam.totals.answers === 1 && sam.totals.stewarded === 1, "Sam: one answer, one resource looked after");
ok(!b.people.some((p: any) => p.key === "p103"), "someone with nothing to show is not on the map");
ok(!b.jobs.some((j: any) => j.key === "archive"), "the Archive is not a topic");

// Self-nomination: a reader not in the directory still shows, under their name.
ok((await call("PUT", `/experts/claims/${subKey}`, "newt", { level: "maybe" }))[0] === 400, "claim: bad level refused");
ok((await call("PUT", "/experts/claims/no.such.topic", "newt", { level: "done" }))[0] === 404, "claim: unknown topic refused");
ok((await call("PUT", `/experts/claims/${subKey}`, "newt", { level: "teach", note: "Ask me about cash flow" }))[0] === 200, "claim saved");
[s, b] = await call("GET", "/experts", "newt");
const newt = b.people.find((p: any) => p.name === "Newt Newcomer");
ok(newt && newt.key.startsWith("u") && b.me.key === newt.key && b.me.claims[0].level === "teach", "newcomer on the map from their claim");
const nt = newt.topics.find((t: any) => t.key === subKey);
ok(nt.claim === "teach" && nt.note === "Ask me about cash flow" && nt.level === 2 && newt.topics.find((t: any) => t.key === jobKey)?.claim === "teach", "claim: level and note on the sub-job, counted for the job");
ok((await call("PUT", `/experts/claims/${jobKey}`, "tess", { level: "done" }))[0] === 200, "Tess names the whole job");
[s, b] = await call("GET", "/experts", "tess");
ok(b.people.find((p: any) => p.key === "p101").totals.claims === 1, "Tess: one topic named");

// People beside an answer on the Questions tab: who knows the topics the resources sit in.
const budgetOne = (await db.query("select id from wisdom.items where source_id = 880001")).rows[0].id;
const beside = await expertsForItems([budgetOne]);
ok(beside[0]?.key === "p101" && beside.some((p) => p.key === "p102") && beside[0].topics.some((t) => t.key === subKey), "Questions: experts for an answer's resources, strongest first, with their topics");
ok((await expertsForItems([])).length === 0, "Questions: no resources, no experts");

// One person's page.
[s, b] = await call("GET", "/experts/people/p102", "tess");
ok(s === 200 && b.answers.length === 1 && b.answers[0].id === q && b.stewarded[0].title === "Old guide", "person page lists what is behind each count");
ok((await call("GET", "/experts/people/p999", "tess"))[0] === 404, "unknown person: 404");

ok((await call("DELETE", `/experts/claims/${subKey}`, "newt"))[0] === 200, "claim dropped");
[s, b] = await call("GET", "/experts", "newt");
ok(!b.people.some((p: any) => p.name === "Newt Newcomer") && b.me.key === null && b.me.claims.length === 0, "newcomer gone after dropping their only topic");

// The connector tool.
let mod: any = null;
const app2 = express();
await mountLibrary(app2, { identify: async () => null, listPeople: async () => directory, connector: { register: (m) => { mod = m; }, base: "https://mw.example", identifyById: async (id) => Object.values(who).find((p) => p.mwUserId === id) ?? null } });
const tool = async (args: unknown) => {
  const t = new Map<string, any>();
  mod.register({ registerTool: (n: string, _c: any, h: any) => t.set(n, h) }, { subjectFor: async () => "902" });
  return t.get("find_experts")(args, {});
};
const [{ name: jobName }] = (await db.query("select name from wisdom.jobs where key = $1", [jobKey])).rows;
let r = await tool({ topic: jobName.toLowerCase() });
ok(!r.isError && r.content[0].text.includes("Tessa Expertson") && r.content[0].text.includes("https://mw.example/library/experts?person=p101"), "connector: find_experts by topic");
r = await tool({ topic: "zzz no such topic" });
ok(r.isError, "connector: unknown topic explained");
r = await tool({ name: "sam", who: "staff" });
ok(!r.isError && r.content[0].text.includes("Sam Staff") && !r.content[0].text.includes("Tessa Expertson"), "connector: find_experts by name and who");

srv.close(); await db.end();
