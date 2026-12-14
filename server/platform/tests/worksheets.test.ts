// Startup Journey worksheets and album prefill. Worksheets: start (one name proposal per school, many reflections),
// the opening year carried in from the School profile, saving only the worksheet's own questions, who sees which
// school's, sending to Support@, removal. Album prefill: the Docs API requests that fill an album copy from the school's
// facts (empty cells only, plain paragraphs after questions, tabs), and a new album copy filled in through School
// documents. Google is a stub and nothing leaves the machine. Reuses support.test.ts's stub users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/worksheets.test.ts

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { asSystem, migratePlatform } from "../db";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "sa@test.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
delete process.env.GOOGLE_IMPERSONATE_EMAIL;
delete process.env.SCHOOL_DOCS_FOLDER_ID;
delete process.env.FIELD_GUIDE_API_URL;
process.env.APP_BASE_URL = "https://mw.test";
process.env.SENDGRID_API_KEY = "";

// A small album, as the Docs API returns it: a snapshot table in a "School Snapshot" tab.
const para = (start: number, text: string, style = "NORMAL_TEXT") => ({ startIndex: start, endIndex: start + text.length + 1, paragraph: { elements: [{ textRun: { content: `${text}\n` } }], paragraphStyle: { namedStyleType: style } } });
const ALBUM = {
  tabs: [{
    tabProperties: { tabId: "t.root", title: "Visioning Album" }, documentTab: { body: { content: [para(1, "School Startup Visioning Album", "TITLE")] } },
    childTabs: [{
      tabProperties: { tabId: "t.snap", title: "School Snapshot" },
      documentTab: { body: { content: [
        para(1, "School Snapshot", "HEADING_1"),
        { startIndex: 17, endIndex: 80, table: { tableRows: [
          { tableCells: [{ startIndex: 18, content: [para(19, "Teacher Leader Name(s)")] }, { startIndex: 42, content: [para(43, "")] }] },
          { tableCells: [{ startIndex: 44, content: [para(45, "Ages you plan to serve")] }, { startIndex: 68, content: [para(69, "Already written")] }] },
        ] } },
      ] } },
    }],
  }],
};

const calls: { method: string; url: string; body: any }[] = [];
let next = 0;
let docsDown = false;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input);
  const method = (init.method ?? "GET").toUpperCase();
  const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
  calls.push({ method, url, body });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
  if (url.startsWith("https://docs.googleapis.com/")) {
    if (docsDown) return json({ error: "down" }, 500);
    return method === "GET" ? json(ALBUM) : json({ replies: [] });
  }
  const m = /drive\/v3\/files(?:\/([^/?]+))?(\/copy|\/permissions)?/.exec(url);
  if (m && !m[1] && method === "POST") return json({ id: `folder${++next}xxxxxxxx`, name: body.name });
  if (m?.[2] === "/copy") return json({ id: `copy${++next}xxxxxxxxxx`, name: body.name, mimeType: "application/vnd.google-apps.document" });
  if (m?.[2] === "/permissions") return json({ id: "perm" });
  return json({ error: `unexpected ${url}` }, 500);
}) as typeof fetch;

const ws = await import("../worksheets/service");
const docs = await import("../docs/service");
const { fillRequests, specFor } = await import("../docs/prefill");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

// Seed the albums afresh: forget they were seeded and make the SQL run again.
await migratePlatform();
await asSystem(async (q) => {
  await q("DELETE FROM school_doc_templates WHERE key IN ('visioning-album', 'planning-album')");
  await q("DELETE FROM platform.platform_meta WHERE key IN ('seeded_album_templates', 'sql_version')");
});
await migratePlatform();
await asSystem(async (q) => {
  await q("DELETE FROM school_worksheets");
  await q("DELETE FROM school_documents WHERE school_key = 'sup-a'");
  await q("DELETE FROM plan_exercises WHERE school_key = 'sup-a'");
  await q("INSERT INTO plan_exercises (school_key, answers) VALUES ('sup-a', $1)", [JSON.stringify({ firstYear: 2027, program: "Primary class: 3 to 6 years", kind: "Independent", capacity: 24 })]);
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), other = P("other@example.org");

await check("the two albums are templates from the start, filled from the school's facts; seeded once only", async () => {
  const t = await asSystem((q) => q("SELECT key, prefill, kind FROM school_doc_templates WHERE key IN ('visioning-album', 'planning-album') ORDER BY key"));
  assert.deepEqual(t.map((r) => [r.key, r.prefill, r.kind]), [["planning-album", "planning-album", "document"], ["visioning-album", "visioning-album", "document"]]);
  await asSystem(async (q) => {
    await q("DELETE FROM school_doc_templates WHERE key = 'planning-album'");
    await q("DELETE FROM platform.platform_meta WHERE key = 'sql_version'");
  });
  await migratePlatform();
  const after = await asSystem((q) => q("SELECT key FROM school_doc_templates WHERE key = 'planning-album'"));
  assert.equal(after.length, 0, "an album an administrator deleted stays deleted");
  await asSystem((q) => q(`INSERT INTO school_doc_templates (key, title, google_file_id, kind, stages, prefill)
    VALUES ('planning-album', 'Planning Album', '1R7Zp3kiBBCul1mKiGVIsLirYoK1CFPwlRrTdnPx5VnM', 'document', ARRAY['planning'], 'planning-album')`));
});

let nameId = "";
await check("a name proposal is one per school; a reflection starts with the opening year from the profile", async () => {
  await rejects(ws.start(tl, { schoolKey: "sup-b", kind: "name-proposal" }), /own school/, 403);
  await rejects(ws.start(tl, { schoolKey: "sup-a", kind: "nope" }), /No such worksheet/, 404);
  const a = await ws.start(tl, { schoolKey: "sup-a", schoolName: "Acorn", kind: "name-proposal" });
  nameId = a.worksheet.id;
  assert.equal(a.existed, false);
  const again = await ws.start(tl, { schoolKey: "sup-a", kind: "name-proposal" });
  assert.equal(again.worksheet.id, nameId);
  assert.equal(again.existed, true);
  const r1 = await ws.start(tl, { schoolKey: "sup-a", kind: "timeline-reflection" });
  const r2 = await ws.start(tl, { schoolKey: "sup-a", kind: "timeline-reflection" });
  assert.notEqual(r1.worksheet.id, r2.worksheet.id);
  assert.equal(r1.worksheet.answers.openDate, "Fall 2027");
  assert.match(r1.worksheet.title, /^Timeline reflection, /);
  const l = await ws.list(tl.userId, "sup-a");
  assert.equal(l.worksheets.length, 3);
  assert.equal(l.available.find((x) => x.kind === "name-proposal")!.started, true);
});

await check("saving keeps only the worksheet's own questions; tables keep their columns; done and back", async () => {
  const r = await ws.save(tl.userId, nameId, { answers: {
    topChoice: " Bluebell Montessori ", isWildflower: "Maybe", bogus: "x",
    options: [["Bluebell", "liked it", "extra"], ["Yarrow"], ["", ""]],
  }, status: "done" });
  assert.deepEqual(r.worksheet.answers, { options: [["Bluebell", "liked it"], ["Yarrow", ""]], topChoice: " Bluebell Montessori " });
  assert.equal(r.worksheet.status, "done");
  assert.equal(r.worksheet.answered, 2);
  const back = await ws.save(tl.userId, nameId, { status: "working" });
  assert.equal(back.worksheet.status, "working");
  assert.deepEqual(back.worksheet.answers.options, [["Bluebell", "liked it"], ["Yarrow", ""]], "answers stay when only the status changes");
  await rejects(ws.save(tl.userId, nameId, { status: "lost" }), /working or done/, 400);
});

await check("others can't see or change a school's worksheets", async () => {
  await rejects(ws.get(other.userId, nameId), /isn't one of your school's/, 404);
  await rejects(ws.save(other.userId, nameId, { answers: {} }), /isn't one of your school's/, 404);
  await rejects(ws.list(other.userId, "sup-a"), /own school/, 403);
  await rejects(ws.remove(other.userId, nameId), /isn't one of your school's/, 404);
});

await check("sending the name proposal opens a Support@ request with the answers", async () => {
  await ws.save(tl.userId, nameId, { answers: { topChoice: "Bluebell Montessori", why: "Bluebells grow along our creek.", isWildflower: "Yes" } });
  const r = await ws.send(tl, nameId, { note: "We'd love advice." });
  assert.match(r.request.title, /School name proposal: Bluebell Montessori/);
  const [req] = await asSystem((q) => q("SELECT topic, body, school_key FROM support_requests WHERE id = $1", [r.request.id]));
  assert.equal(req.topic, "startup");
  assert.equal(req.school_key, "sup-a");
  assert.match(req.body, /^We'd love advice\./);
  assert.match(req.body, /Bluebells grow along our creek/);
  assert.equal(r.worksheet.sentRequestId, r.request.id);
  const refl = (await ws.list(tl.userId, "sup-a")).worksheets.find((w) => w.kind === "timeline-reflection")!;
  await rejects(ws.send(tl, refl.id), /isn't sent/, 400);
});

await check("fill requests: empty cells only, plain paragraphs after a heading, in the right tab, from the end backwards", () => {
  const { requests, filled } = fillRequests(ALBUM, {
    cells: [{ label: /^teacher leader name\(s\)/i, value: "Ana López, Sam Lee" }, { label: /^ages you plan to serve/i, value: "Primary" }],
    after: [{ after: /^school snapshot$/i, lines: ["From your profile"] }, { after: /^not in this doc$/i, lines: ["x"] }],
  });
  assert.equal(filled, 2, "the written cell and the missing question are left alone");
  const inserts = requests.filter((r: any) => r.insertText) as any[];
  assert.deepEqual(inserts.map((r) => [r.insertText.location, r.insertText.text]), [
    [{ index: 43, tabId: "t.snap" }, "Ana López, Sam Lee"],
    [{ index: 16, tabId: "t.snap" }, "\nFrom your profile"],
  ]);
  const style = requests.find((r: any) => r.updateParagraphStyle) as any;
  assert.deepEqual(style.updateParagraphStyle.range, { startIndex: 17, endIndex: 35, tabId: "t.snap" });
  assert.equal(style.updateParagraphStyle.paragraphStyle.namedStyleType, "NORMAL_TEXT");
});

await check("the album spec leaves out facts the school doesn't have", () => {
  const f = { schoolName: "Acorn", teacherLeaders: [], governance: null, state: null, asOf: "December 14, 2026", link: null, facts: { program: { text: "Primary", status: "decided" } } };
  const v = specFor("visioning-album", f);
  assert.deepEqual(v.cells.map((c) => [String(c.label), c.value]), [["/^ages you plan to serve/i", "Primary (decided)"]]);
  const p = specFor("planning-album", f);
  assert.ok(String(p.tab).includes("english"));
  assert.deepEqual(p.after.map((a) => a.lines.length), [4], "facts block only: title, school, program, source line");
});

await check("a new Visioning Album copy is filled in from the school's facts; it's still made when Docs fails", async () => {
  calls.length = 0;
  const r = await docs.addDoc(tl, { schoolKey: "sup-a", schoolName: "Acorn", templateKey: "visioning-album" });
  assert.equal(r.prefilled?.filled, 1, "the source note only: the ages cell is already written, and without Field Guide there are no teacher leader names");
  const batch = calls.find((c) => c.url.includes(":batchUpdate"))!;
  assert.ok(batch.url.includes(r.document.googleFileId));
  const texts = batch.body.requests.filter((x: any) => x.insertText).map((x: any) => x.insertText.text);
  assert.ok(texts.some((t: string) => /Filled in by MyWildflower from your School profile/.test(t) && t.includes("https://mw.test/school/sup-a/profile")));
  docsDown = true;
  const r2 = await docs.addDoc(tl, { schoolKey: "sup-a", schoolName: "Acorn", templateKey: "visioning-album", title: "Second" });
  docsDown = false;
  assert.equal(r2.prefilled?.filled, 0);
  assert.match(r2.prefilled?.message ?? "", /couldn't fill in/);
  assert.ok(r2.document.id);
});

await check("only Google Docs templates can be filled; leaving prefill out keeps it", async () => {
  const admin = P("tl2@other.org");
  await rejects(docs.saveTemplate(admin.userId, "sheet-x", { title: "X", link: "https://docs.google.com/spreadsheets/d/templateBBBBBBBBBBBB/edit", prefill: "planning-album" }), /Only a Google Doc/, 400);
  const t = await docs.saveTemplate(admin.userId, "planning-album", { title: "Planning Album", link: "https://docs.google.com/document/d/1R7Zp3kiBBCul1mKiGVIsLirYoK1CFPwlRrTdnPx5VnM/edit", stages: ["planning"] });
  assert.equal(t.templates.find((x: any) => x.key === "planning-album")!.prefill, "planning-album");
  const off = await docs.saveTemplate(admin.userId, "planning-album", { title: "Planning Album", link: "https://docs.google.com/document/d/1R7Zp3kiBBCul1mKiGVIsLirYoK1CFPwlRrTdnPx5VnM/edit", prefill: null });
  assert.equal(off.templates.find((x: any) => x.key === "planning-album")!.prefill, null);
  await docs.saveTemplate(admin.userId, "planning-album", { title: "Planning Album", link: "https://docs.google.com/document/d/1R7Zp3kiBBCul1mKiGVIsLirYoK1CFPwlRrTdnPx5VnM/edit", stages: ["planning"], prefill: "planning-album" });
});

await check("removing a worksheet", async () => {
  await ws.remove(tl.userId, nameId);
  await rejects(ws.get(tl.userId, nameId), /No such worksheet/, 404);
});

console.log(`\n${n} checks passed`);
await asSystem(async (q) => { await q("DELETE FROM school_documents WHERE school_key = 'sup-a'"); await q("DELETE FROM support_requests WHERE school_key = 'sup-a'"); });
process.exit(0);
