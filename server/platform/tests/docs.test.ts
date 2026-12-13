// School documents: templates (administrators only), a school's copy of a template made in Drive and
// shared with the school's current people, linking an existing file, who sees which school's list, and
// removal. Google is replaced by a stub; reuses support.test.ts's stub MyWildflower users and schools.
// Run: DATABASE_URL=... npx tsx server/platform/tests/docs.test.ts

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { asSystem, migratePlatform } from "../db";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "sa@test.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
delete process.env.GOOGLE_IMPERSONATE_EMAIL;
delete process.env.SCHOOL_DOCS_FOLDER_ID;

const calls: { method: string; url: string; body: any }[] = [];
let next = 0;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input);
  const method = (init.method ?? "GET").toUpperCase();
  const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
  calls.push({ method, url, body });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
  const m = /drive\/v3\/files(?:\/([^/?]+))?(\/copy|\/permissions)?/.exec(url)!;
  if (!m[1] && method === "POST") return json({ id: `folder${++next}xxxxxxxx`, name: body.name });
  if (m[2] === "/copy") return json({ id: `copy${++next}xxxxxxxxxx`, name: body.name, mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-12-12T10:00:00Z" });
  if (m[2] === "/permissions") return json({ id: "perm" });
  if (m[1] === "missingfile00000000000") return json({ error: "nope" }, 404);
  return json({ id: m[1], name: "Our handbook", mimeType: "application/vnd.google-apps.spreadsheet", modifiedTime: "2026-12-01T10:00:00Z", lastModifyingUser: { displayName: "A Person" } });
}) as typeof fetch;

const s = await import("../docs/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => {
  await q("DELETE FROM school_documents");
  await q("DELETE FROM school_doc_folders");
  await q("DELETE FROM school_doc_templates");
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): s.Person => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), admin = P("tl2@other.org"), other = P("other@example.org");

await check("only administrators manage templates; others don't see Drive ids or switched-off ones", async () => {
  await rejects(s.saveTemplate(tl.userId, "visioning-album", { title: "Visioning Album", link: "https://docs.google.com/document/d/templateAAAAAAAAAAAA/edit" }), /administrators/, 403);
  await s.saveTemplate(admin.userId, "visioning-album", { title: "Visioning Album", about: "Your vision", link: "https://docs.google.com/document/d/templateAAAAAAAAAAAA/edit", stages: ["visioning", "bogus"] });
  const t = await s.saveTemplate(admin.userId, "old-one", { title: "Old", link: "https://docs.google.com/spreadsheets/d/templateBBBBBBBBBBBB/edit", active: false });
  assert.equal(t.templates.find((x) => x.key === "old-one")!.kind, "spreadsheets");
  assert.deepEqual(t.templates.find((x) => x.key === "visioning-album")!.stages, ["visioning"]);
  const mine = await s.listTemplates(tl.userId);
  assert.deepEqual(mine.templates.map((x) => x.key), ["visioning-album"]);
  assert.equal(mine.templates[0].googleFileId, undefined);
  assert.equal(mine.canEdit, false);
});

let docId = "";
await check("a school member makes the school's copy: a folder, a copy, shared with the team without email", async () => {
  calls.length = 0;
  await rejects(s.addDoc(tl, { schoolKey: "sup-b", templateKey: "visioning-album" }), /own school/, 403);
  const r = await s.addDoc(tl, { schoolKey: "sup-a", schoolName: "Acorn", templateKey: "visioning-album" });
  docId = r.document.id;
  assert.equal(r.document.title, "Acorn: Visioning Album");
  assert.equal(r.document.kind, "document");
  assert.ok(r.document.url.startsWith("https://docs.google.com/document/d/copy"));
  const folders = calls.filter((c) => c.method === "POST" && /files\?/.test(c.url) && c.body?.mimeType === "application/vnd.google-apps.folder");
  assert.equal(folders.length, 2, "a top folder, then the school's folder");
  const copy = calls.find((c) => c.url.includes("/templateAAAAAAAAAAAA/copy"))!;
  assert.deepEqual(copy.body.parents, [folders[1] && "folder2xxxxxxxx"]);
  const perms = calls.filter((c) => c.url.includes("/permissions"));
  assert.ok(perms.every((p) => p.url.includes("sendNotificationEmail=false") && p.body.role === "writer"));
  assert.deepEqual(perms.map((p) => p.body.emailAddress), ["tl1@school.org"], "the school's current people only (one here)");
  calls.length = 0;
  await s.addDoc(tl, { schoolKey: "sup-a", schoolName: "Acorn", templateKey: "visioning-album", title: "Second album" });
  assert.equal(calls.filter((c) => c.body?.mimeType === "application/vnd.google-apps.folder").length, 0, "folders are made once");
});

await check("linking a file the school already has; the same file twice is refused", async () => {
  const r = await s.addDoc(tl, { schoolKey: "sup-a", link: "https://docs.google.com/spreadsheets/d/existingCCCCCCCCCCC/edit#gid=0" });
  assert.equal(r.document.title, "Our handbook");
  assert.equal(r.document.kind, "spreadsheets");
  assert.equal(r.shared, 0, "MyWildflower doesn't change sharing on files it didn't make");
  await rejects(s.addDoc(tl, { schoolKey: "sup-a", link: "https://drive.google.com/open?id=existingCCCCCCCCCCC" }), /already/, 409);
  await rejects(s.addDoc(tl, { schoolKey: "sup-a", link: "https://docs.google.com/document/d/missingfile00000000000/edit" }), /can't find/, 404);
  await rejects(s.addDoc(tl, { schoolKey: "sup-a", link: "not a link" }), /Paste/, 400);
});

await check("each school sees its own list, with who last edited; the team sees all", async () => {
  const mine = await s.listDocs(tl.userId, "sup-a");
  assert.equal(mine.documents.length, 3);
  assert.equal(mine.documents.find((d) => d.kind === "spreadsheets")!.editedBy, "A Person");
  await rejects(s.listDocs(other.userId, "sup-a"), /own school/, 403);
  assert.equal((await s.listDocs(admin.userId, "sup-a")).documents.length, 3);
  await rejects(s.getDoc(other.userId, docId), /No such document/, 404);
});

await check("share again, and take a document off the list", async () => {
  calls.length = 0;
  const r = await s.shareAgain(tl, docId);
  assert.equal(r.shared, 1);
  await rejects(s.removeDoc(other.userId, docId), /No such document/, 404);
  assert.deepEqual(await s.removeDoc(tl.userId, docId), { removed: true });
  assert.equal((await s.listDocs(tl.userId, "sup-a")).documents.length, 2);
});

console.log(`\n${n} checks passed`);
process.exit(0);
