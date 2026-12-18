import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { migratePlatform } from "../db";
import * as svc from "../facilities/service";
import { buildServer } from "../mcp/tools";
import { pool } from "../../db";

const ids = async () => {
  const r = await pool.query("SELECT u.id, u.email FROM users u");
  return Object.fromEntries(r.rows.map((x: any) => [x.email, x.id]));
};
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform(); await migratePlatform();
// Wildflower staff are the people on the staff list (normally copied from Field Guide; see staff-list.test.ts).
await pool.query("INSERT INTO platform.program_staff (email, name) VALUES ('staff.member@wildflowerschools.org', 'Staff Member') ON CONFLICT (email) DO NOTHING");
const U = await ids();
const tl1 = U["tl1@school.org"], tl2 = U["tl2@other.org"], amy = U["staff.member@wildflowerschools.org"];
assert.ok(tl1 && tl2 && amy, JSON.stringify(U));

const p = await svc.createProject(tl1, { name: "Test school", sample: true }, "web");
await check("create sample: owner and computed", () => { assert.equal(p.role, "owner"); assert.equal(p.computed.spaces[0].screen?.result, "Visit"); assert.equal(Math.round(p.computed.school.spaceNeeded), 1992); });
await check("tl2 cannot see", () => rejects(svc.getProject(tl2, p.id), /No facilities project/, 404));
await check("tl2 list excludes", async () => assert.ok(!(await svc.listProjects(tl2)).some((x) => x.id === p.id)));
const p2 = await svc.updateProject(tl1, p.id, [{ path: "school.tuition", value: 18000 }, { path: "spaces.0.askingRent", value: "20" }], p.version, "web");
await check("update bumps version and recomputes", () => { assert.equal(p2.version, p.version + 1); assert.equal(p2.state.school.tuition, 18000); assert.equal(p2.state.spaces[0].askingRent, 20); });
await check("stale version rejected", () => rejects(svc.updateProject(tl1, p.id, [{ path: "school.tuition", value: 1 }], p.version, "web"), /Someone else saved/, 409));
await check("bad path", () => rejects(svc.updateProject(tl1, p.id, [{ path: "school.nope", value: 1 }], null, "web"), /not a field/));
await check("bad type", () => rejects(svc.updateProject(tl1, p.id, [{ path: "school.tuition", value: "abc" }], null, "web"), /number/));
await check("out of range row", () => rejects(svc.updateProject(tl1, p.id, [{ path: "spaces.20.sqft", value: 1 }], null, "web"), /row 20 does not exist/));
await check("proto path", () => rejects(svc.updateProject(tl1, p.id, [{ path: "__proto__.x", value: 1 }], null, "web"), /not a field/));
const p3 = await svc.updateProject(tl1, p.id, [{ path: "prework2.requirements.11", value: { name: "Garden", kind: "Nice to have", sqft: 200 } }, { path: "after.fields.Lease start date", value: "2027-06-01" }], null, "web");
await check("grow list and free map", () => { assert.equal(p3.state.prework2.requirements.length, 12); assert.equal(p3.state.prework2.requirements[11].notes, ""); assert.equal(p3.state.after.fields["Lease start date"], "2027-06-01"); });
await check("remove row", async () => { await svc.removeProjectRow(tl1, p.id, "prework2.requirements", 11, null, "web"); assert.equal((await svc.getProject(tl1, p.id)).state.prework2.requirements.length, 11); });
await check("staff cannot see before sharing", () => rejects(svc.getProject(amy, p.id), /No facilities project/));
await check("non-owner cannot share with wildflower", () => rejects(svc.setWildflowerSharing(tl2, p.id, true, "web"), /No facilities project/));
await svc.setWildflowerSharing(tl1, p.id, true, "web");
await check("staff sees after sharing, cannot edit", async () => { const s = await svc.getProject(amy, p.id); assert.equal(s.role, "staff"); await rejects(svc.updateProject(amy, p.id, [{ path: "school.tuition", value: 1 }], null, "claude"), /staff can see/, 403); });
await svc.addMember(tl1, p.id, "TL2@other.org", "editor", "web");
await check("editor can edit, not share", async () => {
  const s = await svc.updateProject(tl2, p.id, [{ path: "spaces.1.zoning", value: "Yes" }], null, "claude");
  assert.equal(s.role, "editor");
  await rejects(svc.setWildflowerSharing(tl2, p.id, false, "claude"), /only an owner/i, 403);
  await rejects(svc.addMember(tl2, p.id, "x@y.org", "viewer", "claude"), /Only an owner/, 403);
  await rejects(svc.setArchived(tl2, p.id, true, "claude"), /Only an owner/, 403);
});
await check("cannot remove last owner", () => rejects(svc.removeMember(tl1, p.id, "tl1@school.org", "web"), /at least one owner/));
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
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    return { error: !!r.isError, data: JSON.parse(r.content[0].text) };
  };
};
const c1 = await callAs({ id: tl1, email: "tl1@school.org", isStaff: false });
await check("tools: list", async () => { const r = await c1("facilities_list_projects"); assert.ok(r.data.projects.some((x: any) => x.id === p.id)); });
await check("tools: overview", async () => { const r = await c1("facilities_get_overview", { project_id: p.id }); assert.equal(r.error, false); assert.ok(r.data.spaces.length >= 2); assert.ok(r.data.project.link.includes(p.id)); console.log(JSON.stringify(r.data).slice(0, 1500)); });
for (const s of ["start_here", "prework1", "prework2", "our_school", "search", "visit", "afford", "renovations", "loi", "lease_checklist", "after_sign"]) {
  await check(`tools: section ${s}`, async () => { const r = await c1("facilities_get_section", { project_id: p.id, section: s }); assert.equal(r.error, false, JSON.stringify(r.data)); });
  await check(`tools: guidance ${s}`, async () => { const r = await c1("facilities_get_guidance", { topic: s }); assert.equal(r.error, false); });
}
await check("tools: update with stale version errors", async () => { const r = await c1("facilities_update", { project_id: p.id, expected_version: 1, changes: [{ path: "school.tuition", value: 1 }] }); assert.equal(r.error, true); assert.ok(r.data.currentVersion > 1); });
await check("tools: update ok", async () => {
  const v = (await c1("facilities_get_overview", { project_id: p.id })).data.project.version;
  const r = await c1("facilities_update", { project_id: p.id, expected_version: v, changes: [{ path: "afford.selected", value: 2 }] });
  assert.equal(r.error, false, JSON.stringify(r.data)); assert.equal(r.data.overview.selected_space_affordability.space, 2);
});
await check("tools: preview does not save", async () => {
  const before = (await svc.getProject(tl1, p.id)).version;
  const r = await c1("facilities_preview_changes", { project_id: p.id, changes: [{ path: "spaces.0.askingRent", value: 40 }] });
  assert.equal(r.error, false); assert.equal(r.data.preview.spaces[0].screen.result, "Visit");
  assert.equal(r.data.preview.spaces[0].screen.rent_share, null, "a practice project has no Planning expense base");
  assert.equal(r.data.preview.spaces[0].screen.monthly_cost, 9750);
  assert.equal((await svc.getProject(tl1, p.id)).version, before);
});
await check("tools: quick screen matches sample", async () => {
  const r = await c1("facilities_quick_screen", { children: [18, 22, 25, 25, 25], tuition: 17000, other_revenue: 10000, sqft: 2400, asking_rent: 18, lease_type: "NNN", zoning: "Yes", cdfi: "Yes", licensing_sqft_per_child: 35 });
  assert.equal(r.data.result, "Visit", JSON.stringify(r.data));
});
await check("tools: a twentieth space and school priorities round-trip through the same service", async () => {
  const project = await svc.createProject(tl1, { name: "Twenty spaces" }, "web");
  const project_id = project.id;
  const first = await c1("facilities_get_section", { project_id, section: "prework2" });
  const lists = first.data.priority_edit;
  assert.deepEqual(lists.value, { must: "", wish: "" });
  const updated = await c1("facilities_update", { project_id, expected_version: project.version, changes: [
    { path: lists.path, value: { must: "Bicycle storage", wish: "Trees outside" } },
    { path: "spaces.19.address", value: "Last building" },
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
  assert.equal(saved.data.overview.spaces[0].visit.priority_fit, "1 unmet must-have");
  assert.deepEqual(saved.data.overview.spaces[0].visit.unmet_must_haves, ["Bicycle storage · No"]);
  const plain = await c1("facilities_search_brief", { project_id });
  const chosen = await c1("facilities_search_brief", { project_id, include_wishes: true });
  assert.doesNotMatch(plain.data.draft, /Trees outside|Bicycle storage/);
  assert.match(chosen.data.draft, /Trees outside/);
  assert.doesNotMatch(chosen.data.draft, /Bicycle storage/);
  assert.equal(chosen.data.sent, false);
  assert.equal((await svc.getProject(tl1, project_id)).version, saved.data.version);
});
const c2 = await callAs({ id: tl2, email: "tl2@other.org", isStaff: false });
await check("tools: other school cannot reach a private project", async () => {
  const q = await svc.createProject(tl1, { name: "Private" }, "web");
  const r = await c2("facilities_get_overview", { project_id: q.id }); assert.equal(r.error, true);
  const r2 = await c2("facilities_update", { project_id: q.id, expected_version: 1, changes: [{ path: "school.tuition", value: 1 }] }); assert.equal(r2.error, true);
});
await check("tools: create", async () => { const r = await c2("facilities_create_project", { name: "TL2 school" }); assert.equal(r.data.project.your_role, "owner"); });
console.log(`ALL ${n} CHECKS PASS`);
await pool.end();
