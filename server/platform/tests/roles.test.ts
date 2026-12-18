// Roles: only the school's own people see or change its roles; Wildflower's list adds once; holders and supporters
// must be on the current staff list; wishes save one cell at a time; suggestions follow wishes and balance load;
// the review falls due after a year or when someone joins or leaves. Reuses support.test.ts's stub users and
// schools (tl1@school.org is at sup-a). Run after support.test.ts: DATABASE_URL=... npx tsx server/platform/tests/roles.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";

const s = await import("../staff/service");
const r = await import("../staff/roles");
const f = await import("../staff/facility");
const { staffConnector } = await import("../staff/tools");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => {
  for (const t of ["school_roles", "school_roles_settings", "staff_members"]) await q(`DELETE FROM ${t}`);
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), other = P("other@example.org");

const ana = (await s.addStaff(tl, "sup-a", { name: "Ana Ruiz", role: "Teacher leader", startOn: "2024-08-15" })).id;
const bo = (await s.addStaff(tl, "sup-a", { name: "Bo Chen", role: "Teacher Leader, lead guide", startOn: "2024-08-15" })).id;
const cy = (await s.addStaff(tl, "sup-a", { name: "Cy Park", role: "Assistant guide", startOn: "2025-08-15" })).id;

await check("only the school's people; teacher leaders divide by default", async () => {
  await rejects(r.getRoles(other, "sup-a"), /people at this school/, 403);
  await rejects(r.addRoles(other, "sup-a", { name: "X" }), /people at this school/, 403);
  const g = await r.getRoles(tl, "sup-a");
  assert.deepEqual(g.people.map((x) => x.name), ["Ana Ruiz", "Bo Chen"]);
  assert.equal(g.peopleChosen, false);
  assert.equal(g.roles.length, 0);
  assert.equal(g.review.due, true);
  assert.ok(g.catalog.length >= 20);
});

await check("Wildflower's list adds once, startup tasks on request; own roles are checked", async () => {
  const a = await r.addRoles(tl, "sup-a", { fromCatalog: ["Finance", "Facility", "Not a role"], startup: true });
  assert.deepEqual(a.added.map((x) => x.name), ["Facility", "Finance"], "in Wildflower's order");
  assert.match(a.added[1].accountabilities[0].text, /bank account/, "startup task first");
  const again = await r.addRoles(tl, "sup-a", { fromCatalog: ["Finance", "Family engagement"] });
  assert.deepEqual(again.added.map((x) => x.name), ["Family engagement"]);
  assert.ok(!again.added[0].accountabilities.some((x) => /startup/i.test(x.text)));
  await rejects(r.addRoles(tl, "sup-a", {}), /name/, 400);
  await rejects(r.addRoles(tl, "sup-a", { name: "finance" }), /already/, 400);
  await rejects(r.addRoles(tl, "sup-a", { name: "Garden", holder: "fg:44444444-4444-4444-4444-444444444444" }), /current staff/, 400);
  const g = await r.addRoles(tl, "sup-a", { name: "Garden", holder: cy, accountabilities: [{ text: "Water plants", frequency: "weekly" }, { text: "", frequency: "weekly" }, { text: "Compost", frequency: "nope" }], supporters: [ana], involve: "Tells us at Monday meeting" });
  assert.deepEqual(g.added[0].supporters, [{ key: ana, name: "Ana Ruiz" }]);
  assert.equal(g.added[0].involve, "Tells us at Monday meeting");
  assert.deepEqual(g.added[0].holder, { key: cy, name: "Cy Park" });
  assert.deepEqual(g.added[0].accountabilities, [{ text: "Water plants", frequency: "weekly" }, { text: "Compost", frequency: "ongoing" }]);
  assert.ok(g.added[0].heldSince);
});

await check("saving: holder change restarts held-since; holder isn't their own supporter", async () => {
  const fin = (await r.getRoles(tl, "sup-a")).roles.find((x) => x.name === "Finance")!;
  const a = await r.saveRole(tl, "sup-a", fin.id, { holder: ana, supporters: [bo, ana, bo], involve: "Copies Bo on bank emails" });
  assert.deepEqual(a.supporters, [{ key: bo, name: "Bo Chen" }]);
  assert.ok(a.heldSince);
  const b = await r.saveRole(tl, "sup-a", fin.id, { holder: bo, heldSince: "2023-08-01" });
  assert.equal(b.heldSince, "2023-08-01");
  assert.deepEqual(b.supporters, [], "Bo became holder, so no longer a supporter");
  const c = await r.saveRole(tl, "sup-a", fin.id, { holder: null });
  assert.equal(c.holder, null);
  assert.equal(c.heldSince, null);
  await rejects(r.saveRole(tl, "sup-a", fin.id, { name: "Facility" }), /already/, 400);
  await rejects(r.saveRole(other, "sup-a", fin.id, { notes: "x" }), /people at this school/, 403);
  await rejects(r.saveRole(tl, "sup-a", "nope", {}), /No such/, 404);
});

await check("wishes save one cell at a time and can be cleared", async () => {
  const roles = (await r.getRoles(tl, "sup-a")).roles;
  const fin = roles.find((x) => x.name === "Finance")!, fac = roles.find((x) => x.name === "Facility")!, fam = roles.find((x) => x.name === "Family engagement")!;
  await rejects(r.setPref(tl, "sup-a", fin.id, { personKey: ana, rating: "love" }), /Choose/, 400);
  await r.setPref(tl, "sup-a", fin.id, { personKey: ana, rating: "want" });
  await r.setPref(tl, "sup-a", fin.id, { personKey: bo, rating: "want" });
  await r.setPref(tl, "sup-a", fac.id, { personKey: ana, rating: "rather_not" });
  await r.setPref(tl, "sup-a", fac.id, { personKey: bo, rating: "grow" });
  await r.setPref(tl, "sup-a", fam.id, { personKey: ana, rating: "glad" });
  const x = await r.setPref(tl, "sup-a", fam.id, { personKey: bo, rating: "rather_not" });
  assert.deepEqual(x.prefs, { [ana]: "glad", [bo]: "rather_not" });
  const y = await r.setPref(tl, "sup-a", fam.id, { personKey: bo, rating: "" });
  assert.deepEqual(y.prefs, { [ana]: "glad" });
});

await check("suggestions follow wishes and spread the load; accepting assigns", async () => {
  const { suggestions } = await r.suggestHolders(tl, "sup-a", {});
  const by = Object.fromEntries(suggestions.map((x) => [x.role, x.person.name]));
  // Finance is heaviest and both want it: Ana and Bo tie, alphabetical to Ana. Facility: Bo wants to grow; Ana would rather not.
  assert.equal(by.Finance, "Ana Ruiz");
  assert.equal(by.Facility, "Bo Chen");
  assert.equal(by["Family engagement"], "Ana Ruiz");
  assert.equal(by.Garden, undefined, "roles with a holder are left alone");
  const done = await r.assign(tl, "sup-a", { assignments: suggestions.map((x) => ({ roleId: x.roleId, personKey: x.person.key })) });
  assert.equal(done.roles.length, 3);
  const g = await r.getRoles(tl, "sup-a");
  const anaLoad = g.loads.find((l) => l.key === ana)!;
  assert.equal(anaLoad.held.length, 2);
  assert.ok(anaLoad.load > 0);
  assert.equal(anaLoad.count.weekly > 0, true);
  // pure: someone rated rather not still beats nobody only when everyone else also would rather not
  const pure = r.suggest([{ id: "1", name: "Z", purpose: null, accountabilities: [], holder: null, supporters: [], involve: null, heldSince: null, notes: null, prefs: { a: "rather_not" }, sort: 0 }],
    [{ key: "a", name: "A" }, { key: "b", name: "B" }]);
  assert.equal(pure[0].person.key, "b");
});

await check("who divides the roles, and the review", async () => {
  await rejects(r.saveSettings(tl, "sup-a", { people: ["fg:55555555-5555-5555-5555-555555555555"] }), /current staff/, 400);
  await r.saveSettings(tl, "sup-a", { people: [ana, bo, cy, ana] });
  let g = await r.getRoles(tl, "sup-a");
  assert.deepEqual(g.people.map((x) => x.name), ["Ana Ruiz", "Bo Chen", "Cy Park"]);
  assert.equal(g.peopleChosen, true);
  await r.saveSettings(tl, "sup-a", { reviewed: true, reviewNotes: "August retreat" });
  g = await r.getRoles(tl, "sup-a");
  assert.equal(g.review.due, false);
  assert.equal(g.review.notes, "August retreat");
  const due = r.reviewDue("2026-08-01", [{ name: "Dee", status: "current", startOn: "2026-10-01", endOn: null }, { name: "Eli", status: "former", startOn: null, endOn: "2026-09-01" }], new Date("2026-12-01"));
  assert.deepEqual(due, { due: true, reason: "Dee joined and Eli left since your last review." });
  assert.equal(r.reviewDue("2025-08-01", [], new Date("2026-12-01")).due, true);
  await rejects(r.saveSettings(other, "sup-a", { reviewed: true }), /people at this school/, 403);
});

await check("Facilities and Staff share seven duties, independently of the holder, other tasks and wishes", async () => {
  const before = await r.getRoles(tl, "sup-a");
  const role = before.roles.find((row) => row.name === "Facility")!;
  const a = await f.getFacility(tl, "sup-a");
  assert.equal(a.roleId, role.id);
  assert.equal(a.ready, true);
  assert.equal(a.items.length, 7);
  assert.equal(a.items[0].label, "Classroom and program needs");
  assert.ok(a.items.every((item) => item.before && item.after && item.advice && !item.assignee));
  assert.deepEqual(a, before.facility);
  const patch = { roleId: role.id, duty: "program" as const, personKey: ana, expectedRevision: 0 };
  await rejects(f.getFacility(other, "sup-a"), /people at this school/, 403);
  await rejects(f.assignFacility(other, "sup-a", patch), /people at this school/, 403);
  await rejects(f.assignFacility(tl, "sup-a", { ...patch, roleId: before.roles.find((x) => x.name === "Finance")!.id }), /role changed/, 409);
  await rejects(f.assignFacility(tl, "sup-a", { ...patch, duty: "__proto__" as any }), /Choose/, 400);
  await rejects(f.assignFacility(tl, "sup-a", { ...patch, personKey: "not-on-this-roster" }), /current staff/, 400);
  const former = await s.addStaff(tl, "sup-a", { name: "Former teammate", status: "former" });
  await rejects(f.assignFacility(tl, "sup-a", { ...patch, personKey: former.id }), /current staff/, 400);

  await Promise.all([f.assignFacility(tl, "sup-a", patch), f.assignFacility(tl, "sup-a", { ...patch, duty: "money" })]);
  const both = await r.getRoles(tl, "sup-a");
  assert.deepEqual(both.facility!.items.slice(0, 2).map((v) => v.assignee?.key), [ana, ana]);
  assert.deepEqual(both.facility!.holder, role.holder);
  assert.deepEqual(both.loads, before.loads);
  const row = both.roles.find((x) => x.id === role.id)!;
  assert.deepEqual(row.supporters, role.supporters);
  assert.deepEqual(row.prefs, role.prefs);
  assert.equal(f.searchEntry(row)?.facilitySearch?.program?.updatedBy, tl.userId);

  await rejects(f.assignFacility(tl, "sup-a", { ...patch, personKey: bo }), /newer choice/, 409);
  const changed = await f.assignFacility(tl, "sup-a", { ...patch, personKey: bo, expectedRevision: 1 });
  assert.equal(changed.items[0].assignee?.key, bo);
  assert.equal(changed.items[0].revision, 2);
  // Simulate an old editor posting every accountability with no metadata.
  const old = role.accountabilities.map(({ text, frequency }) => ({ text, frequency }));
  await r.saveRole(tl, "sup-a", role.id, { holder: cy, accountabilities: old });
  const preserved = await f.getFacility(tl, "sup-a");
  assert.equal(preserved.holder?.key, cy);
  assert.deepEqual(preserved.items, changed.items);
  await rejects(r.saveRole(tl, "sup-a", role.id, { accountabilities: [] }), /Clear the search/, 409);
  const cleared = await f.assignFacility(tl, "sup-a", { ...patch, personKey: null, expectedRevision: 2 });
  assert.equal(cleared.items[0].assignee, null);
  assert.equal(cleared.items[0].revision, 3);
  assert.equal(cleared.items[1].assignee?.key, ana);
});

await check("the connector uses the Staff access check, flags stale choices and never changes the Facility holder", async () => {
  function tools(person: typeof tl) {
    const t: Record<string, Function> = {};
    staffConnector.register({ registerTool: (name: string, _: unknown, run: Function) => { t[name] = run; } } as any,
      { user: { id: person.userId, email: person.email }, base: "https://example.org" } as any);
    return t;
  }
  const reader = tools(other), editor = tools(tl);
  const input = { schoolId: "sup-a" };
  assert.ok((await reader.staff_facility_get(input)).isError);
  assert.ok((await reader.staff_facility_setup(input)).isError);
  const first = JSON.parse((await editor.staff_facility_get(input)).content[0].text);
  assert.equal(first.link, "https://example.org/school/sup-a/staff?tab=roles");
  const patch = { ...input, roleId: first.roleId, duty: "legal", personKey: bo, expectedRevision: 0 };
  assert.ok((await reader.staff_facility_assign(patch)).isError);
  const updated = JSON.parse((await editor.staff_facility_assign(patch)).content[0].text);
  assert.equal(updated.items.find((i: any) => i.key === patch.duty).assignee.key, bo);
  assert.deepEqual(updated.holder, first.holder);
  assert.ok((await editor.staff_facility_assign(patch)).isError);
});

await check("two imports complete one existing Facility role without overwriting its holder, notes or tasks", async () => {
  const existing = (await r.addRoles(other, "sup-b", { fromCatalog: ["Facility"] })).added[0];
  const lead = (await s.addStaff(other, "sup-b", { name: "River Bell" })).id;
  await r.saveRole(other, "sup-b", existing.id, { holder: lead, notes: "Ask about access." });
  assert.equal((await f.getFacility(other, "sup-b")).ready, false);
  const setup = () => r.addRoles(other, "sup-b", { fromCatalog: ["Facility"], startup: true });
  await Promise.all([setup(), setup()]);
  const g = await r.getRoles(other, "sup-b");
  assert.equal(g.roles.length, 1);
  assert.equal(g.roles[0].id, existing.id);
  assert.equal(g.roles[0].notes, "Ask about access.");
  assert.equal(g.roles[0].holder?.key, lead);
  assert.equal(g.roles[0].accountabilities.length, existing.accountabilities.length + 1);
  assert.equal(g.facility!.ready, true);
  const patch = { roleId: existing.id, duty: "broker" as const, personKey: lead, expectedRevision: 0 };
  await rejects(f.assignFacility(other, "sup-b", { ...patch, personKey: ana }), /current staff/, 400);
  const race = await Promise.allSettled([f.assignFacility(other, "sup-b", patch), f.assignFacility(other, "sup-b", patch)]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  await r.saveRole(other, "sup-b", existing.id, { name: "Our building" });
  assert.equal((await setup()).added.length, 0);
  assert.equal((await f.getFacility(other, "sup-b")).roleId, existing.id);
});

await check("removing a role", async () => {
  const garden = (await r.getRoles(tl, "sup-a")).roles.find((x) => x.name === "Garden")!;
  await rejects(r.removeRole(other, "sup-a", garden.id), /people at this school/, 403);
  await r.removeRole(tl, "sup-a", garden.id);
  await rejects(r.removeRole(tl, "sup-a", garden.id), /No such/, 404);
});

await asSystem(async (q) => { for (const t of ["school_roles", "school_roles_settings", "staff_members"]) await q(`DELETE FROM ${t}`); });
console.log(`roles: ${n} passed`);
process.exit(0);
