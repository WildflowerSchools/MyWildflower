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
const cleanup = () => asSystem(async q => {
  await q("DELETE FROM facilities_projects WHERE name = $1 OR school_key = $2", [name, schoolKey]);
  await q("DELETE FROM plan_exercises WHERE school_key = $1", [schoolKey]);
  await q(`DELETE FROM mywildflower.taggings WHERE taggable_type = 'SchoolRelationship' AND taggable_id IN
    (SELECT id FROM mywildflower.school_relationships WHERE school_id = 8319)`);
  await q("DELETE FROM mywildflower.school_relationships WHERE school_id = 8319");
  await q("DELETE FROM mywildflower.schools WHERE id = 8319 AND external_identifier = $1", [schoolKey]);
});
const connector = async (user: typeof owner) => {
  const server = buildServer({ ...user, isStaff: false }, "https://example.test");
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "facilities-school-test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (tool: string, args: Record<string, unknown>, error = false) => {
    const result: any = await client.callTool({ name: "facilities_" + tool, arguments: args });
    const data = JSON.parse(result.content[0].text);
    assert.equal(!!result.isError, error, JSON.stringify(data));
    return data;
  };
};

await cleanup();
try {
  await asSystem(async q => {
    await q("INSERT INTO mywildflower.schools (id, external_identifier, name) VALUES (8319,$1,'Acorn')", [schoolKey]);
    await q("INSERT INTO mywildflower.school_relationships (person_id, school_id) VALUES (7001,8319)");
    await q(`INSERT INTO mywildflower.taggings (tag_id, taggable_type, taggable_id, context)
      SELECT 1, 'SchoolRelationship', id, 'roles' FROM mywildflower.school_relationships
      WHERE person_id = 7001 AND school_id = 8319`);
    await q("INSERT INTO plan_exercises (school_key, answers) VALUES ($1,$2)", [schoolKey, JSON.stringify(answers)]);
  });
  const mine = await svc.listSchools(owner.id);
  assert.ok(mine.some(s => s.schoolKey === schoolKey));
  assert.ok(!mine.some(s => s.schoolKey === "sup-c"), "guiding a school alone does not grant Facilities school access");
  assert.ok(!(await svc.listSchools(other.id)).some(s => s.schoolKey === "sup-a"), "expired member");
  const menu = await menuFor(owner.id);
  const facilitiesLink = (key: string) => menu.schools.find(s => s.key === key)?.sections.flatMap(s => s.items).find(i => i.key === "facilities")?.href;
  assert.equal(facilitiesLink("sup-a"), "/facilities?schoolKey=sup-a");
  await assert.rejects(svc.createProject(other.id, { name, schoolKey }, "web"), /current member/);
  await assert.rejects(svc.createProject(support.id, { name, schoolKey }, "web"), /current member/);
  await assert.rejects(svc.createProject(owner.id, { name, schoolKey, sample: true }, "web"), /Practice/);
  const practice = await svc.createProject(owner.id, { name, sample: true }, "web");
  assert.equal(practice.sample, true);
  await assert.rejects(svc.linkSchool(owner.id, practice.id, schoolKey, practice.version, "web"), /Practice/);
  await assert.rejects(asUser(owner.id, q => q("UPDATE facilities_projects SET school_key=$1 WHERE id=$2", [schoolKey, practice.id])), /Only an owner/);
  console.log("ok verified membership, school menu and practice exclusions");

  const legacy = await svc.createProject(owner.id, { name, schoolName: "Acorn" }, "web");
  assert.equal(legacy.linked, false, "matching names do not identify a school");
  const wrongSchool = await svc.createProject(owner.id, { name, schoolKey: "sup-a" }, "web");
  const workspace = () => svc.schoolWorkspace(owner.id, schoolKey);
  const start = () => svc.startSchoolSearch(owner.id, schoolKey);
  const projectCount = () => asSystem(async q => (await q("SELECT count(*)::int AS n FROM facilities_projects"))[0].n);
  const count = await projectCount();
  const empty = await workspace();
  assert.equal(empty.school.schoolKey, schoolKey);
  assert.equal(empty.school.schoolName, wrongSchool.schoolName);
  assert.equal(empty.project, null, "skip practice, unlinked and same-name projects at another school");
  assert.equal(empty.planning?.capacity, 18, "Getting started can read Planning before a search exists");
  assert.equal(empty.planning?.canApplySpace, true, "the owner is a teacher leader for this school");
  assert.equal((await svc.schoolWorkspace(owner.id, "sup-a")).project?.id, wrongSchool.id);
  await assert.rejects(svc.schoolWorkspace(owner.id, "sup-c"), /current member/);
  await assert.rejects(svc.startSchoolSearch(other.id, "sup-a"), /current member/);
  await assert.rejects(svc.schoolWorkspace(support.id, schoolKey), /current member/);
  assert.equal(await projectCount(), count, "navigation and refused starts never create projects");

  const [first, second] = await Promise.all([start(), start()]);
  assert.equal(first.id, second.id, "simultaneous starts reuse the same search");
  assert.equal(first.schoolKey, schoolKey);
  assert.equal(first.sample, false);
  assert.equal(first.role, "owner");
  assert.equal((await workspace()).project?.id, first.id);
  assert.equal((await start()).id, first.id);
  assert.equal(await projectCount(), count + 1);
  await svc.setArchived(owner.id, first.id, true, "web");
  assert.equal((await workspace()).project, null, "archived searches are never the landing page");
  assert.equal(await projectCount(), count + 1);
  console.log("ok school entry is read-only, concurrent starts reuse one active search, and schools stay separate");

  // A school relationship does not grant access to someone else's private search.
  await asSystem(q => q("INSERT INTO mywildflower.school_relationships (person_id, school_id) VALUES (7004,8319)"));
  const mineAgain = await start();
  assert.notEqual(mineAgain.id, first.id, "an explicit start does not reopen an archived project");
  assert.equal((await svc.schoolWorkspace(other.id, schoolKey)).project, null);
  const invited = await svc.createProject(other.id, { name, schoolKey }, "web");
  await svc.addMember(other.id, invited.id, owner.email, "viewer", "web");
  assert.equal((await workspace()).project?.id, mineAgain.id, "prefer editable searches over a newer view-only invitation");
  await svc.addMember(other.id, invited.id, owner.email, "editor", "web");
  assert.equal((await workspace()).project?.id, invited.id, "open the most recent editable search");
  await svc.setArchived(owner.id, mineAgain.id, true, "web");
  await svc.addMember(other.id, invited.id, owner.email, "viewer", "web");
  assert.equal((await start()).role, "viewer", "a repeated start cannot upgrade access");
  await asSystem(q => q("DELETE FROM mywildflower.school_relationships WHERE school_id=8319 AND person_id=7004"));
  await assert.rejects(svc.schoolWorkspace(other.id, schoolKey), /current member/);
  console.log("ok direct entry preserves project access and checks active school membership each time");

  const id = legacy.id;
  const old = await svc.updateProject(owner.id, id, [
    { path: "prework1.cityState", value: "Old manual city" },
    { path: "prework1.roles.0.who", value: "Old assignment" },
    { path: "spaces.0.address", value: "West" }, { path: "spaces.0.sqft", value: 1400 },
    { path: "spaces.0.askingRent", value: 18 }, { path: "spaces.1.address", value: "East" },
  ], legacy.version, "web");
  await svc.addMember(owner.id, id, other.email, "editor", "web");
  await assert.rejects(svc.linkSchool(other.id, id, "sup-b", old.version, "web"), /Only an owner/);
  await assert.rejects(svc.linkSchool(owner.id, id, schoolKey, legacy.version, "web"), /Reload/);
  const project = await svc.linkSchool(owner.id, id, schoolKey, old.version, "web");
  assert.equal(project.version, old.version + 1);
  assert.equal(project.schoolKey, schoolKey);
  assert.equal(project.planning?.capacity, 18);
  assert.equal(project.planning?.rentMonthly, 2100);
  assert.deepEqual(project.state.school.children, [10, 16, 17, 17, 17]);
  assert.equal(project.state.prework1.openingDate, "2031-09-08");
  assert.equal(project.state.prework1.roles[0].who, "Old assignment");
  assert.ok(project.computed.spaces[0].screen?.rentShare, JSON.stringify(project.planning));
  assert.doesNotMatch(JSON.stringify(project.planning), /45789|17191|27654/);
  assert.equal((await svc.linkSchool(owner.id, id, schoolKey, old.version, "web")).version, project.version);
  await assert.rejects(svc.linkSchool(owner.id, id, "sup-a", project.version, "web"), /different school/);
  for (const path of ["school.children.0", "school.classrooms", "prework1.schoolName", "prework1.roles.0.who"]) {
    await assert.rejects(svc.updateProject(owner.id, id, [{ path, value: 2 }], null, "web"), /Planning|Staff/);
  }
  await assert.rejects(svc.removeProjectRow(owner.id, id, "prework1.roles", 0, null, "web"), /Staff/);
  console.log("ok explicit owner link, version check, projection, retention and write protection");

  await svc.setWildflowerSharing(owner.id, id, true, "web");
  for (const u of [other, support]) {
    const limited = await svc.getProject(u.id, id);
    assert.equal(limited.linked, true);
    assert.equal(limited.planning, null);
    assert.equal(limited.schoolKey, null);
    assert.equal(limited.computed.spaces[0].screen?.rentShare, null);
    assert.equal(limited.state.spaces[0].address, "West");
    const list = (await svc.listProjects(u.id)).find(p => p.id === id);
    assert.equal(list?.schoolName, "");
    assert.doesNotMatch(JSON.stringify([limited, list, await svc.history(u.id, id)]), /fac-test-a|Old manual city|Old assignment|2031-09-08/);
  }
  await svc.updateProject(other.id, id, [{ path: "spaces.1.sqft", value: 2000 }], null, "web");
  const [saved] = await asSystem(q => q("SELECT state FROM facilities_projects WHERE id = $1", [id]));
  assert.equal(saved.state.prework1.cityState, "Old manual city");
  assert.equal(saved.state.spaces[1].sqft, 2000);
  assert.doesNotMatch(JSON.stringify(saved), /2031-09-08|nonSpaceExpenses|45789/);
  await asSystem(q => q("UPDATE plan_exercises SET answers=$2 WHERE school_key=$1", [schoolKey, JSON.stringify({ ...answers, rentPerSqft: 12 })]));
  assert.equal((await svc.getProject(owner.id, id)).planning?.rentMonthly, 1400);
  console.log("ok project editors and support cannot read school facts, no snapshot stored, fresh reads");

  const local = async () => (await asUser(other.id, q => dealProject(q, id))).state;
  assert.equal(searchJurisdiction(await local()), "", "linked searches never reuse a former school location");
  const where = await svc.updateProject(other.id, id, [
    { path: "prework2.jurisdiction", value: "Riverton, CA" },
    { path: "prework2.jurisdictionNotes", value: "City office confirmation" },
  ], null, "web");
  assert.equal(searchJurisdiction(await local()), "Riverton, CA");
  assert.equal(where.state.prework1.cityState, "", "an editor cannot access or change the school location");
  const oldLookup = zoningSubject(where.state, 0);
  const revised = await svc.updateProject(owner.id, id, [{ path: "prework2.jurisdiction", value: "Oak Hill, MN" }], where.version, "web");
  assert.notEqual(zoningSubject(revised.state, 0), oldLookup, "changing jurisdiction invalidates prior zoning lookups");
  await assert.rejects(svc.updateProject(support.id, id, [{ path: "prework2.jurisdiction", value: "No access" }], null, "web"), /not change/);
  console.log("ok local jurisdiction, evidence and zoning results are separate from read-only school facts");

  const call = await connector(owner);
  const limitedCall = await connector(other);
  const args = { project_id: id };
  const overview = await call("get_overview", args);
  assert.equal(overview.planning.rentMonthly, 1400);
  assert.equal(overview.search_jurisdiction, "Oak Hill, MN");
  assert.equal(overview.base_rent.target, "13%");
  assert.ok(overview.spaces[0].screen.rent_share.endsWith("%"));
  assert.equal((await limitedCall("get_overview", args)).planning, null);
  await call("preview_changes", { ...args, changes: [{ path: "school.children.0", value: 60 }] }, true);
  const fresh = await call("create_project", { name, school_key: schoolKey });
  assert.equal(fresh.project.school_key, schoolKey);
  const letter = { ...args, body: "Terms for East" };
  await call("loi_save", letter, true);
  const east = { ...args, property_id: overview.spaces[1].property_id };
  await call("loi_save", { ...letter, ...east });
  assert.equal((await call("loi_list", east)).lois[0].body, letter.body);
  assert.equal((await call("loi_list", { ...args, property_id: overview.spaces[0].property_id })).lois.length, 0);
  const west = { ...args, property_id: overview.spaces[0].property_id };
  await call("loi_status", { ...east, status: "Agreed" });
  assert.equal((await call("share_terms", west)).canShare, false, "the letter covers only East");
  const before = await call("share_terms", east);
  assert.equal(before.preview.sqft, 2000);
  await svc.updateProject(owner.id, id, [{ path: "spaces.1.rentOffered", value: 22 }], null, "web");
  await call("share_terms", { ...east, share: true, preview_key: before.previewKey }, true);
  const current = await call("share_terms", east);
  assert.equal(current.preview.rentPerSqft, 22);
  assert.equal(current.preview.state, "MN");
  const shared = await call("share_terms", { ...east, share: true, preview_key: current.previewKey });
  assert.equal(shared.shared, true);
  assert.equal((await call("share_terms", west)).sharedElsewhere, true);
  await call("share_terms", { ...east, share: false, preview_key: shared.previewKey });
  assert.equal((await call("share_terms", east)).shared, false);
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date = current_date - 1 WHERE school_id=8319"));
  assert.equal((await call("get_overview", args)).planning, null, "school access expires even for the project owner");
  console.log("ok connector parity, address-specific letters and expired membership");
} finally {
  await cleanup();
}
process.exit(0);
