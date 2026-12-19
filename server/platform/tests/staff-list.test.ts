// The Wildflower staff list (server/platform/staffList.ts, sql/038_staff_list.sql): copied from Field Guide (a stand-in
// here; nothing leaves the machine), kept when Field Guide fails or answers with nothing, and read by wf_is_staff(),
// wf_is_program_staff(), facilities sharing and the state card refresh. Runs like service.test.ts (see README.md), with
// support, calendar and menu fixtures. Run: DATABASE_URL=... npx tsx server/platform/tests/staff-list.test.ts

import assert from "node:assert/strict";
import { facilityProject, cleanupFacilities } from "./facilities-fixture";
import express from "express";
import { asSystem, asUser, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import * as staff from "../staffList";
import * as svc from "../facilities/service";
import * as deal from "../facilities/deal";
import { setMailer } from "../mail";
import { syncProgramStaff } from "../roadmap/service";
import { stateCardsRouter } from "../statecards/index";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp) => { try { await p; } catch (e: any) { assert.match(e.message, re); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";

const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const id = (email: string) => U.find((u) => u.email === email)!.id;
const tl = id("tl1@school.org"), other = id("tl2@other.org"), member = id("staff.member@wildflowerschools.org");
// Verified sign-ins for everyone (Google identities here, so the email sign-in rows other tests set up are left
// alone). The staff member's is on the Wildflower domain, which no longer counts by itself.
await asSystem(async (q) => {
  for (const [sub, uid, email, hd] of [["staff-test-1", tl, "tl1@school.org", null], ["staff-test-2", other, "tl2@other.org", null],
    ["staff-test-3", member, "staff.member@wildflowerschools.org", "wildflowerschools.org"]]) {
    await q(`INSERT INTO platform_identities (provider, subject, user_id, email, email_verified, hosted_domain) VALUES ('google', $1, $2, $3, true, $4)
             ON CONFLICT (provider, subject) DO UPDATE SET user_id = EXCLUDED.user_id, email = EXCLUDED.email, email_verified = true, hosted_domain = EXCLUDED.hosted_domain`, [sub, uid, email, hd]);
  }
  await q("DELETE FROM program_staff");
});

let answer: () => Response | Promise<Response> = () => new Response("{}", { status: 200 });
const calls: { url: string; auth: string | null; actingFor: string | null }[] = [];
setFieldGuideFetch((async (url: string, init: any) => {
  const h = new Headers(init?.headers);
  calls.push({ url, auth: h.get("authorization"), actingFor: h.get("x-acting-for") });
  return answer();
}) as any);
const json = (o: unknown, status = 200) => () => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const isStaff = (u: string) => asUser(u, async (q) => (await q<{ s: boolean; p: boolean }>("SELECT wf_is_staff() AS s, wf_is_program_staff() AS p"))[0]);

await check("a Wildflower-domain sign-in is not staff unless it is on the list", async () => {
  assert.deepEqual(await isStaff(member), { s: false, p: false });
  assert.equal(await staff.isStaffUser(member), false);
  assert.equal(await staff.isStaffEmail("staff.member@wildflowerschools.org"), false);
});

await check("the list is copied from Field Guide, every address of every person", async () => {
  answer = json({ staff: [
    { personId: "fg-1", name: "Sam Staff", emails: ["Staff.Member@WildflowerSchools.org", "sam.personal@example.org"] },
    { personId: "fg-2", name: "Tess Leader", emails: ["tl2@other.org"] },
    { personId: "fg-3", name: "No address", emails: [] },
  ] });
  const r = await staff.syncStaffFromFieldGuide();
  assert.equal(r.count, 3); assert.equal(r.people, 2);
  const last = calls[calls.length - 1];
  assert.equal(last.url, "https://fieldguide.test/api/integrations/mywildflower/v1/staff");
  assert.equal(last.auth, "Bearer test-token"); assert.equal(last.actingFor, null);
  const rows = await asSystem((q) => q("SELECT email, fg_person_id, name FROM program_staff ORDER BY email"));
  assert.deepEqual(rows.map((x: any) => x.email), ["sam.personal@example.org", "staff.member@wildflowerschools.org", "tl2@other.org"]);
  assert.equal(rows[0].fg_person_id, "fg-1");
});

await check("wf_is_staff and wf_is_program_staff now mean: on the list", async () => {
  assert.deepEqual(await isStaff(member), { s: true, p: true });
  assert.deepEqual(await isStaff(other), { s: true, p: true });
  assert.deepEqual(await isStaff(tl), { s: false, p: false });
  assert.equal(await staff.isStaffUser(member), true);
  assert.equal(await staff.isStaffEmail("SAM.personal@example.org"), true);
  assert.equal(await staff.isStaffEmail("tl1@school.org"), false);
});

await check("an unverified sign-in with a listed address is not staff", async () => {
  const [u] = await asSystem((q) => q<{ id: string }>("INSERT INTO users (email) VALUES ('unverified.staff.test@example.org') ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id"));
  await asSystem((q) => q(`INSERT INTO platform_identities (provider, subject, user_id, email, email_verified) VALUES ('dev', 'unverified-staff-test', $1, 'sam.personal@example.org', false)
                           ON CONFLICT (provider, subject) DO NOTHING`, [u.id]));
  assert.equal(await staff.isStaffUser(u.id), false);
});

const keeps = async (why: string, make: typeof answer, re: RegExp) => {
  answer = make;
  const before = await asSystem((q) => q("SELECT email FROM program_staff ORDER BY email"));
  await rejects(staff.syncStaffFromFieldGuide(), re);
  await staff.runStaffSync(); // the scheduled copy logs and carries on
  const after = await asSystem((q) => q("SELECT email FROM program_staff ORDER BY email"));
  assert.deepEqual(after, before, why);
  assert.equal(after.length, 3);
};
await check("an empty answer keeps the old list", () => keeps("empty", json({ staff: [] }), /empty/));
await check("an answer with no usable addresses keeps the old list", () => keeps("no addresses", json({ staff: [{ personId: "x", emails: ["not an address"] }] }), /no usable addresses/));
await check("an unexpected answer keeps the old list", () => keeps("shape", json({ people: [] }), /expected form/));
await check("a Field Guide error keeps the old list", () => keeps("500", json({ error: "boom" }, 500), /boom/));
await check("Field Guide unreachable keeps the old list", () => keeps("down", () => { throw new Error("offline"); }, /could not be reached/));
await check("replacing with an empty list is refused", () => rejects(staff.replaceStaffList([]), /empty/));

await check("people dropped from Field Guide's list lose staff at the next copy", async () => {
  answer = json({ staff: [{ personId: "fg-1", name: "Sam Staff", emails: ["staff.member@wildflowerschools.org"] }] });
  const r = await staff.syncStaffFromFieldGuide();
  assert.deepEqual(r.removed.sort(), ["sam.personal@example.org", "tl2@other.org"]);
  assert.deepEqual(await isStaff(other), { s: false, p: false });
  assert.deepEqual(await isStaff(member), { s: true, p: true });
});

await check("only administrators can ask for a copy now", () => rejects(syncProgramStaff(member), /Only MyWildflower administrators/));

await check("state cards: refresh from Field Guide is for staff only", async () => {
  const app = express();
  app.use((req: any, _res, next) => {
    const uid = req.get("x-user");
    req.user = uid ? { dbUserId: uid, claims: { sub: "t", email: "t@x.org" }, expires_at: 0, isStaff: true } : undefined;
    req.isAuthenticated = () => !!uid;
    next();
  });
  app.use("/api/state-cards", stateCardsRouter());
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  try {
    const before = calls.length;
    // The session's isStaff flag is not trusted: the list decides, at the time of the request.
    const r = await fetch(`${base}/api/state-cards/licensing/MN?refresh=1`, { headers: { "x-user": tl } });
    assert.equal(r.status, 403);
    assert.match((await r.json()).message, /Only Wildflower staff/);
    assert.equal(calls.length, before, "Field Guide was not asked");
    assert.equal((await fetch(`${base}/api/state-cards/licensing/MN?refresh=1`)).status, 401);
    answer = () => { throw new Error("offline"); };
    const s = await fetch(`${base}/api/state-cards/licensing/MN?refresh=1`, { headers: { "x-user": member } });
    assert.notEqual(s.status, 403); // staff get past the check (Field Guide is down here, so the card itself may fail)
    assert.ok(calls.length > before, "staff refresh asked Field Guide");
  } finally { srv.close(); }
});

await check("facilities: only listed staff see a shared letter and the school’s analysis stays private", async () => {
  const p = await facilityProject(tl, { name: "Staff list test", sample: true });
  await rejects(svc.getProject(member, p.id), /No facilities project/);
  setMailer(async () => {});
  await deal.saveLoi(tl, p.id, { body: "Letter from the school" }, "web");
  await deal.shareLoiWithSupport(tl, p.id, "web");
  assert.equal((await deal.listLois(member, p.id))[0].body, "Letter from the school");
  await rejects(svc.getProject(member, p.id), /current Teacher Leader/);
  await rejects(deal.listLois(other, p.id), /No facilities project/); // was staff a moment ago, now off the list
});

await cleanupFacilities();
await asSystem(async (q) => {
  await q("DELETE FROM program_staff");
  await q("DELETE FROM platform_identities WHERE subject LIKE 'staff-test-%' OR subject = 'unverified-staff-test'");
  await q("DELETE FROM users WHERE email = 'unverified.staff.test@example.org'");
});
console.log(`\n${n} checks passed`);
process.exit(0);
