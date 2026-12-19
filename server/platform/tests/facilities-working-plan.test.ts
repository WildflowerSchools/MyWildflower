// Disposable Postgres only. Run support.test.ts, calendar.test.ts, menu.test.ts first.
// Two schools have the same name. A teacher leader at one is an ordinary member at the other.
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { asSystem, asUser, migratePlatform } from "../db";
import { buildServer } from "../mcp/tools";
import * as search from "../facilities/service";
import { applyFacilityDraft, previewFacilityDraft, previewRemoval, removeFacilityDraft } from "../facilities/workingPlan";
import * as plan from "../plan/service";
import { propertyId } from "@shared/facilities/property";
import type { Change } from "@shared/facilities/changes";

await migratePlatform();
const users = await asSystem(q => q<{ id: string; email: string; subject: string }>(
  "SELECT user_id AS id, email, subject FROM platform_identities WHERE provider = 'email' AND subject IN ('901','903','904')"));
const leader = users.find(u => u.subject === "901")!;
const support = users.find(u => u.subject === "903")!;
const member = users.find(u => u.subject === "904")!;
assert.ok(leader && support && member, "Run the support, calendar and menu fixtures first");
const school = "facility-working-a", secondSchool = "facility-working-b";
const name = "Seedling working plan test";
const who = { userId: leader.id, email: leader.email };
const answers = {
  firstYear: 2031, firstDayOfSchool: "2031-09-08", kind: "Independent", capacity: 18,
  enrollmentByYear: [10, 14, 17, 17, 17], programDetails: [["Primary", "18", "15000", "10", "14", "17", "17", "17"]],
  staffTeacherLeaders: 1, staffAssistants: 1, staffBeforeAfter: 0, salaryTL1: 45000,
  salaryAssistant: 27000, payrollTaxPct: 20, otherCostPerStudent: 800, startupCosts: 5000,
  sqftRent: 1400, rentPerSqft: 12, rentMonthsBefore: 1,
};
const cleanup = () => asSystem(async q => {
  await q("DELETE FROM plan_versions WHERE school_key IN ($1,$2)", [school, secondSchool]);
  await q("DELETE FROM plan_exercises WHERE school_key IN ($1,$2)", [school, secondSchool]);
  await q("DELETE FROM facilities_projects WHERE name = $1", [name]);
  await q(`DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id IN
    (SELECT id FROM mywildflower.school_relationships WHERE school_id IN (8651,8652))`);
  await q("DELETE FROM mywildflower.school_relationships WHERE school_id IN (8651,8652)");
  await q("DELETE FROM mywildflower.schools WHERE id IN (8651,8652) AND external_identifier IN ($1,$2)", [school, secondSchool]);
});

const record = (key = school) => asSystem(async q => (await q(
  "SELECT answers, facility_draft, updated_at::text AS revision, updated_by FROM plan_exercises WHERE school_key=$1", [key]))[0]);
const versions = () => asSystem(q => q("SELECT * FROM plan_versions WHERE school_key=$1 ORDER BY id", [school]));
const denied = (promise: Promise<unknown>, ...codes: number[]) =>
  assert.rejects(promise, (e: any) => codes.includes(e.status), "Expected a controlled refusal");
const listing = (index: number, address: string, sqft: number, price: number, work: number): Change[] =>
  Object.entries({
    address, sqft, askingRent: price, rentOffered: price, rentIncrease: 0, leaseYears: 5, leaseType: "Gross",
    monthsBeforeOpening: 2, freeMonths: 0, deposit: 1000, utilities: 1200, nnn: 0, cam: 0,
    "quotes.0.required": work, "quotes.0.nice": 9000, ti: Math.min(1500, work),
  }).map(([key, value]) => ({ path: `spaces.${index}.${key}`, value }));

const clients: Client[] = [];
async function connector(user: typeof leader) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = buildServer({ ...user, isStaff: false }, "https://example.test");
  const client = new Client({ name: "facilities-working-plan-test", version: "1" });
  clients.push(client);
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (tool: "preview" | "apply" | "restore", args: Record<string, unknown>, error = false) => {
    const response: any = await client.callTool({ name: "facilities_plan_" + tool, arguments: args });
    assert.equal(!!response.isError, error, response.content[0].text);
    return JSON.parse(response.content[0].text);
  };
}

await cleanup();
try {
  await asSystem(async q => {
    await q("INSERT INTO mywildflower.schools(id,external_identifier,name) VALUES (8651,$1,'Seedling'),(8652,$2,'Seedling')", [school, secondSchool]);
    await q("INSERT INTO mywildflower.school_relationships(person_id,school_id) VALUES (7001,8651),(7004,8651),(7004,8652)");
    await q(`INSERT INTO mywildflower.taggings(tag_id,taggable_type,taggable_id,context)
      SELECT 1,'SchoolRelationship',id,'roles' FROM mywildflower.school_relationships
      WHERE (person_id=7001 AND school_id=8651) OR (person_id=7004 AND school_id=8652)`);
    await q("INSERT INTO plan_exercises(school_key,answers) VALUES ($1,$2)", [secondSchool, JSON.stringify(answers)]);
  });
  const sibling = await record(secondSchool);
  const project = await search.createProject(leader.id, { name, schoolKey: school }, "web");
  await search.addMember(leader.id, project.id, member.email, "editor", "web");
  await search.addMember(leader.id, project.id, support.email, "editor", "web");
  const saved = await search.updateProject(leader.id, project.id, [
    ...listing(0, "10 Pine Lane", 1200, 18, 3000), ...listing(1, "20 Elm Road", 1800, 16, 0),
  ], null, "web");
  const a = propertyId(saved.state, 0), b = propertyId(saved.state, 1);
  const preview = (propertyId: string, startupOverlap = 0) =>
    previewFacilityDraft(leader.id, project.id, { propertyId, startupOverlap });
  const request = (p: Awaited<ReturnType<typeof preview>>) => ({
    propertyId: p.proposed!.propertyId, startupOverlap: p.proposed!.startupOverlap,
    expectedVersion: p.projectVersion, planRevision: p.planRevision, action: "apply" as const, confirmed: true as const,
  });
  const apply = (p: Awaited<ReturnType<typeof preview>>) => applyFacilityDraft(leader.id, project.id, request(p), "web");

  for (const sample of [true, false]) {
    const unlinked = await search.createProject(leader.id, { name, sample }, "web");
    await denied(previewFacilityDraft(leader.id, unlinked.id, { propertyId: a }), 400, 403, 409);
  }
  await denied(preview(a), 409);
  await plan.saveExercises(who, school, { schoolName: "Seedling", answers });
  const baseline = await record();
  const annual = await plan.createVersion(who, { schoolKey: school, from: "exercises", fiscalYear: 2031 });
  // A ratified budget and tuition schedule predate the search. Keep another draft for comparison.
  await asSystem(q => q(`UPDATE plan_versions SET status='approved', tuition_status='approved',
    approved_on='2031-04-01', tuition_approved_on='2031-04-01' WHERE id=$1`, [annual.id]));
  await plan.createVersion(who, { schoolKey: school, from: "exercises", fiscalYear: 2032 });
  const originals = await versions();
  const initial = await preview(a, 1000);
  assert.deepEqual(await record(), baseline, "a preview saves nothing");
  assert.equal(initial.current, null);
  const estimate = (await search.getProject(leader.id, project.id)).planning!;
  assert.equal(estimate.canApplySpace, true);
  assert.deepEqual(estimate.estimatedYearCosts, initial.before.years.map(y => y.facility),
    "a quick trial uses the saved plan before any space is applied");
  assert.equal(initial.proposed?.address, "10 Pine Lane");
  assert.equal(initial.proposed?.requiredWorkNet, 1500);
  assert.equal(initial.proposed?.temporaryFloat, 1500);
  assert.equal(initial.proposed?.years[0].rent, 21600);
  assert.equal(initial.proposed?.years[4].rent, 21600, "explicit zero escalation survives a preview");
  assert.equal(initial.proposed?.deposit, 1000);
  assert.notEqual(initial.after.years[0].cashChange, initial.before.years[0].cashChange);
  assert.equal(initial.after.years[0].cashChange, initial.after.years[0].net - 1000, "the deposit affects cash only");
  assert.equal(initial.after.years[1].cashChange, initial.after.years[1].net, "deposit counted once");
  assert.equal(initial.after.peakStartupFundingNeed - initial.before.peakStartupFundingNeed,
    initial.proposed!.beforeOpening - 1400 + 1000 + 3000 - 1000, "replace pre-rent, fund gross work, remove overlap once");
  console.log("ok independent, dated cost preview leaves plans and versions untouched");

  const pending = request(initial);
  for (const user of [member, support]) {
    assert.equal((await search.getProject(user.id, project.id)).role, "editor");
    await denied(applyFacilityDraft(user.id, project.id, pending, "web"), 403);
    // Planning RLS now hides the row even from a project editor.
    assert.deepEqual(await asUser(user.id, q => q("UPDATE plan_exercises SET facility_draft=$2 WHERE school_key=$1 RETURNING school_key",
      [school, JSON.stringify(initial.proposed)])), []);
  }
  const viewer = await search.createProject(member.id, { name, schoolKey: school }, "web");
  await search.addMember(member.id, viewer.id, leader.email, "viewer", "web");
  await denied(applyFacilityDraft(leader.id, viewer.id, pending, "web"), 403);
  await denied(applyFacilityDraft(leader.id, project.id, { ...pending, confirmed: false }, "web"), 400);
  await assert.rejects(asUser(leader.id, q => q("UPDATE plan_exercises SET facility_draft=$2 WHERE school_key=$1",
    [school, JSON.stringify({ ...initial.proposed, address: "Wrong address" })])), (e: any) => e.code === "42501");
  await denied(applyFacilityDraft(leader.id, project.id, { ...pending, propertyId: b }, "claude"), 409);
  await denied(applyFacilityDraft(leader.id, project.id, { ...pending, startupOverlap: 0 }, "web"), 409);
  await denied(preview(a, 5001), 400, 409);
  await denied(preview("space-0-99"), 400, 404, 409);
  assert.deepEqual(await record(), baseline);
  console.log("ok project access, support and leading another school do not authorize changes");

  // Even when the price is the same, a changed plan or newer project requires a fresh preview.
  await asSystem(q => q("UPDATE plan_exercises SET updated_at=updated_at+interval '1 microsecond' WHERE school_key=$1", [school]));
  await denied(apply(initial), 409);
  const preEdit = await preview(a, 1000);
  await search.updateProject(leader.id, project.id, [{ path: "spaces.0.rentOffered", value: 20 }], preEdit.projectVersion, "web");
  await denied(apply(preEdit), 409);
  assert.equal((await record()).facility_draft, null);
  const candidate = await preview(a, 1000);
  const accepted = await apply(candidate);
  const selected = await record();
  assert.ok(accepted.changed);
  assert.equal((await apply(candidate)).changed, false);
  assert.deepEqual(await record(), selected, "retry cannot change the original save date");
  assert.equal(accepted.current?.rentPerSqft, 20);
  assert.equal(accepted.current?.startupOverlap, 1000);
  assert.equal(selected.facility_draft.projectId, project.id);
  assert.equal(selected.facility_draft.propertyId, a);
  assert.equal(selected.facility_draft.years[0].rent, 24000);
  assert.deepEqual(selected.answers, baseline.answers);
  assert.deepEqual(await versions(), originals);
  assert.deepEqual(await record(secondSchool), sibling);
  console.log("ok stale preview rejected, explicit apply affects only the working plan");

  const schoolPlan = await plan.getExercises(leader.id, school);
  const projected = (await search.getProject(leader.id, project.id)).planning!;
  assert.equal(projected.canApplySpace, true);
  assert.equal((await search.getProject(member.id, project.id)).planning?.canApplySpace, false);
  assert.equal((await search.getProject(support.id, project.id)).planning, null);
  assert.equal(projected.plannedArea, 1200);
  assert.equal(projected.rentMonthly, 2000);
  assert.equal(projected.rentBeforeOpening, accepted.current!.upfront);
  assert.equal(projected.activeSpace?.address, accepted.current!.address);
  assert.equal(projected.activeSpace?.propertyId, a);
  assert.equal(projected.activeSpace?.projectVersion, candidate.projectVersion);
  assert.deepEqual(projected.activeSpace?.yearCosts, candidate.after.years.map(year => year.facility));
  assert.equal(schoolPlan.canRestoreSpace, true);
  assert.deepEqual(schoolPlan.facilityDraft, accepted.current);
  assert.deepEqual(schoolPlan.fiveYear.years.map(year => year.cashChange), candidate.after.years.map(year => year.cashChange));
  assert.equal(schoolPlan.fiveYear.peakStartupFundingNeed, candidate.after.peakStartupFundingNeed);
  const draft = await plan.createVersion(who, { schoolKey: school, from: "exercises", fiscalYear: 2035 });
  assert.equal(draft.inputs!.facilities.rentMonthly, 2000);
  assert.equal(draft.inputs!.facilities.squareFeet, 1200);
  assert.equal(draft.inputs!.facilities.utilitiesMonthly, accepted.current!.years[4].utilities / 12, "Year 5 uses its own projected utilities");
  assert.equal(draft.inputs!.facilities.rentMonths, 12);
  await denied(plan.createVersion(who, { schoolKey: school, from: "exercises", fiscalYear: 2041 }), 400);
  const withNewAnnual = await versions();
  assert.deepEqual(withNewAnnual.filter(v => v.id !== draft.id), originals);
  console.log("ok Planning and Facilities agree, new annual drafts carry costs and old versions stay locked");

  const restoreFirst = await previewRemoval(leader.id, school);
  await search.updateProject(leader.id, project.id, [{ path: "spaces.0.rentOffered", value: 36 }], null, "web");
  assert.deepEqual(await record(), selected, "changing a negotiation cannot rewrite the saved cost snapshot");
  const second = await preview(b);
  assert.equal(second.current?.rentPerSqft, 20);
  assert.equal(second.proposed?.address, "20 Elm Road");
  assert.equal(second.proposed?.requiredWork, 0);
  assert.equal(second.proposed?.years[0].rent, 28800);
  const tool = await connector(leader), unauthorized = await connector(member);
  const choice = { project_id: project.id, property_id: b, startup_overlap: 0 };
  await unauthorized("preview", choice, true);
  const viaConnector = await tool("preview", choice);
  assert.equal(viaConnector.planRevision, second.planRevision);
  assert.deepEqual(viaConnector.after, second.after);
  const confirmation = { ...choice, expected_version: second.projectVersion, plan_revision: second.planRevision, confirmed: true };
  await unauthorized("apply", confirmation, true);
  await tool("apply", { ...confirmation, plan_revision: candidate.planRevision }, true);
  assert.deepEqual(await record(), selected);
  const result = await tool("apply", confirmation);
  assert.equal(result.current?.propertyId, b);
  const replaced = await record();
  assert.equal(replaced.facility_draft.requiredWorkNet, 0);
  assert.equal(replaced.facility_draft.startupOverlap, 0);
  const replacement = (await search.getProject(leader.id, project.id)).planning!;
  assert.equal(replacement.activeSpace?.propertyId, b);
  assert.equal(replacement.plannedArea, 1800);
  assert.equal(replacement.rentMonthly, 2400);
  assert.deepEqual(replaced.answers, baseline.answers);
  await denied(removeFacilityDraft(leader.id, school, { confirmed: true, planRevision: restoreFirst.planRevision }, "web"), 409);
  assert.deepEqual(await record(), replaced);
  console.log("ok new address replaces prior costs, stale removal cannot undo another person's choice");

  await search.setArchived(leader.id, project.id, true, "web");
  await denied(apply(second), 400, 403, 409);
  const undo = await tool("restore", { school_key: school });
  assert.equal(undo.planRevision, (await previewRemoval(leader.id, school)).planRevision);
  assert.equal(undo.after.years[0].facility, initial.before.years[0].facility);
  await unauthorized("restore", { school_key: school }, true);
  const remove = { confirmed: true as const, planRevision: undo.planRevision };
  await denied(removeFacilityDraft(member.id, school, remove, "web"), 403);
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date=current_date-1 WHERE school_id=8651 AND person_id=7001"));
  await denied(removeFacilityDraft(leader.id, school, remove, "web"), 403);
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date=NULL WHERE school_id=8651 AND person_id=7001"));
  assert.deepEqual(await record(), replaced);
  const undone = await tool("restore", { school_key: school, plan_revision: undo.planRevision, confirmed: true });
  assert.equal(undone.current, null);
  assert.ok(undone.changed);
  assert.equal((await removeFacilityDraft(leader.id, school, remove, "web")).changed, false);
  const events = await asSystem(q => q(`SELECT source,detail FROM facilities_events WHERE project_id=$1
    AND action IN ('used space in working plan','restored planning estimates') ORDER BY at`, [project.id]));
  assert.deepEqual(events.map(event => event.source), ["web", "claude", "claude"]);
  for (const event of events) assert.deepEqual(Object.keys(event.detail).sort(), ["projectVersion", "propertyId"]);
  assert.equal((await record()).facility_draft, null);
  assert.deepEqual((await record()).answers, baseline.answers);
  assert.deepEqual(await versions(), withNewAnnual, "neither ratified nor draft annual plans have changed");
  const restored = (await search.getProject(leader.id, project.id)).planning!;
  assert.ok(!restored.activeSpace);
  assert.equal(restored.plannedArea, answers.sqftRent);
  assert.equal(restored.rentMonthly, 1400);
  assert.equal(restored.rentBeforeOpening, 1400);
  const estimates = (await plan.getExercises(leader.id, school)).fiveYear;
  assert.equal(estimates.peakStartupFundingNeed, initial.before.peakStartupFundingNeed);
  assert.deepEqual(estimates.years.map(year => year.cumulativeCash), initial.before.years.map(year => year.cumulativeCash));
  assert.deepEqual(await record(secondSchool), sibling);
  console.log("ok only current school leaders restore estimates, even after the project is archived");
} finally {
  await Promise.all(clients.map(client => client.close()));
  await cleanup();
}
process.exit(0);
