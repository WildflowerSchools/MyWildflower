// The connector tools for the School profile and School documents, called the way Claude calls them: reading the
// profile with each answer's status, saving only the answers given (others kept, null clears), refusing unknown
// question ids, and making, filing and listing a school's documents. Field Guide and Google are stubs; nothing
// leaves the machine. Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/school-tools.test.ts

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import { registerConnectorModule } from "../index";
import { buildServer } from "../mcp/tools";
import { profileConnectorModule } from "../plan/tools";
import { docsConnectorModule } from "../docs/tools";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "sa@test.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
delete process.env.GOOGLE_IMPERSONATE_EMAIL;
delete process.env.SCHOOL_DOCS_FOLDER_ID;
let next = 0;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input); const method = (init.method ?? "GET").toUpperCase();
  const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
  const m = /drive\/v3\/files(?:\/([^/?]+))?(\/copy|\/permissions)?/.exec(url)!;
  if (!m[1] && method === "POST") return json({ id: `folder${++next}xxxxxxxx`, name: body.name });
  if (m[2] === "/copy") return json({ id: `copy${++next}xxxxxxxxxx`, name: body.name, mimeType: "application/vnd.google-apps.document" });
  if (m[2] === "/permissions") return json({ id: "perm" });
  return json({ id: m[1], name: "Family handbook draft", mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-12-13T10:00:00Z" });
}) as typeof fetch;

// A small Field Guide holding working values only.
const FG_SCHOOL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const store = new Map<string, unknown>();
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const path = url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "");
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  const list = () => [...store.entries()].map(([key, value]) => ({ key, inForce: null, working: { value } }));
  if (path === `/schools/${FG_SCHOOL}/facts` && init?.method === "PUT") {
    for (const [k, v] of Object.entries(JSON.parse(init.body).facts)) { if (v === null) store.delete(k); else store.set(k, v); }
  }
  return json({ facts: list() });
}) as any);

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const id = (email: string) => U.find((u) => u.email === email)!.id;
await asSystem(async (q) => {
  await q("DELETE FROM plan_exercises WHERE school_key = 'sup-a'");
  await q("UPDATE mywildflower.schools SET fg_school_id = $1 WHERE external_identifier = 'sup-a'", [FG_SCHOOL]);
  await q("DELETE FROM school_documents"); await q("DELETE FROM school_doc_folders"); await q("DELETE FROM school_doc_templates");
  await q("INSERT INTO school_doc_templates (key, title, about, google_file_id, kind, stages, position, active) VALUES ('family-handbook', 'Family handbook', 'For families', 'templateAAAAAAAAAAAA', 'document', '{startup}', 1, true), ('old', 'Old', '', 'templateBBBBBBBBBBBB', 'document', '{}', 2, false)");
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Tools test board', 'Acorn', 'tl1@school.org', $1) RETURNING id", [FG_SCHOOL]);
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active') ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'", [b.id]);
});

registerConnectorModule(profileConnectorModule);
registerConnectorModule(docsConnectorModule);
async function as(email: string) {
  const server = buildServer({ id: id(email), email, isStaff: false }, "https://mw.test");
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(a);
  const c = new Client({ name: "t", version: "1" }); await c.connect(b);
  return async (name: string, args: Record<string, unknown>) => {
    const r: any = await c.callTool({ name, arguments: args });
    return { error: !!r.isError, data: JSON.parse(r.content[0].text) };
  };
}
const tl = await as("tl1@school.org");
const outsider = await as("other@example.org");

await check("the profile reads every question, with no answers yet", async () => {
  const r = await tl("school_profile_get", { schoolId: "sup-a" });
  assert.equal(r.error, false);
  assert.equal(r.data.link, "https://mw.test/school/sup-a/profile");
  const q = r.data.sections.flatMap((s: any) => s.questions);
  assert.ok(q.length > 20);
  assert.ok(q.every((x: any) => x.answer === null && x.status === null));
});

await check("saving some answers keeps the others without publishing to Field Guide", async () => {
  const first = await tl("school_profile_save", { schoolId: "sup-a", expectedUpdatedAt: null, answers: { capacity: 24, kind: "Independent" } });
  const r = await tl("school_profile_save", { schoolId: "sup-a", expectedUpdatedAt: first.data.updatedAt, answers: { dayHours: "8:30 to 3:00" } });
  assert.deepEqual(r.data.saved, ["dayHours"]);
  const q = Object.fromEntries(r.data.sections.flatMap((s: any) => s.questions).map((x: any) => [x.id, x]));
  assert.equal(q.capacity.answer, 24);
  assert.equal(q.capacity.status, "saved here only");
  assert.equal(q.dayHours.answer, "8:30 to 3:00");
  assert.equal(store.size, 0);
});

await check("null clears one answer; an unknown question id is refused", async () => {
  const r = await tl("school_profile_save", { schoolId: "sup-a", expectedUpdatedAt: (await tl("school_profile_get", {schoolId:"sup-a"})).data.updatedAt, answers: { kind: null } });
  const q = Object.fromEntries(r.data.sections.flatMap((s: any) => s.questions).map((x: any) => [x.id, x]));
  assert.equal(q.kind.answer, null);
  assert.equal(q.capacity.answer, 24);
  assert.equal(store.has("kind"), false);
  const bad = await tl("school_profile_save", { schoolId: "sup-a", expectedUpdatedAt: null, answers: { favouriteColour: "green" } });
  assert.equal(bad.error, true);
  assert.match(bad.data.error, /favouriteColour/);
});

await check("someone not at the school can't read its profile", async () => {
  const r = await outsider("school_profile_get", { schoolId: "sup-a" });
  assert.equal(r.error, true);
});

await check("a connector preview is private and confirmation publishes only linked answers once", async () => {
  const read = await tl("school_plan_get", { schoolId: "sup-a" });
  assert.equal(read.error, false);
  const { vision, sourceToken, updatedAt } = read.data;
  const args = { schoolId: "sup-a", vision, sourceToken, expectedUpdatedAt: updatedAt };
  const preview = await tl("school_plan_main", args);
  assert.equal(preview.data.step, "preview");
  assert.equal(store.size, 0);
  const send = { ...args, confirmation_key: preview.data.confirmation_key };
  assert.equal((await outsider("school_plan_main", send)).error, true);
  assert.equal(store.size, 0);
  const saved = await tl("school_plan_main", send);
  assert.equal(saved.data.step, "sent");
  assert.equal(store.get("capacity"), 24);
  assert.equal(store.has("vision"), false);
  assert.equal((await tl("school_plan_main", send)).error, true);
});

await check("templates list shows only switched-on ones, without Drive ids", async () => {
  const r = await tl("school_docs_templates", {});
  assert.deepEqual(r.data.templates.map((t: any) => t.key), ["family-handbook"]);
  assert.equal(r.data.templates[0].googleFileId, undefined);
});

await check("makes the school's copy of a template, files another file, and lists both", async () => {
  const m = await tl("school_docs_make", { schoolId: "sup-a", schoolName: "Acorn", templateKey: "family-handbook" });
  assert.equal(m.error, false, JSON.stringify(m.data));
  assert.equal(m.data.document.title, "Acorn: Family handbook");
  assert.match(m.data.document.url, /^https:\/\/docs\.google\.com\/document\/d\/copy/);
  assert.ok(m.data.sharedWith >= 1);
  const f = await tl("school_docs_file", { schoolId: "sup-a", link: "https://docs.google.com/document/d/draftCCCCCCCCCCCCCCC/edit" });
  assert.equal(f.data.document.title, "Family handbook draft");
  const l = await tl("school_docs_list", { schoolId: "sup-a" });
  assert.equal(l.data.documents.length, 2);
  assert.equal(l.data.link, "https://mw.test/school/sup-a/documents");
  const again = await tl("school_docs_file", { schoolId: "sup-a", link: "https://docs.google.com/document/d/draftCCCCCCCCCCCCCCC/edit" });
  assert.equal(again.error, true);
  assert.match(again.data.error, /already/);
});

await check("someone not at the school can't make or list its documents", async () => {
  assert.equal((await outsider("school_docs_list", { schoolId: "sup-a" })).error, true);
  assert.equal((await outsider("school_docs_make", { schoolId: "sup-a", templateKey: "family-handbook" })).error, true);
});

console.log(`\n${n} checks passed`);
process.exit(0);
