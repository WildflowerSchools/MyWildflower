// The Library sub-app on a scratch database (never the app's): migrations and seed into the "wisdom"
// schema twice over, the beta-switch gate, sign-in matching, and the read routes on a sample resource.
//   DATABASE_URL=... npx tsx server/wisdom/tests/library.test.ts
// Needs no OpenAI key: search then runs on keywords only.
import express from "express";
import pg from "pg";
import { mountLibrary } from "../mount";
import { getPool } from "../db/index";

const ok = (c: unknown, m: string) => { console.log(c ? "PASS" : "FAIL", m); if (!c) process.exitCode = 1; };
const people: Record<string, { mwUserId: number; email: string; name: string; isAdmin: boolean; features: string[]; schoolStage?: string | null }> = {
  tess: { mwUserId: 2, email: "Tess@x.org", name: "Tess Tester", isAdmin: false, features: ["library"], schoolStage: "startup" },
  ada: { mwUserId: 1, email: "ada@x.org", name: "Ada Admin", isAdmin: true, features: ["library"] },
  nope: { mwUserId: 3, email: "nope@x.org", name: "No Switch", isAdmin: false, features: [] },
};
const app = express();
const identify = async (req: express.Request) => people[String(req.get("x-who"))] ?? null;
let mod: any = null;
const byId = async (id: number) => Object.values(people).find((p) => p.mwUserId === id) ?? null;
ok(await mountLibrary(app, { identify, connector: { register: (m) => { mod = m; }, base: "https://mw.example", identifyById: byId } }), "mounts (migrate + seed)");
ok(await mountLibrary(express(), { identify }), "mounts again on the same database (idempotent)");

const db = getPool();
const [{ n: jobs }] = (await db.query("select count(*)::int n from wisdom.jobs")).rows;
ok(jobs > 0, `seeded jobs into wisdom schema (${jobs})`);
const pub = (await db.query("select to_regclass('public.items') t")).rows[0].t;
ok(pub === null, "nothing created in public");

// One sample resource placed in the first sub-job.
const [{ id: subjob, key: subKey }] = (await db.query("select id, key from wisdom.subjobs where key not like 'archive.%' order by key limit 1")).rows;
const [{ id: item }] = (await db.query(`insert into wisdom.items (source_kind, source_id, title, description, url, body_html, body_text, has_text, language)
  values ('native', 990001, 'Board meeting minutes template', 'A template for minutes', 'https://example.org/x', '<p>Use this for board minutes.</p>', 'Use this for board minutes.', true, 'en') returning id`)).rows;
await db.query("insert into wisdom.placements (item_id, subjob_id, is_primary, source) values ($1, $2, true, 'staff')", [item, subjob]);

const srv = app.listen(0); const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/library-api`;
const get = async (p: string, who?: string) => { const r = await fetch(base + p, { headers: who ? { "x-who": who } : {} }); return [r.status, await r.json().catch(() => null)] as const; };

ok((await get("/map"))[0] === 404, "signed out: 404");
ok((await get("/map", "nope"))[0] === 404, "switch off: 404");
let [s, b] = await get("/me", "tess");
ok(s === 200 && b.user?.email === "tess@x.org" && b.user.role === "teacher_leader", "tester signed in, matched by lower-cased email");
const tessId = b.user.id;
[s, b] = await get("/me", "tess");
ok(b.user.id === tessId, "same Wisdom user on the next request");
[s, b] = await get("/me", "ada");
ok(b.user?.role === "staff", "MyWildflower admin is Wisdom staff");
[s, b] = await get("/map", "tess");
ok(s === 200 && Array.isArray(b.jobs ?? b), "map of jobs");
[s, b] = await get(`/map/subjob/${subKey}`, "tess");
ok(s === 200 && JSON.stringify(b).includes("Board meeting minutes template"), "sub-job lists the resource");
[s, b] = await get(`/map/item/${item}`, "tess");
ok(s === 200 && JSON.stringify(b).includes("Use this for board minutes."), "resource page");
ok((await get("/map/item/not-a-resource", "tess"))[0] === 404, "resource page: a malformed id is not found, not an error");
[s, b] = await get(`/search?q=${encodeURIComponent("board minutes")}`, "tess");
ok(s === 200 && JSON.stringify(b).includes("Board meeting minutes template"), `keyword search finds it (${s})`);
// An item placed only in the Archive is left out of search (it is still readable from the Archive).
const [{ id: oldItem }] = (await db.query(`insert into wisdom.items (source_kind, source_id, title, description, url, body_html, body_text, has_text, language)
  values ('native', 990009, 'Board minutes guide from 2019', 'Old guide', 'https://example.org/old', '<p>Old board minutes guide.</p>', 'Old board minutes guide.', true, 'en') returning id`)).rows;
const [{ id: archiveSub }] = (await db.query("select s.id from wisdom.subjobs s join wisdom.jobs j on j.id = s.job_id where j.key = 'archive' order by s.key limit 1")).rows;
await db.query("insert into wisdom.placements (item_id, subjob_id, is_primary, source) values ($1, $2, true, 'staff')", [oldItem, archiveSub]);
[s, b] = await get(`/search?q=${encodeURIComponent("board minutes guide 2019")}`, "tess");
ok(s === 200 && !JSON.stringify(b).includes("Board minutes guide from 2019"), "search leaves out an item that is only in the Archive");
// A series holding that resource: search shows the part (labelled with its series), not the series too.
const [{ id: seriesId }] = (await db.query(`insert into wisdom.items (source_kind, source_id, native_kind, title, description, url, body_html, body_text, has_text, language, child_item_ids)
  values ('native', 990002, 'series', 'Board minutes series', 'Everything on board minutes', 'https://example.org/s', '<p>Board minutes, start to finish.</p>', 'Board minutes, start to finish.', true, 'en', $1::jsonb) returning id`, [JSON.stringify([item, "00000000-0000-0000-0000-000000000000"])])).rows;
await db.query("insert into wisdom.placements (item_id, subjob_id, is_primary, source) values ($1, $2, true, 'staff')", [seriesId, subjob]);
[s, b] = await get(`/search?q=${encodeURIComponent("board minutes")}`, "tess");
{ const part = b.results.find((r: any) => r.id === item);
  ok(part?.partOf?.id === seriesId && part.partOf.index === 1 && part.partOf.count === 1 && !b.results.some((r: any) => r.id === seriesId), "search: the part says its series, and the series is left out"); }
[s, b] = await get(`/search?q=${encodeURIComponent("start to finish")}`, "tess");
{ const se = b.results.find((r: any) => r.id === seriesId);
  ok(!se || se.seriesParts === 1, `search: a series says how many parts the reader can see (${se?.seriesParts ?? "not found"})`); }
[s, b] = await get(`/map/item/${item}`, "tess");
ok(b.item.seriesNav?.[0]?.seriesId === seriesId && b.item.seriesNav[0].posts.length === 1 && b.item.seriesNav[0].posts[0].current, "part page: its series, in order, with this part marked");
[s, b] = await get(`/map/subjob/${subKey}`, "tess");
ok(b.items.some((r: any) => r.id === seriesId && r.children?.[0]?.id === item) && !b.items.some((r: any) => r.id === item), "map: the part is inside its series card");
await db.query("delete from wisdom.placements where item_id = $1", [seriesId]);
await db.query("delete from wisdom.items where id = $1", [seriesId]);
[s, b] = await get("/admin/settings", "ada");
ok(s === 200 && typeof b.settings.killSwitch === "boolean", "staff: settings");
ok((await get("/admin/settings", "tess"))[0] === 403, "staff routes refuse a teacher leader");
ok((await get("/admin/native/contributions", "tess"))[0] === 403, "staff resource routes refuse a teacher leader");

// The reader's own corner: resources credited to them, and bookmarks.
await db.query("update wisdom.items set author_name = 'Tess  Tester' where id = $1", [item]);
[s, b] = await get("/mine/resources", "tess");
ok(s === 200 && b.resources.length === 1 && b.resources[0].roles.includes("wrote"), "my resources: credited by name");
[s, b] = await get("/mine/resources", "ada");
ok(s === 200 && b.resources.length === 0, "my resources: not someone else's");
const send = async (method: string, p: string, who: string) => { const r = await fetch(base + p, { method, headers: { "x-who": who } }); return [r.status, await r.json().catch(() => null)] as const; };
const sendJson = async (method: string, p: string, who: string, body: unknown) => { const r = await fetch(base + p, { method, headers: { "x-who": who, "content-type": "application/json" }, body: JSON.stringify(body) }); return [r.status, await r.json().catch(() => null)] as const; };
// My resources: everything about them in one list, and the owner's own tools.
{
  const [{ id: own }] = (await db.query(`insert into wisdom.items (source_kind, source_id, native_kind, title, description, url, body_markdown, body_html, body_text, has_text, language, author_name, status)
    values ('native', 990003, 'text', 'Tess guide', 'Hers', '/item/x', '# Hi', '<p>Hi</p>', 'Hi', true, 'en', 'Tess Tester', 'published') returning id`)).rows;
  await db.query("insert into wisdom.placements (item_id, subjob_id, is_primary, source) values ($1, $2, true, 'staff')", [own, subjob]);
  await sendJson("POST", `/flags/${own}`, "ada", { note: "Out of date" });
  [s, b] = await get("/mine/resources", "tess");
  const row = b.resources.find((r: any) => r.id === own);
  ok(row && row.editable && row.flags.length === 1 && row.flags[0].note === "Out of date" && row.reviewDue === true && row.place?.key === subKey && row.bookmarks === 0, "my resources: flags, review due, place and counts in the row");
  ok((await get(`/mine/resources/${own}`, "tess"))[0] === 200, "owner: open the editor");
  ok((await get(`/mine/resources/${own}`, "ada"))[0] === 404, "owner: someone else's resource is not there");
  [s] = await sendJson("PATCH", `/mine/resources/${own}`, "tess", { title: "Tess guide, edited", bodyMarkdown: "# Hi\n\nMore." });
  ok(s === 200 && (await get(`/map/item/${own}`, "tess"))[1].item.title === "Tess guide, edited", `owner: edit saves (${s})`);
  ok((await sendJson("PATCH", `/mine/resources/${own}`, "ada", { title: "Hijack" }))[0] === 404, "owner: no one else can edit");
  [s, b] = await sendJson("POST", `/mine/resources/${own}/reviewed`, "tess", {});
  ok(s === 200 && b.flagsClosed === 1, "owner: still accurate closes the flag");
  [s, b] = await get("/mine/resources", "tess");
  ok(b.resources.find((r: any) => r.id === own).reviewDue === false && b.resources.find((r: any) => r.id === own).flags.length === 0, "owner: reviewed, nothing waiting");
  ok((await sendJson("POST", `/mine/resources/${own}/dated`, "tess", { dated: true }))[0] === 200 && (await get("/mine/resources", "tess"))[1].resources.find((r: any) => r.id === own).markedDated, "owner: mark out of date");
  ok((await sendJson("POST", `/mine/resources/${own}/retire`, "tess", { retired: true }))[0] === 200 && (await get(`/map/item/${own}`, "tess"))[0] === 404, "owner: retire takes it off the map");
  ok((await sendJson("POST", `/mine/resources/${own}/retire`, "tess", { retired: false }))[0] === 200, "owner: put it back");
  [s, b] = await get("/mine/people?q=ada", "tess");
  ok(s === 200 && b.people.length === 1 && !("email" in b.people[0]), "owner: find a steward by name, no addresses");
  ok((await sendJson("POST", `/mine/resources/${own}/steward`, "tess", { userId: b.people[0].id }))[0] === 200, "owner: hand stewardship on");
  ok((await sendJson("POST", `/mine/resources/${own}/dated`, "ada", { dated: false }))[0] === 200, "the new steward can act on it");
  await db.query("insert into wisdom.chat_turns (user_id, conversation_id, question, citations, covered) select id, gen_random_uuid(), 'How do we write minutes in Spanish?', $1::jsonb, false from wisdom.users limit 1", [JSON.stringify([{ itemId: own, title: "Tess guide", url: "/x" }])]);
  [s, b] = await get("/mine/gaps", "tess");
  ok(s === 200 && b.gaps.length === 1 && b.gaps[0].near[0].id === own && !("userId" in b.gaps[0]), "gaps near your work: unanswered questions that drew on your resources");
  await db.query("delete from wisdom.chat_turns"); await db.query("delete from wisdom.items where id = $1", [own]);
}
ok((await get(`/mine/bookmarks/${item}`, "tess"))[1].bookmarked === false, "not bookmarked yet");
ok((await send("PUT", `/mine/bookmarks/${item}`, "tess"))[1].bookmarked === true, "bookmark");
ok((await send("PUT", `/mine/bookmarks/${item}`, "tess"))[0] === 200, "bookmark again is fine");
[s, b] = await get("/mine/bookmarks", "tess");
ok(s === 200 && b.bookmarks.length === 1 && b.bookmarks[0].id === item, "bookmarks list");
ok((await get("/mine/bookmarks", "ada"))[1].bookmarks.length === 0, "bookmarks are per person");
ok((await send("PUT", "/mine/bookmarks/00000000-0000-0000-0000-000000000000", "tess"))[0] === 404, "bookmark of a missing resource: 404");
ok((await send("DELETE", `/mine/bookmarks/${item}`, "tess"))[1].bookmarked === false && (await get("/mine/bookmarks", "tess"))[1].bookmarks.length === 0, "remove bookmark");

// What the reader screens need: fixed lists, Start here, stage, filters, and flags.
[s, b] = await get("/meta", "tess");
ok(s === 200 && b.stages.length === 5 && b.docTypes.length > 0 && b.languages.length > 0 && b.regions.every((x: any) => x.key && x.label), "meta: stages, types, languages, regions");
[s, b] = await get("/map/home", "tess");
ok(s === 200 && b.stage === null && Array.isArray(b.mostUsed) && b.stages.length === 5, "home without a stage");
ok((await sendJson("POST", "/map/stage", "tess", { stage: "planning" }))[0] === 200, "set stage");
[s, b] = await get("/map/home", "tess");
ok(b.stage === "planning" && Array.isArray(b.startHere), "home remembers the stage");
[s, b] = await get("/me", "tess");
ok(b.schoolStage === "startup" && b.stage === "planning", "/me gives the school's stage and the saved one");
ok((await get("/me", "ada"))[1].schoolStage === null, "no school, no school stage");
[s, b] = await get("/map/home?stage=all", "tess");
ok(s === 200 && b.stage === null && b.startHere.length === 0, "stage=all asks for no stage");
await sendJson("POST", "/map/stage", "tess", { stage: null });
ok((await sendJson("PUT", "/me/language", "tess", { language: "es" }))[0] === 200, "set language");
[s, b] = await get(`/map/subjob/${subKey}`, "tess");
ok(s === 200 && !JSON.stringify(b).includes("Board meeting minutes template"), "stored language filters the list");
[s, b] = await get(`/map/subjob/${subKey}?lang=all`, "tess");
ok(JSON.stringify(b).includes("Board meeting minutes template"), "lang=all overrides it");
await sendJson("PUT", "/me/language", "tess", { language: "all" });
[s, b] = await get(`/map/job/${(await db.query("select j.key from wisdom.jobs j join wisdom.subjobs s on s.job_id = j.id where s.id = $1", [subjob])).rows[0].key}`, "tess");
ok(s === 200 && b.subjobs.some((x: any) => x.key === subKey && x.itemCount === 1), "job page counts the resource");
ok((await get(`/map/item/${item}`, "tess"))[1].item.flagged === false, "not flagged yet");
ok((await sendJson("POST", `/flags/${item}`, "tess", { note: "Out of date" }))[0] === 200, "flag with a note");
ok((await get(`/map/item/${item}`, "tess"))[1].item.flagged === true, "item shows you flagged it");
ok((await get(`/map/item/${item}`, "ada"))[1].item.flagged === false, "flag is per person");

// Drafts with feedback and sharing: the routes the screens call.
[s, b] = await get("/types", "tess");
ok(s === 200 && b.types.length > 0 && Array.isArray(b.jobs), `material types (${b.types?.length})`);
const typeKey = b.types[0].key;
[s, b] = await get(`/types/${typeKey}`, "tess");
ok(s === 200 && b.type.key === typeKey && Array.isArray(b.type.rubric), "one material type with its objectives");
const form = async (p: string, who: string, fd: FormData) => { const r = await fetch(base + p, { method: "POST", headers: { "x-who": who }, body: fd }); return [r.status, await r.json().catch(() => null)] as const; };
let fd = new FormData(); fd.set("file", new Blob(["Our school serves forty children in a converted church hall, with a sliding-scale tuition model."], { type: "text/plain" }), "about.txt");
[s, b] = await form("/me/materials", "tess", fd);
ok(s === 201 && b.material?.title === "about", `school document upload (${s})`);
[s, b] = await get("/me/materials", "tess");
ok(s === 200 && b.materials.length === 1, "school documents list");
ok((await get("/me/materials", "ada"))[1].materials.length === 0, "school documents are per person");
ok((await get("/me", "tess"))[0] === 200, "/me still answers beside /me/materials");
fd = new FormData(); fd.set("typeKey", typeKey); fd.set("text", "This is a draft long enough to be reviewed, with several sentences about our school and its plans.");
[s, b] = await form("/submissions", "tess", fd);
ok(s === 202 && b.id, `submit a draft (${s})`);
const subId = b.id;
[s, b] = await get(`/submissions/${subId}`, "tess");
ok(s === 200 && b.typeKey === typeKey && b.versionNumber === 1, "draft detail");
ok((await get(`/submissions/${subId}`, "nope"))[0] === 404, "draft: switch off is 404");
[s, b] = await get("/submissions", "tess");
ok(s === 200 && b.submissions.some((x: any) => x.id === subId) && typeof b.stats.reviewsLeftToday === "number", "drafts list with stats");
[s, b] = await get("/me/items", "tess");
ok(s === 200 && Array.isArray(b.items), "my shared materials");
[s, b] = await get("/contributions", "tess");
ok(s === 200 && Array.isArray(b.contributions), "my contributions");

// Staff tools.
[s, b] = await get("/admin/overview", "ada");
ok(s === 200 && b.counts.items >= 1 && typeof b.indexing === "boolean", "staff: overview");
[s, b] = await get(`/admin/items?q=${encodeURIComponent("board minutes")}`, "ada");
ok(s === 200 && b.items.some((x: any) => x.id === item && Array.isArray(x.placements) && x.sourceKind), "staff: curation list");
[s] = await sendJson("PATCH", `/admin/items/${item}/meta`, "ada", { curation: "essential", staffNote: "test note" });
ok(s === 200, "staff: curate an item");
[s, b] = await get(`/admin/items?filter=curated`, "ada");
ok(b.items.some((x: any) => x.id === item && x.curation === "essential" && x.staffNote === "test note"), "staff: curation saved");
[s, b] = await get("/admin/subjob-counts", "ada");
ok(s === 200 && typeof b.counts === "object", "staff: sub-job counts");
[s, b] = await sendJson("POST", "/admin/jobs", "ada", { key: "testjob", name: "Test job" });
ok(s === 200 || s === 201, `staff: add a job (${s})`);
[s, b] = await get("/admin/types", "ada");
ok(s === 200 && b.types.length > 0, "staff: material types");
const firstType = b.types[0];
[s, b] = await get(`/admin/types/${firstType.id}`, "ada");
ok(s === 200 && b.type.id === firstType.id && Array.isArray(b.versions), "staff: one material type");
[s, b] = await get("/admin/base-prompt", "ada");
ok(s === 200 && typeof b.current.text === "string", "staff: base prompt");
[s, b] = await get("/admin/submissions", "ada");
ok(s === 200 && b.submissions.some((x: any) => x.id === subId), "staff: draft log");
[s, b] = await get("/admin/activity", "ada");
ok(s === 200 && Array.isArray(b.audits), "staff: activity");
[s, b] = await get("/admin/retirement-queue?status=pending", "ada");
ok(s === 200 && Array.isArray(b.items), "staff: dated items");
[s, b] = await get("/admin/review", "ada");
ok(s === 200 && Array.isArray(b.items), "staff: review list");
[s, b] = await get("/admin/questions", "ada");
ok(s === 200, "staff: questions");
{
  const fd = new FormData();
  fd.set("kind", "text"); fd.set("title", "Staff written guide"); fd.set("bodyMarkdown", "# Hello\n\nSome guidance written here.");
  fd.set("subjobKeys", JSON.stringify([subKey])); fd.set("stages", JSON.stringify([]));
  const res = await fetch(base + "/admin/native", { method: "POST", headers: { "x-who": "ada" }, body: fd });
  const created = await res.json();
  ok(res.status === 201 && created.id, `staff: add a written resource (${res.status} ${JSON.stringify(created).slice(0, 120)})`);
  [s, b] = await get(`/admin/native/${created.id}`, "ada");
  ok(s === 200 && b.item.nativeKind === "text" && b.placements.some((p: any) => p.key === subKey), "staff: resource detail with placement");
  [s] = await sendJson("PATCH", `/admin/native/${created.id}`, "ada", { title: "Staff written guide, edited", bodyMarkdown: "# Hello\n\nEdited guidance." });
  ok(s === 200, "staff: edit the resource");
  [s, b] = await get(`/map/item/${created.id}`, "ada");
  ok(s === 200 && b.item.native?.kind === "text" && b.item.title.includes("edited"), "staff: edited resource reads back");
  [s, b] = await send("POST", `/admin/review/${created.id}/reviewed`, "ada");
  ok(s === 200, "staff: mark reviewed");
  [s, b] = await get(`/map/item/${created.id}`, "ada");
  ok(!!b.item.reviewedAt, "staff: reviewed date shows to staff");
  ok((await send("DELETE", `/admin/native/${created.id}`, "ada"))[0] === 204, "staff: remove the resource");
}

// The connector tools, as the app's connector would call them for a signed-in person.
const tools = new Map<string, any>();
const asWho = (subject: string | null) => ({ subjectFor: async () => subject });
mod.register({ registerTool: (n: string, cfg: any, h: any) => tools.set(n, { cfg, h }) }, asWho("2"));
ok(mod.name === "library" && tools.size === 16 && tools.has("search_wisdom") && tools.has("find_experts") && tools.has("create_resource") && tools.has("flag_resource") && ![...tools.keys()].some((n) => n.startsWith("staff_")), `connector: reader, contribution and flag tools, no staff tools (${[...tools.keys()].join(", ")})`);
const call = async (subject: string | null, name: string, args: unknown) => {
  const t = new Map<string, any>();
  mod.register({ registerTool: (n: string, _c: any, h: any) => t.set(n, h) }, asWho(subject));
  return t.get(name)(args, {});
};
let r = await call("2", "search_wisdom", { question: "Where is a template for board minutes?", search_words: "board minutes" });
ok(!r.isError && r.content[0].text.includes("Board meeting minutes template") && r.content[0].text.includes(`https://mw.example/library/item/${item}`), "connector: search finds it, linked to the Library page");
r = await call("2", "get_resource", { id: item });
ok(!r.isError && r.content[0].text.includes("Use this for board minutes."), "connector: get_resource");
r = await call("3", "search_wisdom", { question: "board minutes" });
ok(r.isError && r.content[0].text.includes("beta"), "connector: switch off is refused");
r = await call(null, "browse_map", {});
ok(r.isError && r.content[0].text.includes("No MyWildflower account"), "connector: no MyWildflower account is refused");
r = await call("2", "rate_resource", { id: item, helpful: true });
const [{ n: sig }] = (await db.query("select count(*)::int n from wisdom.signals s join wisdom.users u on u.id = s.user_id where u.email = 'tess@x.org'")).rows;
ok(!r.isError && sig > 0, "connector: rating recorded for the right person");
r = await call("2", "flag_resource", { id: item, note: "The dates are old" });
const [{ n: flags }] = (await db.query("select count(*)::int n from wisdom.item_flags f join wisdom.users u on u.id = f.user_id where u.email = 'tess@x.org' and f.note = 'The dates are old'")).rows;
ok(!r.isError && flags === 1, "connector: flag_resource records the reader's flag");
{
  const body = "# Pickup plan\n\nHow families pick up children at the end of the day, step by step, with a sample note home.";
  const first = await call("2", "create_resource", { title: "Pickup plan", body_markdown: body });
  const again = await call("2", "create_resource", { title: "Pickup plan", body_markdown: body });
  const a = JSON.parse(first.content[0].text), b = JSON.parse(again.content[0].text);
  ok(!first.isError && a.status === "pending" && b.already_added === true && b.id === a.id, "connector: create_resource from a teacher leader waits for review, and a retry does not add it twice");
  const mine = JSON.parse((await call("2", "my_contributions", {})).content[0].text);
  ok(mine.contributions.some((c: any) => c.id === a.id && c.status === "pending"), "connector: my_contributions shows it");
  const up = JSON.parse((await call("2", "request_upload_link", { title: "Pickup map" })).content[0].text);
  ok(typeof up.upload_link === "string" && up.upload_link.startsWith("https://mw.example/library-api/upload/"), "connector: the upload link is under /library-api");
  const page = await fetch(base + "/upload/" + up.upload_link.split("/upload/")[1]);
  ok(page.status === 200 && (await page.text()).includes("Send a file"), "upload page: opens without a sign-in");
  ok((await fetch(base + "/upload/not-a-token")).status === 410, "upload page: an unknown link is refused");
}

// Checklist steps ask which of their links the Library has.
await db.query("insert into wisdom.items (source_kind, source_id, title, url, google_file_id, language) values ('post', 4401234, 'Hiring guide', 'https://connected.wildflowerschools.org/posts/4401234', null, 'en'), ('native', 990077, 'Budget template', 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit', '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', 'en')");
{
  const urls = ["https://connected.wildflowerschools.org/posts/4401234-hiring-guide", "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0", "https://connected.wildflowerschools.org/posts/999", "https://www.irs.gov/forms-pubs/about-form-1023"];
  const [st, lb] = await sendJson("POST", "/map/links", "tess", { urls });
  ok(st === 200 && lb.links[urls[0]]?.title === "Hiring guide", "links: a Connected post the Library has");
  ok(lb.links[urls[1]]?.title === "Budget template", "links: a Google file the Library has");
  ok(!lb.links[urls[2]] && !lb.links[urls[3]], "links: others are left out");
  ok((await sendJson("POST", "/map/links", "nope", { urls }))[0] === 404, "links: switch off: 404");
  ok((await sendJson("POST", "/map/links", "tess", { urls: "x" }))[0] === 400, "links: a bad request is refused");
}

// A file still on Connected that can't be fetched (no Connected keys here): a note for a frame, JSON for code.
await db.query(`insert into wisdom.items (source_kind, source_id, title, url, attachments, language) values ('post', 4407777, 'Roles template', 'https://connected.wildflowerschools.org/posts/4407777', '[{"id": 9917777}]', 'en')`);
{
  const r = await fetch(base + "/files/9917777", { headers: { "x-who": "tess", accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
  const t = await r.text();
  ok(r.status === 502 && t.includes("still kept on Connected") && t.includes("https://connected.wildflowerschools.org/posts/4407777"), "file on Connected: a frame gets a note and a link");
  const j = await fetch(base + "/files/9917777", { headers: { "x-who": "tess", accept: "application/json" } });
  ok(j.status === 502 && (await j.json()).error.startsWith("Connected did not answer"), "file on Connected: code still gets JSON");
}

srv.close(); await db.end();
