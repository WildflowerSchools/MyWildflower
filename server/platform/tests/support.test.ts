// Support@: who can open, see, reply to and change requests, internal notes, the owner emails, and a
// school's reply reopening its request. Runs like board.test.ts (see README.md), with the same seeded
// users; adds stub mywildflower users, people links and schools, and one more person at another school.
// Run: DATABASE_URL=... npx tsx server/platform/tests/support.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setMailer, type Mail } from "../mail";
import * as s from "../support/service";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const sent: Mail[] = [];
setMailer(async (m) => { sent.push(m); });

await asSystem(async (q) => {
  await q("INSERT INTO users (email) VALUES ('other@example.org') ON CONFLICT (email) DO NOTHING");
  await q("CREATE SCHEMA IF NOT EXISTS mywildflower");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.users (id integer PRIMARY KEY, is_admin boolean, deleted_at timestamptz)");
  for (const c of ["email text", "person_id integer"]) await q(`ALTER TABLE mywildflower.users ADD COLUMN IF NOT EXISTS ${c}`);
  await q("CREATE TABLE IF NOT EXISTS mywildflower.schools (id integer PRIMARY KEY, external_identifier text, name text, deleted_at timestamptz)");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.school_relationships (id serial PRIMARY KEY, person_id integer, school_id integer, end_date date, deleted_at timestamptz)");
  await q(`INSERT INTO mywildflower.users (id, is_admin, email, person_id) VALUES
      (901, false, 'tl1@school.org', 7001), (902, true, 'tl2@other.org', 7002), (903, false, 'staff.member@wildflowerschools.org', 7003), (904, false, 'other@example.org', 7004)
    ON CONFLICT (id) DO UPDATE SET is_admin = EXCLUDED.is_admin, email = EXCLUDED.email, person_id = EXCLUDED.person_id, deleted_at = NULL`);
  await q("INSERT INTO mywildflower.schools (id, external_identifier, name) VALUES (8001, 'sup-a', 'Acorn'), (8002, 'sup-b', 'Birch') ON CONFLICT (id) DO NOTHING");
  await q("DELETE FROM mywildflower.school_relationships WHERE school_id IN (8001, 8002)");
  await q("INSERT INTO mywildflower.school_relationships (person_id, school_id) VALUES (7001, 8001), (7004, 8002)");
  await q("INSERT INTO mywildflower.school_relationships (person_id, school_id, end_date) VALUES (7004, 8001, '2020-06-30')");
  const U = await q<{ id: string; email: string }>("SELECT id, email FROM users");
  for (const [sub, email, hd] of [["901", "tl1@school.org", null], ["902", "tl2@other.org", null], ["903", "staff.member@wildflowerschools.org", "wildflowerschools.org"], ["904", "other@example.org", null]]) {
    await q(`INSERT INTO platform_identities (provider, subject, user_id, email, email_verified, hosted_domain) VALUES ('email', $1, $2, $3, true, $4)
             ON CONFLICT (provider, subject) DO UPDATE SET user_id = EXCLUDED.user_id, email = EXCLUDED.email, email_verified = true, hosted_domain = EXCLUDED.hosted_domain`,
      [sub, U.find((u) => u.email === email)!.id, email, hd]);
  }
  await q("DELETE FROM support_requests WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM support_owners");
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): s.Person => ({ userId: U.find((u) => u.email === email)!.id, email, name: email.split("@")[0] });
const tl = P("tl1@school.org"), admin = P("tl2@other.org"), staff = P("staff.member@wildflowerschools.org"), other = P("other@example.org");

await check("who's who: school members and the support team", async () => {
  const me = await s.whoAmI(tl.userId);
  assert.deepEqual(me.schoolKeys, ["sup-a"]);
  assert.equal(me.isTeam, false);
  assert.equal((await s.whoAmI(admin.userId)).isTeam, true, "administrators are on the team");
  assert.equal((await s.whoAmI(staff.userId)).isTeam, true, "Wildflower staff are on the team");
  assert.deepEqual((await s.whoAmI(other.userId)).schoolKeys, ["sup-b"], "an ended relationship doesn't count");
});

await check("only administrators set topic owners; the team reads them", async () => {
  await rejects(s.setOwner(tl.userId, "finance", { email: "fin@example.org" }), /Only the support team|administrators/, 403);
  await rejects(s.setOwner(staff.userId, "finance", { email: "fin@example.org" }), /administrators/, 403);
  await s.setOwner(admin.userId, "finance", { email: "Fin@Example.org", name: "Finance desk" });
  const o = await s.setOwner(admin.userId, "default", { email: "help@example.org" });
  assert.equal(o.owners.find((x) => x.topic === "finance")!.email, "fin@example.org");
  assert.equal((await s.listOwners(staff.userId)).canEdit, false);
  await rejects(s.listOwners(tl.userId), /support team/, 403);
});

let reqId = "";
await check("a school member asks for help; the topic owner is emailed", async () => {
  sent.length = 0;
  await rejects(s.createRequest(tl, { schoolKey: "sup-b", topic: "finance", title: "x", body: "y" }), /own school/, 403);
  await rejects(s.createRequest(tl, { schoolKey: "sup-a", topic: "taxes", title: "x", body: "y" }), /what the request is about/, 400);
  const r = await s.createRequest(tl, { schoolKey: "sup-a", schoolName: "Acorn", topic: "finance", title: "Payroll question", body: "How do we set up payroll for a new hire?", shareWithNetwork: "yes" });
  reqId = r.id;
  assert.equal(r.status, "new");
  assert.equal(r.shareWithNetwork, "yes");
  await rejects(s.createRequest(tl, { schoolKey: "sup-a", topic: "finance", title: "x", body: "y", shareWithNetwork: "maybe" }), /yes, no or not sure/, 400);
  assert.ok(r.number > 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "fin@example.org");
  assert.match(sent[0].subject, /Payroll question/);
  assert.match(sent[0].text, /Share with the network: Yes/);
  sent.length = 0;
  await s.createRequest(tl, { schoolKey: "sup-a", topic: "board", title: "Board term", body: "When do terms end?" });
  assert.equal(sent[0].to, "help@example.org", "no owner for the topic: the default owner");
});

await check("others can't see a school's requests; the team sees all", async () => {
  assert.equal((await s.listRequests(other.userId)).total, 0);
  await rejects(s.getRequest(other.userId, reqId), /No such request/, 404);
  await rejects(s.addMessage(other, reqId, { body: "hi" }), /No such request/, 404);
  assert.equal((await s.listRequests(tl.userId)).total, 2);
  assert.ok((await s.listRequests(staff.userId, { schoolKey: "sup-a" })).total >= 2);
  assert.equal((await s.listRequests(staff.userId, { topic: "finance", schoolKey: "sup-a" })).total, 1);
});

await check("the team assigns, replies (the school is emailed) and keeps internal notes", async () => {
  sent.length = 0;
  await s.updateRequest(staff, reqId, { status: "in_progress", assignedEmail: "Fin@Example.org" });
  assert.equal(sent.at(-1)!.to, "fin@example.org", "the new assignee hears");
  sent.length = 0;
  await s.addMessage(staff, reqId, { body: "Only for us: check their Gusto setup.", internal: true });
  assert.equal(sent.length, 0, "internal notes email nobody");
  const r = await s.addMessage(staff, reqId, { body: "Here is how: start in Gusto…" });
  assert.equal(sent.at(-1)!.to, "tl1@school.org");
  assert.equal(r.messages.filter((m) => m.internal).length, 1);
  const schoolView = await s.getRequest(tl.userId, reqId);
  assert.equal(schoolView.messages.length, 1, "the school doesn't see internal notes");
  assert.equal(schoolView.messages[0].fromTeam, true);
  assert.equal(schoolView.assignedEmail, "fin@example.org");
});

await check("a school can't assign, write internal notes, or set other statuses", async () => {
  await rejects(s.updateRequest(tl, reqId, { assignedEmail: "x@example.org" }), /Only the support team/, 403);
  await rejects(s.updateRequest(tl, reqId, { status: "waiting_on_school" }), /mark its request done/, 403);
  await rejects(s.addMessage(tl, reqId, { body: "secret", internal: true }), /internal notes/, 403);
});

await check("waiting on the school: the school's reply puts it back in the queue and emails the assignee", async () => {
  await s.updateRequest(staff, reqId, { status: "waiting_on_school" });
  sent.length = 0;
  const r = await s.addMessage(tl, reqId, { body: "Thanks, we did that. Next question…" });
  assert.equal(r.status, "in_progress");
  assert.equal(sent.at(-1)!.to, "fin@example.org");
  assert.equal(r.messages.at(-1)!.fromTeam, false);
});

await check("the school marks it done and can reopen it", async () => {
  const done = await s.updateRequest(tl, reqId, { status: "done" });
  assert.equal(done.status, "done");
  assert.ok(done.doneAt);
  assert.equal((await s.listRequests(tl.userId)).total, 1, "done requests leave the default list");
  assert.equal((await s.listRequests(tl.userId, { status: "all" })).total, 2);
  const again = await s.updateRequest(tl, reqId, { status: "new" });
  assert.equal(again.doneAt, null);
});

console.log(`\n${n} checks passed`);
process.exit(0);
