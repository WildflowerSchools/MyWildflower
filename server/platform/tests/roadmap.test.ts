// Roadmap and program staff: who can see, vote, comment and change what. Runs like service.test.ts
// (see README.md), with the same seeded users. It adds what it needs: a MyWildflower administrator
// (a stub mywildflower.users row when the test database has no mywildflower schema), email sign-in
// identities, and a program staff list. Run: DATABASE_URL=... npx tsx server/platform/tests/roadmap.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import * as r from "../roadmap/service";
import * as f from "../feedback/service";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const id = (email: string) => U.find((u) => u.email === email)!.id;
const tl = id("tl1@school.org"), staff = id("staff.member@wildflowerschools.org"), admin = id("tl2@other.org");

// tl2 plays the MyWildflower administrator (MyWildflower user 902), staff.member is program staff, tl1 is a TL.
await asSystem(async (q) => {
  await q("CREATE SCHEMA IF NOT EXISTS mywildflower");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.users (id integer PRIMARY KEY, is_admin boolean, deleted_at timestamptz)");
  await q("INSERT INTO mywildflower.users (id, is_admin) VALUES (901, false), (902, true), (903, false) ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin, deleted_at = NULL");
  for (const [sub, uid, email] of [["901", tl, "tl1@school.org"], ["902", admin, "tl2@other.org"], ["903", staff, "staff.member@wildflowerschools.org"]]) {
    await q(`INSERT INTO platform_identities (provider, subject, user_id, email, email_verified) VALUES ('email', $1, $2, $3, true)
             ON CONFLICT (provider, subject) DO UPDATE SET user_id = EXCLUDED.user_id, email = EXCLUDED.email, email_verified = true`, [sub, uid, email]);
  }
});

// The staff list comes from Field Guide (a stand-in here; see staff-list.test.ts for the copy itself).
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
let fgStaff: unknown[] = [];
setFieldGuideFetch((async () => new Response(JSON.stringify({ staff: fgStaff }), { status: 200, headers: { "content-type": "application/json" } })) as any);
await asSystem((q) => q("DELETE FROM program_staff"));

await check("only administrators update the staff list", () => rejects(r.syncProgramStaff(staff), /Only MyWildflower administrators/, 403));
await check("an empty staff list from Field Guide is refused", () => rejects(r.syncProgramStaff(admin), /empty/, 502));
await check("admin copies the staff list from Field Guide", async () => {
  fgStaff = [{ personId: "7", name: "Staff Member", emails: ["Staff.Member@wildflowerschools.org"] }];
  const s = await r.syncProgramStaff(admin);
  assert.equal(s.count, 1);
});
await check("access", async () => {
  assert.deepEqual(await r.access(admin), { canView: true, canManage: true, isAdmin: true, isProgramStaff: false });
  assert.deepEqual(await r.access(staff), { canView: true, canManage: false, isAdmin: false, isProgramStaff: true });
  assert.deepEqual(await r.access(tl), { canView: false, canManage: false, isAdmin: false, isProgramStaff: false });
});

const list = await r.listItems(staff);
const a2 = list.items.find((i) => i.code === "A2")!;
await check("seeded from the plan", () => { assert.ok(list.items.length >= 48); assert.equal(a2.title, "Bookkeeping"); assert.equal(list.canManage, false); });
await check("a TL sees nothing", () => rejects(r.listItems(tl), /program staff/, 403));
await check("a TL cannot vote or comment", async () => {
  await rejects(r.vote(tl, a2.id, 1), /program staff/, 403);
  await rejects(r.addComment({ userId: tl, email: "tl1@school.org" }, a2.id, "hi"), /program staff/, 403);
});
await check("votes: one each, change, take back", async () => {
  await r.vote(admin, a2.id, -1); await r.vote(admin, a2.id, 0);
  let v = await r.vote(staff, a2.id, 1);
  assert.equal(v.votes.mine, 1);
  v = await r.vote(staff, a2.id, -1);
  assert.deepEqual([v.votes.up, v.votes.down, v.votes.mine], [0, 1, -1]);
  v = await r.vote(staff, a2.id, 0);
  assert.equal(v.votes.down, 0);
});
const c = await r.addComment({ userId: staff, email: "staff.member@wildflowerschools.org", name: "Staff" }, a2.id, "Useful");
await check("comment shows on the item", async () => assert.ok((await r.getItem(admin, a2.id)).comments.some((x) => x.id === c.id && !x.mine)));
await check("program staff cannot change items", () => rejects(r.updateItem(staff, a2.id, { status: "building" }), /Only MyWildflower administrators/, 403));
await check("admin changes and adds items", async () => {
  assert.equal((await r.updateItem(admin, a2.id, { status: "building" })).status, "building");
  const x = await r.createItem(admin, { area: "X", title: "Test item", priority: "now" });
  assert.equal(x.code, null);
  await rejects(r.createItem(admin, { area: "Q", title: "x" }), /Area must be/, 400);
});
await check("program staff read the feedback queue, cannot link", async () => {
  const note = await f.createFeedback({ userId: tl, email: "tl1@school.org" }, { source: "mywildflower", category: "suggestion", message: "roadmap test" });
  const q = await f.listFeedback(staff, { search: "roadmap test" });
  assert.ok(q.canSeeAll && q.items.some((i) => i.id === note.id));
  await rejects(f.updateFeedback(staff, note.id, { roadmapItemId: a2.id }), /Only MyWildflower administrators/, 403);
  const linked = await f.updateFeedback(admin, note.id, { roadmapItemId: a2.id });
  assert.equal(linked.roadmapItem?.code, "A2");
  assert.ok((await r.getItem(staff, a2.id)).feedback.some((x) => x.id === note.id));
  assert.equal((await f.listFeedback(tl, { search: "roadmap test" })).canSeeAll, false);
});
await check("comments: only the author or an admin deletes", async () => {
  await rejects(r.deleteComment(tl, c.id), /No such comment/, 404);
  assert.deepEqual(await r.deleteComment(admin, c.id), { deleted: true });
});
await check("leaving the staff list ends access", async () => {
  fgStaff = [{ personId: "8", name: "Someone Else", emails: ["someone.else@wildflowerschools.org"] }];
  await r.syncProgramStaff(admin);
  await rejects(r.listItems(staff), /program staff/, 403);
});

console.log(`${n} roadmap checks passed`);
process.exit(0);
