// Sharing a board document with the network, through the real Library code: it is published at once, sits in the staff
// queue while it is up, and staff keeping it or taking it down, or the board stopping, each do what they say. Google is
// a stand-in; nothing reaches the network. Runs after board.test.ts, the same way (see README.md).
// Run: DATABASE_URL=... npx tsx server/platform/tests/board-sharing.test.ts

import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "library@example.org", private_key: privateKey });
delete process.env.OPENAI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.GOOGLE_SHARED_DRIVE_ID;
const PRIVATE = "privatefile0000000000000";
globalThis.fetch = (async (input: any) => {
  const url = String(input?.url ?? input);
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  if (url.includes("oauth2.googleapis.com/token")) return json({ access_token: "stand-in", expires_in: 3600 });
  const file = /drive\/v3\/files\/([A-Za-z0-9_-]+)(\/export)?/.exec(url);
  if (file?.[2]) return new Response("<html><body><h1>Conflict of interest</h1><p>Directors say when they have one.</p></body></html>", { headers: { "content-type": "text/html" } });
  if (file) return file[1] === PRIVATE ? json({}, 404) : json({ id: file[1], name: "Policy", mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-10-01T00:00:00Z", webViewLink: `https://docs.google.com/document/d/${file[1]}/edit` });
  throw new Error(`no network in tests: ${url}`);
}) as typeof fetch;

const { asSystem, migratePlatform } = await import("../db");
const b = await import("../board/service");
const share = await import("../board/share");
const { migrateWisdom } = await import("../../wisdom/db/migrate");
const { seed } = await import("../../wisdom/db/seed");
const { eq, getDb, items, placements, subjobs } = await import("../../wisdom/db/index");
const { approveContribution, declineContribution, waitingWhere } = await import("../../wisdom/api/routes/native");
const { markReviewed } = await import("../../wisdom/api/services/stewardship");
const { shareBoardDocument, sharedDocumentStatus, withdrawSharedDocument } = await import("../../wisdom/mount");

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await migrateWisdom();
await seed();
await getDb().delete(items).where(eq(items.sourceKind, "native"));
const [u] = await asSystem((q) => q<{ id: string }>("SELECT id FROM users WHERE email = 'tl1@school.org'"));
const [s] = await asSystem((q) => q<{ id: string }>("SELECT id FROM users WHERE email = 'staff.member@wildflowerschools.org'"));
const tl: import("../board/service").Actor = { userId: u.id, email: "tl1@school.org", source: "web" };
const staff: import("../board/service").Actor = { userId: s.id, email: "staff.member@wildflowerschools.org", source: "web" };
await asSystem((q) => q("INSERT INTO feature_flag_members (flag_key, mw_user_id) VALUES ('board', 901) ON CONFLICT DO NOTHING"));
await asSystem((q) => q("DELETE FROM board_boards WHERE name = 'Test board Sharing'"));
const boardId = (await b.createBoard(tl, { name: "Test board Sharing", fgSchoolId: randomUUID(), state: "ma", stage: "open", firstSchoolYear: 2020 })).board.id;
const add = (title: string, url: string, extra: object = {}) => b.saveDocument(tl, boardId, { title, url, ...extra });
const docUrl = (id: string) => `https://docs.google.com/document/d/${id}/edit`;
const doc = await add("COI policy", docUrl("policyfile00000000000001"), { policyKey: "coi" });
const listed = async (id: string) => (await share.listDocuments(tl, boardId)).documents.find((d) => d.id === id)!;
const waiting = async () => (await getDb().select({ id: items.id }).from(items).where(waitingWhere())).map((r) => r.id);
const itemOf = async (id: string) => (await listed(id)).shared!.path!.split("/").pop()!;

await check("without the Library there is no offer to share, and trying is refused", async () => {
  assert.equal((await share.listDocuments(tl, boardId)).canShare, false);
  await rejects(share.shareDocument(tl, boardId, doc.id), /isn't turned on/, 400);
});

let features = ["library"];
const who = (email: string) => ({ mwUserId: 901, email, name: "Robin Example", isAdmin: false, features });
share.setLibrarySharing({
  available: async () => features.includes("library"),
  publish: (email, d) => shareBoardDocument(who(email), d),
  withdraw: withdrawSharedDocument, status: sharedDocumentStatus,
});

await check("someone without the Library is not offered it", async () => {
  features = [];
  assert.equal((await share.listDocuments(tl, boardId)).canShare, false);
  features = ["library"];
  assert.equal((await share.listDocuments(tl, boardId)).canShare, true);
});
await check("only someone who can change the board may share", async () => {
  await b.updateBoard(tl, boardId, { shareWithWildflower: true });
  await rejects(share.shareDocument(staff, boardId, doc.id), /read a shared board/, 403);
});
await check("a shared document is up at once, in its place on the map, and in the staff queue", async () => {
  await share.shareDocument(tl, boardId, doc.id);
  const id = await itemOf(doc.id);
  const [it] = await getDb().select().from(items).where(eq(items.id, id));
  assert.equal(it!.status, "published"); assert.equal(it!.awaitingLook, true); assert.equal(it!.title, "COI policy");
  assert.match(it!.bodyText ?? "", /Directors say/); assert.match(it!.description ?? "", /Test board Sharing/);
  const [pl] = await getDb().select({ key: subjobs.key }).from(placements).innerJoin(subjobs, eq(subjobs.id, placements.subjobId)).where(eq(placements.itemId, id));
  assert.equal(pl!.key, "board.policies");
  assert.deepEqual(await waiting(), [id]);
});
await check("sharing twice, or changing the link while it is shared, is refused", async () => {
  await rejects(share.shareDocument(tl, boardId, doc.id), /already shared/, 400);
  await rejects(b.saveDocument(tl, boardId, { id: doc.id, url: docUrl("another00000000000000001") }), /Stop sharing/, 400);
  const twin = await add("Same file", docUrl("policyfile00000000000001"));
  await rejects(share.shareDocument(tl, boardId, twin.id), /already in the Library/, 400);
});
await check("its author saying it stands leaves it in the staff queue; staff keeping it takes it out", async () => {
  const id = await itemOf(doc.id);
  await markReviewed(id, "Robin Example", null, { staff: false });
  assert.deepEqual(await waiting(), [id]);
  await approveContribution(id, { subjobKeys: ["board.policies"], stages: [], copyToWisdom: false }, "Staff");
  assert.deepEqual(await waiting(), []);
  assert.equal((await listed(doc.id)).shared!.state, "live");
});
await check("the board can stop sharing and share again", async () => {
  const id = await itemOf(doc.id);
  await share.unshareDocument(tl, boardId, doc.id);
  assert.equal((await sharedDocumentStatus([id]))[id]!.status, "retired");
  assert.equal((await listed(doc.id)).shared, null);
  await share.shareDocument(tl, boardId, doc.id);
  assert.notEqual(await itemOf(doc.id), id);
});
await check("staff taking it down shows on the board's page, and it can't simply be shared again", async () => {
  const id = await itemOf(doc.id);
  await declineContribution(id, "It names a family.", "Staff");
  assert.deepEqual((await listed(doc.id)).shared, { state: "taken_down", note: "It names a family." });
  assert.deepEqual(await waiting(), []);
  await rejects(share.shareDocument(tl, boardId, doc.id), /took this document out.*names a family/, 400);
});
await check("files the Library can't read, and links that aren't Google files, are refused and leave nothing behind", async () => {
  const count = async () => (await getDb().select({ id: items.id }).from(items).where(eq(items.sourceKind, "native"))).length;
  const before = await count();
  const locked = await add("Locked", docUrl(PRIVATE)); const other = await add("Elsewhere", "https://example.org/bylaws.pdf");
  await rejects(share.shareDocument(tl, boardId, locked.id), /needs access/, 400);
  await rejects(share.shareDocument(tl, boardId, other.id), /Only Google/, 400);
  assert.equal(await count(), before);
});
await check("removing a shared document from the board also takes it out of the Library", async () => {
  const d = await add("Minutes", docUrl("minutesfile0000000000001"), { kind: "minutes" });
  await share.shareDocument(tl, boardId, d.id);
  const id = await itemOf(d.id);
  await share.deleteDocument(tl, boardId, d.id);
  assert.equal((await sharedDocumentStatus([id]))[id]!.status, "retired");
  assert.equal(await listed(d.id), undefined);
});
await check("the board's list still opens when the Library can't answer", async () => {
  share.setLibrarySharing({ available: async () => { throw new Error("down"); }, publish: async () => null, withdraw: async () => {}, status: async () => { throw new Error("down"); } });
  const r = await share.listDocuments(tl, boardId);
  assert.ok(r.documents.length > 0); assert.equal(r.canShare, false);
});
console.log(`${n} checks passed`);
process.exit(0);
