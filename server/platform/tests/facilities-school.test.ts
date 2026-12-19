// Disposable database only. Run support, calendar and menu first to provide the
// same current members, guide and expired relationship used by the menu tests.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { asSystem, asUser, migratePlatform } from "../db";
import * as svc from "../facilities/service";
import { searchJurisdiction, zoningSubject } from "@shared/facilities/jurisdiction";
import { project as dealProject } from "../facilities/deal";
import { buildServer } from "../mcp/tools";
import { menuFor } from "../menu/service";
import { fixtureSchool, cleanupFacilities } from "./facilities-fixture";

await migratePlatform();
const users = await asSystem((q) => q<{ id: string; email: string; subject: string }>(
  "SELECT user_id AS id, email, subject FROM platform_identities WHERE provider = 'email' AND subject IN ('901','903','904')"));
const owner = users.find(u => u.subject === "901")!;
const support = users.find(u => u.subject === "903")!;
const other = users.find(u => u.subject === "904")!;
assert.ok(owner && support && other, "Run support, calendar and menu before this test");

const schoolKey = "fac-test-a";
const name = "Facilities binding fixture";
const answers = {
  kind: "Independent", firstYear: 2031, capacity: 18, firstDayOfSchool: "2031-09-08",
  programDetails: [["Primary", "18", "17191", "10", "16", "17", "17", "17"]],
  enrollmentByYear: [10, 16, 17, 17, 17], sqftRent: 1400, rentPerSqft: 18,
  staffTeacherLeaders: 1, staffAssistants: 1, staffBeforeAfter: 0,
  salaryTL1: 45789, salaryAssistant: 27654, payrollTaxPct: 20, otherCostPerStudent: 800,
};
const denied = (p: Promise<unknown>) => assert.rejects(p,
  (e: any) => [400, 403, 404, 409, 410].includes(e.status), "Expected a controlled refusal");
const clients: Client[] = [];
const connector = async (user: typeof owner) => {
  const server = buildServer({ ...user, isStaff: false }, "https://example.test");
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "facilities-school-test", version: "1" });
  clients.push(client);
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (tool: string, args: Record<string, unknown>, error = false) => {
    const result: any = await client.callTool({ name: "facilities_" + tool, arguments: args });
    const data = JSON.parse(result.content[0].text);
    assert.equal(!!result.isError, error, JSON.stringify(data));
    return data;
  };
};

try {
  const school = await fixtureSchool(owner.id, { name, schoolKey, answers, addresses: ["West", "East"], leaders: [other.id] });
  const sibling = await fixtureSchool(owner.id, { name, addresses: ["Elsewhere"] });
  const mine = await svc.listSchools(owner.id);
  assert.ok(mine.some(s => s.schoolKey === schoolKey));
  assert.ok(!mine.some(s => s.schoolKey === "sup-c"), "guiding a school does not grant Facilities access");
  assert.ok(!(await svc.listSchools(other.id)).some(s => s.schoolKey === "sup-a"), "expired member");
  const menu = await menuFor(owner.id);
  const facilitiesLink = (key: string) => menu.schools.find(s => s.key === key)?.sections.flatMap(s => s.items).find(i => i.key === "facilities")?.href;
  assert.equal(facilitiesLink("sup-a"), "/facilities?schoolKey=sup-a");
  await denied(svc.createProject(owner.id, { name }, "web"));
  await denied(svc.createProject(owner.id, { name, schoolKey, sample: true }, "web"));
  const wrongSchool = await svc.startSchoolSearch(owner.id, sibling.schoolKey);
  const workspace = () => svc.schoolWorkspace(owner.id, schoolKey);
  const start = () => svc.startSchoolSearch(owner.id, schoolKey);
  const projectCount = () => asSystem(async q => (await q("SELECT count(*)::int AS n FROM facilities_projects"))[0].n);
  const count = await projectCount();
  const empty = await workspace();
  assert.equal(empty.school.schoolKey, schoolKey);
  assert.equal(empty.school.schoolName, wrongSchool.schoolName);
  assert.equal(empty.project, null, "a same-name school does not provide this search");
  assert.equal(empty.planning?.capacity, 18);
  assert.equal(empty.planning?.canApplySpace, true);
  assert.equal((await svc.schoolWorkspace(owner.id, sibling.schoolKey)).project?.id, wrongSchool.id);
  await denied(svc.schoolWorkspace(owner.id, "sup-c"));
  await denied(svc.startSchoolSearch(other.id, "sup-a"));
  await denied(svc.schoolWorkspace(support.id, schoolKey));
  assert.equal(await projectCount(), count, "navigation and refused starts never create analyses");

  const [first, second] = await Promise.all([start(), svc.startSchoolSearch(other.id, schoolKey)]);
  const id = first.id;
  assert.equal(id, second.id, "both leaders use one analysis for this school and search");
  assert.equal(first.schoolKey, schoolKey);
  assert.deepEqual([first.role, second.role].sort(), ["editor", "owner"]);
  assert.equal((await workspace()).project?.id, id);
  assert.equal((await start()).id, id);
  assert.equal(await projectCount(), count + 1);
  assert.equal(first.state.spaces[0].address, "West");
  assert.equal(second.state.spaces[1].address, "East");
  await denied(svc.linkSchool(owner.id, id, sibling.schoolKey, first.version, "web"));
  await denied(svc.updateProject(owner.id, id, [{ path: "spaces.0.address", value: "Replace West" }], null, "web"));
  await denied(svc.updateProject(owner.id, id, [{ path: "spaces.2.address", value: "Private address" }], null, "web"));
  await denied(svc.getProject(support.id, id));
  assert.ok(!(await svc.listProjects(support.id)).some(p => p.id === id));
  console.log("ok verified school, shared search entry for both leaders, no standalone or private listings");

  const project = await svc.updateProject(owner.id, id, [
    { path: "spaces.0.sqft", value: 1400 }, { path: "spaces.0.askingRent", value: 18 },
  ], first.version, "web");
  assert.equal(project.schoolKey, schoolKey);
  assert.equal(project.planning?.capacity, 18);
  assert.equal(project.planning?.rentMonthly, 2100);
  assert.deepEqual(project.state.school.children, [10, 16, 17, 17, 17]);
  assert.equal(project.state.prework1.openingDate, "2031-09-08");
  assert.ok(project.computed.spaces[0].screen?.rentShare, JSON.stringify(project.planning));
  assert.doesNotMatch(JSON.stringify(project.planning), /45789|17191|27654/);
  await denied(svc.updateProject(other.id, id, [{ path: "spaces.1.sqft", value: 1900 }], first.version, "web"));
  for (const path of ["school.children.0", "school.classrooms", "prework1.schoolName", "prework1.roles.0.who"]) {
    await assert.rejects(svc.updateProject(owner.id, id, [{ path, value: 2 }], null, "web"), /Planning|Staff/);
  }
  await assert.rejects(svc.removeProjectRow(owner.id, id, "prework1.roles", 0, null, "web"), /Staff/);
  console.log("ok planning projection, conflicting team edits and write protection");

  await svc.updateProject(other.id, id, [{ path: "spaces.1.sqft", value: 2000 }], null, "web");
  const [saved] = await asSystem(q => q("SELECT state, fg_window_id, fg_site_links FROM facilities_projects WHERE id = $1", [id]));
  assert.equal(saved.state.spaces[1].sqft, 2000);
  assert.ok(!("address" in saved.state.spaces[1]) && !("link" in saved.state.spaces[1]));
  assert.ok(!("planning" in saved.state) && !("zoningRefs" in saved.state));
  assert.ok(!("schoolName" in saved.state.prework1) && !("roles" in saved.state.prework1));
  assert.ok(!("children" in saved.state.school) && !("tuition" in saved.state.school));
  assert.equal(saved.fg_window_id, school.window?.id);
  assert.equal(saved.fg_site_links["space-1-0"], school.candidates[1].id);
  assert.doesNotMatch(JSON.stringify(saved.state), /2031-09-08|nonSpaceExpenses|45789|West|East/);
  await asSystem(q => q("UPDATE plan_exercises SET answers=$2 WHERE school_key=$1", [schoolKey, JSON.stringify({ ...answers, rentPerSqft: 12 })]));
  assert.equal((await svc.getProject(owner.id, id)).planning?.rentMonthly, 1400);
  console.log("ok revised facts and shared private analysis without duplicating planning inputs or addresses");

  const local = async () => (await asUser(other.id, q => dealProject(q, id))).state;
  assert.equal(searchJurisdiction(await local()), "", "linked searches never reuse a former school location");
  const where = await svc.updateProject(other.id, id, [
    { path: "prework2.jurisdiction", value: "Riverton, CA" },
    { path: "prework2.jurisdictionNotes", value: "City office confirmation" },
  ], null, "web");
  assert.equal(searchJurisdiction(await local()), "Riverton, CA");
  assert.notEqual(where.state.prework1.cityState, "Riverton, CA", "jurisdiction does not overwrite the school location");
  const oldLookup = zoningSubject(where.state, 0);
  const revised = await svc.updateProject(owner.id, id, [{ path: "prework2.jurisdiction", value: "Oak Hill, MN" }], where.version, "web");
  assert.notEqual(zoningSubject(revised.state, 0), oldLookup, "changing jurisdiction invalidates prior zoning lookups");
  await denied(svc.updateProject(support.id, id, [{ path: "prework2.jurisdiction", value: "No access" }], null, "web"));
  console.log("ok local jurisdiction, evidence and zoning results are separate from read-only school facts");

  const call = await connector(owner);
  // Either leader may have acquired the entry lock first. Only that leader
  // can authorize anonymous sharing beyond the school.
  const share = first.role === "owner" ? call : await connector(other);
  const limitedCall = await connector(support);
  const args = { project_id: id };
  const overview = await call("get_overview", args);
  assert.equal(overview.planning.rentMonthly, 1400);
  assert.equal(overview.search_jurisdiction, "Oak Hill, MN");
  assert.equal(overview.base_rent.target, "13%");
  assert.ok(overview.spaces[0].screen.rent_share.endsWith("%"));
  await limitedCall("get_overview", args, true);
  await call("preview_changes", { ...args, changes: [{ path: "school.children.0", value: 60 }] }, true);
  const letter = { ...args, body: "Terms for East" };
  await call("loi_save", letter, true);
  const east = { ...args, property_id: overview.spaces[1].property_id };
  await call("loi_save", { ...letter, ...east });
  assert.equal((await call("loi_list", east)).lois[0].body, letter.body);
  assert.equal((await call("loi_list", { ...args, property_id: overview.spaces[0].property_id })).lois.length, 0);
  const west = { ...args, property_id: overview.spaces[0].property_id };
  await call("loi_status", { ...east, status: "Agreed" });
  assert.equal((await share("share_terms", west)).canShare, false, "the letter covers only East");
  const before = await share("share_terms", east);
  assert.equal(before.preview.sqft, 2000);
  await svc.updateProject(owner.id, id, [{ path: "spaces.1.rentOffered", value: 22 }], null, "web");
  await share("share_terms", { ...east, share: true, preview_key: before.previewKey }, true);
  const current = await share("share_terms", east);
  assert.equal(current.preview.rentPerSqft, 22);
  assert.equal(current.preview.state, "MN");
  const shared = await share("share_terms", { ...east, share: true, preview_key: current.previewKey });
  assert.equal(shared.shared, true);
  assert.equal((await share("share_terms", west)).sharedElsewhere, true);
  await share("share_terms", { ...east, share: false, preview_key: shared.previewKey });
  assert.equal((await share("share_terms", east)).shared, false);
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date = current_date - 1 WHERE school_id=$1 AND person_id=7001", [school.id]));
  await call("get_overview", args, true);
  await denied(svc.getProject(owner.id, id));
  assert.equal((await svc.getProject(other.id, id)).id, id, "the second teacher leader still has access");
  console.log("ok connector parity, address-specific letters and expired membership");
} finally {
  await Promise.all(clients.map(client => client.close()));
  await cleanupFacilities();
}
process.exit(0);
