// Disposable database. Run support, calendar and menu first for verified user identities.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { asSystem, asUser, closePlatformPool, migratePlatform } from "../db";
import { addFixtureLeader, cleanupFacilities, facilityProject, removeFixtureLeader } from "./facilities-fixture";
import { computeAll } from "@shared/facilities/calc";
import { applyChanges } from "@shared/facilities/changes";
import * as svc from "../facilities/service";
import { buildServer } from "../mcp/tools";

const ids = async () => {
  const rows = await asSystem(q => q("SELECT id, email FROM public.users"));
  return Object.fromEntries(rows.map((x: any) => [x.email, x.id]));
};
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform(); await migratePlatform();
// Wildflower staff are the people on the staff list (normally copied from Field Guide; see staff-list.test.ts).
await asSystem(q => q("INSERT INTO platform.program_staff (email, name) VALUES ('staff.member@wildflowerschools.org', 'Staff Member') ON CONFLICT (email) DO NOTHING"));
const U = await ids();
const tl1 = U["tl1@school.org"], tl2 = U["tl2@other.org"], amy = U["staff.member@wildflowerschools.org"];
assert.ok(tl1 && tl2 && amy, JSON.stringify(U));

const p = await facilityProject(tl1, { name: "Test school", sample: true });
await check("school analysis uses the current search and Planning", () => {
  assert.equal(p.role, "owner");
  assert.ok(p.linked && !p.sample && p.schoolKey);
  assert.ok(p.computed.spaces[0].screen);
  assert.ok(p.computed.school.spaceNeeded > 0);
});
await check("tl2 cannot see", () => rejects(svc.getProject(tl2, p.id), /No facilities project/, 404));
await check("tl2 list excludes", async () => assert.ok(!(await svc.listProjects(tl2)).some((x) => x.id === p.id)));
const change = [{ path: "spaces.0.askingRent", value: "20" }];
const p2 = await svc.updateProject(tl1, p.id, change, p.version, "web");
await check("update bumps version and recomputes", () => {
  assert.equal(p2.version, p.version + 1);
  assert.equal(p2.state.spaces[0].askingRent, 20);
  assert.deepEqual(p2.computed.spaces[0].screen, computeAll(applyChanges(p.state, change)).spaces[0].screen);
});
await check("stale version rejected", () => rejects(svc.updateProject(tl1, p.id, change, p.version, "web"), /saved|version|reload|changed/i, 409));
await check("school facts come from Planning", () => rejects(svc.updateProject(tl1, p.id, [{ path: "school.tuition", value: 1 }], p2.version, "web"), /Planning/));
await check("a new lead cannot be stored locally", () => rejects(svc.updateProject(tl1, p.id, [{ path: "spaces.19.address", value: "Another site" }], p2.version, "web"), /address|Field Guide|listing|space/i));
await check("bad path", () => rejects(svc.updateProject(tl1, p.id, [{ path: "school.nope", value: 1 }], null, "web"), /not a field/));
await check("bad type", () => rejects(svc.updateProject(tl1, p.id, [{ path: "spaces.0.sqft", value: "abc" }], null, "web"), /number/));
await check("out of range row", () => rejects(svc.updateProject(tl1, p.id, [{ path: "spaces.20.sqft", value: 1 }], null, "web"), /row 20 does not exist|space|listing/i));
await check("proto path", () => rejects(svc.updateProject(tl1, p.id, [{ path: "__proto__.x", value: 1 }], null, "web"), /not a field/));
const p3 = await svc.updateProject(tl1, p.id, [{ path: "prework2.requirements.11", value: { name: "Garden", kind: "Nice to have", sqft: 200 } }, { path: "after.fields.Lease start date", value: "2027-06-01" }], null, "web");
await check("grow list and free map", () => { assert.equal(p3.state.prework2.requirements.length, 12); assert.equal(p3.state.prework2.requirements[11].notes, ""); assert.equal(p3.state.after.fields["Lease start date"], "2027-06-01"); });
await check("remove row", async () => { await svc.removeProjectRow(tl1, p.id, "prework2.requirements", 11, null, "web"); assert.equal((await svc.getProject(tl1, p.id)).state.prework2.requirements.length, 11); });
await check("staff cannot see the team's analysis by default", () => rejects(svc.getProject(amy, p.id), /No facilities project/));
await addFixtureLeader(p.id, tl2);
await check("another current teacher leader at the same school can edit this analysis", async () => {
  assert.equal((await svc.startSchoolSearch(tl2, p.schoolKey!)).id, p.id);
  const s = await svc.updateProject(tl2, p.id, [{ path: "spaces.1.zoning", value: "Yes" }], null, "claude");
  assert.equal(s.state.spaces[1].zoning, "Yes");
  assert.equal((await svc.getProject(tl1, p.id)).state.spaces[1].zoning, "Yes");
});
await removeFixtureLeader(p.id, tl2);
await check("former teacher leader loses access", async () => {
  await rejects(svc.getProject(tl2, p.id), /No facilities project|teacher leader/i);
  await rejects(svc.updateProject(tl2, p.id, change, null, "web"), /No facilities project|teacher leader/i);
});
await check("history records sources and who", async () => {
  const h = await svc.history(tl1, p.id);
  assert.ok(h.some((e) => e.source === "claude" && e.who === "tl2@other.org"));
  assert.equal(h[h.length - 1].action, "created");
});

// --- Claude tools, through a real MCP client ---
const callAs = async (user: { id: string; email: string; isStaff: boolean }) => {
  const server = buildServer(user, "https://example.test");
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const names = (await client.listTools()).tools.map(t => t.name);
  assert.ok(names.includes("facilities_start_search"));
  assert.ok(names.includes("facilities_revoke_support"));
  for (const retired of ["create_project", "link_school", "share", "unshare", "set_wildflower_sharing"]) {
    assert.ok(!names.includes("facilities_" + retired), retired);
  }
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    return { error: !!r.isError, data: JSON.parse(r.content[0].text) };
  };
};
const c1 = await callAs({ id: tl1, email: "tl1@school.org", isStaff: false });
await check("tools: list", async () => { const r = await c1("facilities_list_projects"); assert.ok(r.data.projects.some((x: any) => x.id === p.id)); });
await check("tools: overview identifies the Field Guide listing behind each analysis", async () => {
  const r = await c1("facilities_get_overview", { project_id: p.id });
  assert.equal(r.error, false);
  assert.ok(r.data.spaces.length >= 2);
  assert.ok(r.data.project.link.includes(p.id));
  for (const space of r.data.spaces) {
    assert.ok(space.candidate_id);
    assert.equal(space.candidate_id, p.search.links[space.property_id]);
  }
  const search = await c1("facilities_get_section", { project_id: p.id, section: "search" });
  assert.equal(search.data.spaces.length, r.data.spaces.length);
  assert.ok(!("empty_space_slot" in search.data));
  assert.equal((await c1("facilities_get_section", { project_id: p.id, section: "search", space: 20 })).error, true);
});
for (const s of ["start_here", "prework1", "prework2", "our_school", "search", "visit", "afford", "renovations", "loi", "lease_checklist", "after_sign"]) {
  await check(`tools: section ${s}`, async () => { const r = await c1("facilities_get_section", { project_id: p.id, section: s }); assert.equal(r.error, false, JSON.stringify(r.data)); });
  await check(`tools: guidance ${s}`, async () => { const r = await c1("facilities_get_guidance", { topic: s }); assert.equal(r.error, false); });
}
await check("tools: update with stale version errors", async () => { const r = await c1("facilities_update", { project_id: p.id, expected_version: 1, changes: change }); assert.equal(r.error, true); assert.ok(r.data.currentVersion > 1); });
await check("tools: update ok", async () => {
  const v = (await c1("facilities_get_overview", { project_id: p.id })).data.project.version;
  const r = await c1("facilities_update", { project_id: p.id, expected_version: v, changes: [{ path: "afford.selected", value: 2 }] });
  assert.equal(r.error, false, JSON.stringify(r.data)); assert.equal(r.data.overview.selected_space_affordability.space, 2);
});
await check("tools: preview does not save", async () => {
  const before = await svc.getProject(tl1, p.id);
  const r = await c1("facilities_preview_changes", { project_id: p.id, changes: [{ path: "spaces.0.askingRent", value: 40 }] });
  assert.equal(r.error, false);
  const expected = computeAll(applyChanges(before.state, [{ path: "spaces.0.askingRent", value: 40 }])).spaces[0].screen!;
  assert.equal(r.data.preview.spaces[0].screen.result, expected.result);
  assert.equal(r.data.preview.spaces[0].screen.monthly_cost, Math.round(expected.monthly!));
  assert.equal((await svc.getProject(tl1, p.id)).version, before.version);
});
await check("tools: quick screen matches sample", async () => {
  const r = await c1("facilities_quick_screen", { children: [18, 22, 25, 25, 25], tuition: 17000, other_revenue: 10000, sqft: 2400, asking_rent: 18, lease_type: "NNN", zoning: "Yes", cdfi: "Yes", licensing_sqft_per_child: 35 });
  assert.equal(r.data.result, "Visit", JSON.stringify(r.data));
});
await check("tools: a twentieth space and school priorities round-trip through the same service", async () => {
  const project = await facilityProject(tl1, { name: "Twenty spaces", addresses: Array.from({length:20}, (_, i) => "Building " + (i + 1)) });
  assert.equal(project.state.spaces[19].address, "Building 20");
  const project_id = project.id;
  const first = await c1("facilities_get_section", { project_id, section: "prework2" });
  const lists = first.data.priority_edit;
  assert.deepEqual(lists.value, { must: "", wish: "" });
  const updated = await c1("facilities_update", { project_id, expected_version: project.version, changes: [
    { path: lists.path, value: { must: "Bicycle storage", wish: "Trees outside" } },
  ] });
  assert.equal(updated.error, false, JSON.stringify(updated.data));
  const visit = await c1("facilities_get_section", { project_id, section: "visit", space: 20 });
  const answers = visit.data.spaces[0].priority_answers;
  assert.equal(answers[0].answer, "To check");
  const saved = await c1("facilities_update", { project_id, expected_version: visit.data.project.version, changes: [
    { path: answers[0].path, value: "No" },
    { path: answers[1].path, value: "Yes" },
  ] });
  assert.equal(saved.error, false, JSON.stringify(saved.data));
  assert.equal(saved.data.overview.spaces[19].visit.priority_fit, "1 unmet must-have");
  assert.deepEqual(saved.data.overview.spaces[19].visit.unmet_must_haves, ["Bicycle storage · No"]);
  const plain = await c1("facilities_search_brief", { project_id });
  const chosen = await c1("facilities_search_brief", { project_id, include_wishes: true });
  assert.doesNotMatch(plain.data.draft, /Trees outside|Bicycle storage/);
  assert.match(chosen.data.draft, /Trees outside/);
  assert.doesNotMatch(chosen.data.draft, /Bicycle storage/);
  assert.equal(chosen.data.sent, false);
  assert.equal((await svc.getProject(tl1, project_id)).version, saved.data.version);
});
const c2 = await callAs({ id: tl2, email: "tl2@other.org", isStaff: false });
await check("tools: other school cannot reach a school’s analysis", async () => {
  const q = await facilityProject(tl1, { name: "Private" });
  const r = await c2("facilities_get_overview", { project_id: q.id }); assert.equal(r.error, true);
  const r2 = await c2("facilities_update", { project_id: q.id, expected_version: 1, changes: change }); assert.equal(r2.error, true);
});
await check("tools: address changes require Field Guide review", async () => {
  const before = await svc.getProject(tl1, p.id);
  for (const name of ["facilities_preview_changes", "facilities_update"]) {
    for (const change of [{ path: "spaces.0.address", value: "Replacement" }, { path: "spaces.19.sqft", value: 1400 }]) {
      const r = await c1(name, { project_id: p.id, expected_version: before.version, changes: [change] });
      assert.equal(r.error, true);
      assert.match(r.data.error, /listing|space|Field Guide/i);
    }
  }
  assert.equal((await svc.getProject(tl1, p.id)).version, before.version);
});
await check("tools: current leaders can end staff access to shared materials without changing listings", async () => {
  const staff = await callAs({ id: amy, email: "staff.member@wildflowerschools.org", isStaff: true });
  const project_id = p.id;
  const site = { project_id, property_id: p.linkedPropertyIds[0] };
  assert.equal((await c1("facilities_loi_save", { ...site, body: "Draft for review" })).error, false);
  // Seed an existing grant without sending mail.
  await asUser(tl1, q => q("UPDATE facilities_projects SET share_with_wildflower = true WHERE id = $1", [project_id]));
  const shared = await staff("facilities_loi_list", site);
  assert.equal(shared.data.lois[0].body, "Draft for review");
  assert.match(shared.data.link, /&view=support$/);
  assert.equal((await staff("facilities_get_overview", { project_id })).error, true);
  assert.equal((await staff("facilities_shared_search", { project_id })).error, true);
  assert.equal((await c2("facilities_revoke_support", { project_id, confirmed: true })).error, true);
  assert.equal((await c1("facilities_get_overview", { project_id })).data.project.support_access, true);
  const before = await svc.getProject(tl1, project_id);
  const end = await c1("facilities_revoke_support", { project_id, confirmed: true });
  assert.deepEqual(end.data, { shareWithWildflower: false });
  assert.equal((await staff("facilities_loi_list", site)).error, true);
  assert.equal((await c1("facilities_loi_list", site)).data.lois[0].body, "Draft for review");
  assert.deepEqual((await svc.getProject(tl1, project_id)).search, before.search);
});
console.log(`ALL ${n} CHECKS PASS`);
await cleanupFacilities();
await closePlatformPool();
