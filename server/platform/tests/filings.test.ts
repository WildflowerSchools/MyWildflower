// Filing hand-offs: only the school's people see or change its filings; questions start from what Field Guide, the
// school's facts and earlier filings know; recording a filing saves it here and as a school fact in Field Guide (a
// stand-in here; nothing leaves the machine), keeps other entries of a list fact, and saves here only when Field Guide
// refuses or can't be reached; the support team keeps the government links.
// Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/filings.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";

const f = await import("../filings/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): f.Person => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), other = P("other@example.org"), staff = P("staff.member@wildflowerschools.org");
const FG_SCHOOL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
await asSystem(async (q) => {
  await q("DELETE FROM school_filings WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM school_filing_settings WHERE school_key IN ('sup-a', 'sup-b')");
  await q("DELETE FROM filing_links WHERE label LIKE 'Test %'");
  await q("DELETE FROM board_boards WHERE school_name IN ('Acorn', 'Wildflower Acorn')");
  const [b] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Filings test board', 'Acorn', 'tl1@school.org', $1) RETURNING id", [FG_SCHOOL]);
  await q("INSERT INTO board_members (board_id, email, kind, access, status) VALUES ($1, 'tl1@school.org', 'teacher_leader', 'manage', 'active') ON CONFLICT (board_id, email) DO UPDATE SET kind = 'teacher_leader', access = 'manage', status = 'active'", [b.id]);
  await q("INSERT INTO staff_settings (school_key, payroll) VALUES ('sup-a', '{\"system\":\"gusto\"}') ON CONFLICT (school_key) DO UPDATE SET payroll = EXCLUDED.payroll");
});

// A small Field Guide: the school record and its facts.
const store = new Map<string, { inForce: any; working: any }>();
store.set("capacity", { inForce: { value: 24, status: "decided" }, working: null });
store.set("dayHours", { inForce: null, working: { value: "8:30 to 3:00" } });
store.set("publicFunding", { inForce: { value: [{ status: "approved", name: "City scholarship", number: "S-9" }], status: "decided" }, working: null });
let mode: "ok" | "down" | "refuse" | "unlinked" = "ok";
let state: string | null = "MN";
const sent: Array<{ method: string; path: string; body: any; actingFor: string | null }> = [];
const list = () => [...store.entries()].map(([key, v]) => ({ key, inForce: v.inForce, working: v.working }));
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string, init: any) => {
  const path = url.replace("https://fieldguide.test/api/integrations/mywildflower/v1", "");
  const body = init?.body ? JSON.parse(init.body) : null;
  sent.push({ method: init?.method, path, body, actingFor: init?.headers?.["x-acting-for"] ?? null });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (mode === "down") throw new TypeError("fetch failed");
  if (mode === "refuse" && init?.method !== "GET") return json({ error: "not a teacher leader", code: "not_at_school" }, 403);
  if (path === `/schools/${FG_SCHOOL}`) {
    return json({ school: { id: FG_SCHOOL, name: "Acorn", state, legalEntity: { id: "e1", name: "Acorn Montessori Inc.", ein: null, fiscalYearEndMonth: 6 } },
      teacherLeaders: [{ name: "Tess Leader" }], board: [{ name: "Bo Ard", role: "Chair", current: true }, { name: "Old Member", role: null, current: false }],
      documents: [{ type: "Bylaws", link: "https://docs.example/bylaws", date: "2026-11-01" }] });
  }
  if (path === `/schools/${FG_SCHOOL}/facts` && init?.method === "GET") return json({ facts: list() });
  if (path === `/schools/${FG_SCHOOL}/facts` && init?.method === "PUT") {
    for (const [key, value] of Object.entries(body.facts)) {
      const v = store.get(key) ?? { inForce: null, working: null };
      v.working = JSON.stringify(value) === JSON.stringify(v.inForce?.value ?? null) ? null : { value };
      store.set(key, v);
    }
    return json({ changed: [], facts: list() });
  }
  if (path === `/schools/${FG_SCHOOL}/facts/settle`) {
    for (const key of body.keys) { const v = store.get(key); if (v?.working) { v.inForce = { value: v.working.value, status: "decided" }; v.working = null; } }
    return json({ settled: body.keys, unchanged: [], facts: list() });
  }
  return json({ error: `unexpected ${path}`, code: "unexpected" }, 500);
}) as any);

await check("only the school's people see its filings", async () => {
  await rejects(f.listFilings(other, "sup-a"), /people at this school/, 403);
  await rejects(f.getFiling(other, "sup-a", "ein"), /people at this school/, 403);
  await rejects(f.recordFiling(other, "sup-a", "ein", { status: "preparing" }), /people at this school/, 403);
  await rejects(f.getFiling(tl, "sup-a", "nothing"), /no such filing/, 404);
});

await check("the list: grouped, nothing started, later filings wait on earlier ones, Field Guide's entries count", async () => {
  const l = await f.listFilings(tl, "sup-a");
  assert.equal(l.state, "MN");
  assert.deepEqual(l.groups.map((g) => g.key), ["forming", "state", "licensing", "funding"]);
  const ein = l.groups[0].items.find((i) => i.key === "ein")!;
  assert.equal(ein.status, null);
  assert.deepEqual(ein.waitingOn, ["Incorporate as a nonprofit corporation"]);
  assert.equal(l.groups[0].items[0].waitingOn.length, 0);
});

await check("questions start from Field Guide, the school's facts and settings; missing lists the rest", async () => {
  const g = await f.getFiling(tl, "sup-a", "incorporation");
  const q = (id: string) => g.questions.find((x) => x.id === id)!;
  assert.equal(q("legalName").value, "Acorn Montessori Inc.");
  assert.equal(q("state").value, "Minnesota");
  assert.equal(q("directors").value, "Bo Ard (Chair)");
  assert.equal(q("incorporators").from, "Field Guide (teacher leaders)");
  assert.ok(g.missing.includes(q("registeredAgent").label));
  assert.ok(!g.missing.includes(q("members").label), "optional questions are never missing");
  assert.ok(g.links.state.some((l) => /sos\.mn\.gov/.test(l.url)));
  const lic = await f.getFiling(tl, "sup-a", "license");
  assert.equal(lic.questions.find((x) => x.id === "capacity")!.value, "24");
  assert.equal(lic.questions.find((x) => x.id === "hours")!.value, "8:30 to 3:00");
  assert.equal(lic.stateCard, "/library/state/MN/licensing");
  const emp = await f.getFiling(tl, "sup-a", "employer");
  assert.equal(emp.questions.find((x) => x.id === "payroll")!.value, "Gusto");
  assert.equal((await f.getFiling(tl, "sup-a", "exemption")).questions.find((x) => x.id === "bylaws")!.value, "https://docs.example/bylaws");
  assert.ok((await f.getFiling(tl, "sup-a", "ein")).links.federal.some((l) => /irs\.gov/.test(l.url)));
});

await check("answers: saved, unknown ones refused, an empty one goes back to what's known", async () => {
  await rejects(f.saveAnswers(tl, "sup-a", "incorporation", { answers: { nope: "x" } }), /isn't one of/, 400);
  let g = await f.saveAnswers(tl, "sup-a", "incorporation", { answers: { registeredAgent: "Tess Leader, 1 Main St", legalName: "Acorn School Inc." } });
  assert.equal(g.questions.find((x) => x.id === "registeredAgent")!.value, "Tess Leader, 1 Main St");
  const name = g.questions.find((x) => x.id === "legalName")!;
  assert.deepEqual([name.value, name.from, name.suggested], ["Acorn School Inc.", "You", "Acorn Montessori Inc."]);
  g = await f.saveAnswers(tl, "sup-a", "incorporation", { answers: { legalName: "" } });
  assert.equal(g.questions.find((x) => x.id === "legalName")!.value, "Acorn Montessori Inc.");
});

await check("recording: checked, saved here and as a decided fact in Field Guide, acting for the person", async () => {
  await rejects(f.recordFiling(tl, "sup-a", "incorporation", { status: "sent" }), /stands/, 400);
  await rejects(f.recordFiling(tl, "sup-a", "incorporation", { status: "filed" }), /date you filed/, 400);
  await rejects(f.recordFiling(tl, "sup-a", "incorporation", { status: "approved", filedOn: "2027-02-31" }), /real date/, 400);
  await rejects(f.recordFiling(tl, "sup-a", "incorporation", { status: "approved", filedOn: "2027-01-10", approvedOn: "2027-01-01" }), /before/, 400);
  await rejects(f.recordFiling(tl, "sup-a", "incorporation", { status: "approved", filedOn: "2027-01-10", link: "javascript:x" }), /https/, 400);
  await rejects(f.recordFiling(tl, "sup-a", "ein", { status: "approved", filedOn: "2027-01-20", number: "123" }), /nine digits/, 400);
  await rejects(f.recordFiling(tl, "sup-a", "exemption", { status: "filed", filedOn: "2027-02-01", route: "mail" }), /ways to file/, 400);
  sent.length = 0;
  const r = await f.recordFiling(tl, "sup-a", "incorporation", { status: "approved", filedOn: "2027-01-10", approvedOn: "2027-01-12", number: "MN-777", link: "https://docs.example/articles" });
  assert.equal(r.fieldGuide.saved, true);
  assert.equal(r.record!.number, "MN-777");
  assert.deepEqual(store.get("incorporation")!.inForce.value, { status: "approved", filedOn: "2027-01-10", number: "MN-777", approvedOn: "2027-01-12", link: "https://docs.example/articles" });
  const put = sent.find((s) => s.method === "PUT")!;
  assert.equal(put.actingFor, "tl1@school.org");
  assert.deepEqual(sent.find((s) => s.path.endsWith("/settle"))!.body, { status: "decided", keys: ["incorporation"], source: "MyWildflower filing hand-off" });
  const e = await f.recordFiling(tl, "sup-a", "ein", { status: "approved", filedOn: "2027-01-20", number: "123456789" });
  assert.equal(e.record!.number, "12-3456789");
  const ein = await f.getFiling(tl, "sup-a", "ein");
  assert.equal(ein.questions.find((x) => x.id === "incorporatedOn")!.value, "2027-01-12");
  const l = await f.listFilings(tl, "sup-a");
  assert.equal(l.groups[0].items.find((i) => i.key === "exemption")!.waitingOn.length, 0);
});

await check("a license, state tax or charity filing also fills Field Guide's Startup Journey facts", async () => {
  const lic = { key: "license" } as any;
  assert.deepEqual(f.milestoneFacts(lic, { status: "approved", agency: "MN DHS", filedOn: "2027-03-01", approvedOn: "2027-06-01" } as any),
    { licensingPath: "Licensed", licensingAgency: "MN DHS", licenseAppliedOn: "2027-03-01", licenseGrantedOn: "2027-06-01" });
  assert.deepEqual(f.milestoneFacts(lic, { status: "not_needed" } as any), { licensingPath: "License-exempt" });
  assert.deepEqual(f.milestoneFacts(lic, { status: "preparing" } as any), {});
  assert.deepEqual(f.milestoneFacts({ key: "state_tax" } as any, { status: "filed", filedOn: "2027-02-01" } as any), {});
  assert.deepEqual(f.milestoneFacts({ key: "charity" } as any, { status: "filed", filedOn: "2027-02-01" } as any), { charitableRegistrationOn: "2027-02-01" });
  sent.length = 0;
  await f.recordFiling(tl, "sup-a", "license", { status: "filed", agency: "MN DHS", filedOn: "2027-03-01" });
  const put = sent.find((s) => s.method === "PUT")!;
  assert.deepEqual(Object.keys((put.body as any).facts).sort(), ["childCareLicense", "licenseAppliedOn", "licensingAgency", "licensingPath"]);
  assert.deepEqual((sent.find((s) => s.path.endsWith("/settle"))!.body as any).keys.sort(), ["childCareLicense", "licenseAppliedOn", "licensingAgency", "licensingPath"]);
});

await check("a list fact keeps Field Guide's other entries and holds one entry per hand-off", async () => {
  await f.recordFiling(tl, "sup-a", "subsidy", { status: "filed", filedOn: "2027-05-01" });
  await f.recordFiling(tl, "sup-a", "cacfp", { status: "approved", filedOn: "2027-05-02", number: "C-1" });
  await f.recordFiling(tl, "sup-a", "subsidy", { status: "approved", filedOn: "2027-05-01", number: "P-42" });
  assert.deepEqual(store.get("publicFunding")!.inForce.value, [
    { status: "approved", name: "City scholarship", number: "S-9" },
    { status: "approved", name: "Child care subsidy provider", filedOn: "2027-05-01", number: "P-42" },
    { status: "approved", name: "Child and Adult Care Food Program", filedOn: "2027-05-02", number: "C-1" },
  ]);
});

await check("saved here only when Field Guide refuses, can't be reached, or the school isn't linked", async () => {
  mode = "refuse";
  let r = await f.recordFiling(tl, "sup-a", "charity", { status: "filed", filedOn: "2027-03-01" });
  assert.equal(r.fieldGuide.saved, false);
  assert.match(r.fieldGuide.message!, /teacher leaders/);
  assert.equal(r.record!.status, "filed");
  mode = "down";
  r = await f.recordFiling(tl, "sup-a", "charity", { status: "approved", filedOn: "2027-03-01", number: "R-1" });
  assert.match(r.fieldGuide.message!, /couldn't be reached/);
  assert.equal(r.record!.number, "R-1");
  const l = await f.listFilings(tl, "sup-a");
  assert.match(l.fieldGuide.message!, /couldn't be reached/);
  mode = "ok";
});

await check("a school Field Guide doesn't place picks its own state", async () => {
  state = null;
  let l = await f.listFilings(tl, "sup-a");
  assert.equal(l.state, null);
  await rejects(f.setState(tl, "sup-a", { state: "ZZ" }), /state/, 400);
  await rejects(f.setState(other, "sup-a", { state: "MA" }), /people at this school/, 403);
  l = await f.setState(tl, "sup-a", { state: "ma" });
  assert.equal(l.state, "MA");
  assert.ok((await f.getFiling(tl, "sup-a", "charity")).links.state.some((x) => /mass\.gov/.test(x.url)));
  state = "MN";
});

await check("the support team keeps the government links; others only read them", async () => {
  const r = await f.listLinks(tl);
  assert.equal(r.canEdit, false);
  assert.ok(r.links.length >= 19);
  await rejects(f.saveLink(tl, { state: "MN", handoff: "license", label: "Test license", url: "https://example.org/x" }), /support team/, 403);
  await rejects(f.saveLink(staff, { state: "MN", handoff: "license", label: "Test license", url: "http://example.org/x" }), /https/, 400);
  await rejects(f.saveLink(staff, { state: "XX", handoff: "license", label: "Test license", url: "https://example.org/x" }), /state/, 400);
  let s = await f.saveLink(staff, { state: "MN", handoff: "license", label: "Test license", url: "https://example.org/x", checkedOn: "2026-12-14" });
  assert.equal(s.canEdit, true);
  const id = s.links.find((x) => x.label === "Test license")!.id;
  await rejects(f.saveLink(staff, { state: "MN", handoff: "license", label: "Test dup", url: "https://example.org/x" }), /already listed/, 409);
  s = await f.saveLink(staff, { id, state: "MN", handoff: "license", label: "Test license office", url: "https://example.org/x" });
  assert.ok(s.links.some((x) => x.label === "Test license office"));
  assert.ok((await f.getFiling(tl, "sup-a", "license")).links.state.some((x) => x.label === "Test license office"));
  await rejects(f.deleteLink(tl, id), /support team/, 403);
  s = await f.deleteLink(staff, id);
  assert.ok(!s.links.some((x) => x.id === id));
});

console.log(`\nfilings: ${n} passed`);
process.exit(0);
