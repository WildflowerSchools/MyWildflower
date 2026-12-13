// Signatures (SignWell): templates (administrators only), who may send which agreement to which school,
// staging's test-list rule, status from SignWell (refresh and webhook, checked with its signature), filing
// the signed copy in the school's documents, reminders and cancelling. SignWell and Google are stubs.
// Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/signatures.test.ts

import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { asSystem, migratePlatform } from "../db";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "sa@test.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
delete process.env.GOOGLE_IMPERSONATE_EMAIL;
delete process.env.SCHOOL_DOCS_FOLDER_ID;
delete process.env.SIGNWELL_LIVE;
delete process.env.MW_STAGING;
process.env.SIGNWELL_TOKEN = "test-key";
process.env.SIGNWELL_WEBHOOK_ID = "hook-123";

const calls: { method: string; url: string; body: any; headers: any }[] = [];
const docs: Record<string, any> = {};
let next = 0;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input);
  const method = (init.method ?? "GET").toUpperCase();
  const body = init.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
  calls.push({ method, url, body, headers: init.headers ?? {} });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "tok", expires_in: 3600 });
  if (url.startsWith("https://www.signwell.com/api/v1/document_templates/documents")) {
    const id = `swdoc${++next}xx`;
    docs[id] = { id, status: "Pending", recipients: body.recipients.map((r: any) => ({ id: r.id, name: r.name, email: r.email, placeholder_name: r.placeholder_name, status: "sent" })) };
    return json(docs[id], 201);
  }
  let m = /signwell\.com\/api\/v1\/document_templates\/([^/?]+)$/.exec(url);
  if (m) return m[1] === "tmplNOTFOUND" ? json({}, 404) : json({ id: m[1], name: "Membership agreement", placeholders: [{ id: "1", name: "School" }, { id: "2", name: "Wildflower" }] });
  m = /signwell\.com\/api\/v1\/documents\/([^/?]+)(\/[a-z_]+)?/.exec(url);
  if (m) {
    if (m[2] === "/completed_pdf") return json({ file_url: "https://files.signwell.test/signed.pdf" });
    if (m[2] === "/remind") return json({});
    if (method === "DELETE") return new Response(null, { status: 204 });
    return json(docs[m[1]]);
  }
  if (url === "https://files.signwell.test/signed.pdf") return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
  if (url.includes("/upload/drive/v3/files")) return json({ id: `signedfile${++next}xxxxxx`, name: "signed.pdf", mimeType: "application/pdf" });
  const d = /drive\/v3\/files(?:\/([^/?]+))?(\/copy|\/permissions)?/.exec(url);
  if (d && !d[1] && method === "POST") return json({ id: `folder${++next}xxxxxxxx`, name: body.name });
  if (d && d[2] === "/permissions") return json({ id: "perm" });
  return json({ error: "unexpected " + url }, 500);
}) as typeof fetch;

const s = await import("../signatures/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => {
  await q("DELETE FROM signature_requests");
  await q("DELETE FROM signing_templates");
  await q("DELETE FROM school_documents WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM school_doc_folders");
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): import("../signatures/service").Person => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), admin = P("tl2@other.org"), staff = P("staff.member@wildflowerschools.org"), other = P("other@example.org");
const signers = { School: { name: "A Leader", email: "leader@acorn.test" }, Wildflower: { name: "A Partner", email: "partner@wf.test" } };

await check("only administrators manage templates; signer roles come from SignWell; others don't see SignWell ids", async () => {
  await rejects(s.saveTemplate(tl.userId, "membership", { title: "Membership agreement", signwellTemplateId: "tmplMEMBER1" }), /administrators/, 403);
  await rejects(s.saveTemplate(admin.userId, "membership", { title: "Membership agreement", signwellTemplateId: "tmplNOTFOUND" }), /can't find/, 404);
  const t = await s.saveTemplate(admin.userId, "membership", { title: "Membership agreement", signwellTemplateId: "https://www.signwell.com/app/templates/tmplMEMBER1", placeholders: "Ignored", schoolNameField: "school_name" });
  assert.deepEqual(t.templates[0].placeholders, ["School", "Wildflower"]);
  assert.equal(t.templates[0].signwellTemplateId, "tmplMEMBER1");
  await s.saveTemplate(admin.userId, "photo-release", { title: "Photo release", signwellTemplateId: "tmplPHOTO22", sentBy: "school" });
  const mine = await s.listTemplates(tl.userId);
  assert.equal(mine.canEdit, false);
  assert.equal((mine.templates[0] as any).signwellTemplateId, undefined);
  assert.equal(mine.testMode, true);
});

let reqId = "";
await check("a school member can't send Wildflower's agreement, and only sees the school-sent ones", async () => {
  const l = await s.listRequests(tl.userId, "sup-a");
  assert.deepEqual(l.templates.map((t) => t.key), ["photo-release"]);
  assert.equal(l.canSendAll, false);
  await rejects(s.send(tl, { schoolKey: "sup-a", templateKey: "membership", signers }), /Wildflower sends/, 403);
  await rejects(s.send(tl, { schoolKey: "sup-b", templateKey: "photo-release", signers }), /own school/, 403);
  await rejects(s.listRequests(other.userId, "sup-a"), /own school/, 403);
});

await check("the support team sends it from the SignWell template, in test mode, with the school's name filled in", async () => {
  await rejects(s.send(staff, { schoolKey: "sup-a", templateKey: "membership", signers: { School: signers.School } }), /Wildflower/, 400);
  calls.length = 0;
  const r = await s.send(staff, { schoolKey: "sup-a", schoolName: "Acorn", templateKey: "membership", signers });
  reqId = r.request.id;
  assert.equal(r.request.title, "Acorn: Membership agreement");
  assert.equal(r.request.status, "sent");
  const c = calls.find((x) => x.url.endsWith("/document_templates/documents"))!;
  assert.equal(c.headers["X-Api-Key"], "test-key");
  assert.equal(c.body.test_mode, true);
  assert.equal(c.body.template_id, "tmplMEMBER1");
  assert.deepEqual(c.body.template_fields, [{ api_id: "school_name", value: "Acorn" }]);
  assert.deepEqual(c.body.recipients.map((x: any) => x.placeholder_name), ["School", "Wildflower"]);
  const l = await s.listRequests(tl.userId, "sup-a");
  assert.equal(l.requests.length, 1, "the school's people see it");
});

await check("on staging, agreements only go to addresses on the test list", async () => {
  process.env.MW_STAGING = "1"; process.env.STAGING_ALLOWED_EMAILS = "leader@acorn.test";
  try { await rejects(s.send(staff, { schoolKey: "sup-a", templateKey: "membership", signers }), /staging/, 400); }
  finally { delete process.env.MW_STAGING; delete process.env.STAGING_ALLOWED_EMAILS; }
});

await check("a webhook needs SignWell's signature; then the document is read from SignWell", async () => {
  const [row] = await asSystem((q) => q("SELECT signwell_document_id FROM signature_requests WHERE id = $1", [reqId]));
  const docId = row.signwell_document_id;
  docs[docId].recipients[0].signed_at = "2026-12-13T10:00:00Z";
  const event = { type: "document_signed", time: 1765620000 };
  assert.equal((await s.webhook({ event: { ...event, hash: "bad" }, data: { object: { id: docId } } })).status, 401);
  const hash = createHmac("sha256", "hook-123").update(`${event.type}@${event.time}`).digest("hex");
  assert.equal((await s.webhook({ event: { ...event, hash }, data: { object: { id: docId, status: "Completed" } } })).status, 200);
  const r = (await s.refresh(tl.userId, reqId)).request;
  assert.equal(r.status, "signed", "the payload's own status is not trusted");
  assert.equal(r.recipients[0].status, "signed");
});

await check("once everyone signs, the signed copy is filed in the school's documents and shared", async () => {
  const [row] = await asSystem((q) => q("SELECT signwell_document_id FROM signature_requests WHERE id = $1", [reqId]));
  docs[row.signwell_document_id].status = "Completed";
  calls.length = 0;
  const r = (await s.refresh(tl.userId, reqId)).request;
  assert.equal(r.status, "completed");
  assert.ok(r.completedAt);
  assert.match(r.signedFileUrl!, /drive\.google\.com\/file\/d\/signedfile/);
  assert.ok(calls.some((c) => c.url.includes("/upload/drive/v3/files")));
  const [d] = await asSystem((q) => q("SELECT * FROM school_documents WHERE school_key = 'sup-a' AND kind = 'file'"));
  assert.equal(d.title, "Acorn: Membership agreement (signed)");
  calls.length = 0;
  await s.refresh(tl.userId, reqId);
  assert.ok(!calls.some((c) => c.url.includes("/upload/")), "filed once");
  assert.equal((await s.signedPdf(tl.userId, reqId)).url, "https://files.signwell.test/signed.pdf");
});

await check("reminders and cancelling: the sender or the support team, and only while it's open", async () => {
  await rejects(s.remind(staff, reqId), /isn't waiting/, 409);
  const r = await s.send(staff, { schoolKey: "sup-a", schoolName: "Acorn", templateKey: "membership", signers });
  await rejects(s.remind(tl, r.request.id), /support team/, 403);
  assert.deepEqual(await s.remind(staff, r.request.id), { reminded: true });
  assert.equal((await s.cancel(staff, r.request.id)).request.status, "canceled");
});

await check("a failed send is marked failed", async () => {
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: any, init: any) => String(input).endsWith("/document_templates/documents") ? new Response("nope", { status: 422 }) : before(input, init)) as typeof fetch;
  try { await rejects(s.send(staff, { schoolKey: "sup-a", templateKey: "membership", signers }), /SignWell said no/, 502); }
  finally { globalThis.fetch = before; }
  const [f] = await asSystem((q) => q("SELECT status FROM signature_requests ORDER BY created_at DESC LIMIT 1"));
  assert.equal(f.status, "failed");
});

console.log(`\n${n} checks passed`);
process.exit(0);
