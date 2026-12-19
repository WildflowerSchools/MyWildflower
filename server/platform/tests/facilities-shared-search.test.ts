// Disposable Postgres only. Run support, calendar and menu first. Field Guide is entirely in memory.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../mcp/tools";
import { asSystem, asUser, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import * as projects from "../facilities/service";
import { getSchoolSearch, getSharedSearch, previewSearch, confirmSearch } from "../facilities/sharedSearch";
import { blankState } from "@shared/facilities/model";
import { propertyId, propertyIndex } from "@shared/facilities/property";
import type { SearchCandidate, SharedSearch } from "@shared/facilities/sharedSearch";

await migratePlatform();
const users = await asSystem(q => q<{ id: string; email: string; subject: string }>(
  "SELECT user_id AS id, email, subject FROM platform_identities WHERE provider='email' AND subject IN ('901','903','904')"));
const tl = users.find(u => u.subject === "901")!;
const staff = users.find(u => u.subject === "903")!;
const member = users.find(u => u.subject === "904")!;
assert.ok(tl && staff && member, "Run support, calendar and menu first");

const school = "shared-search-a", other = "shared-search-b", name = "Shared search fixture";
const fgId = randomUUID(), otherId = randomUUID();
const cleanup = () => asSystem(async q => {
  await q("DELETE FROM facilities_projects WHERE school_key=$1", [school]);
  await q(`DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id IN
    (SELECT id FROM mywildflower.school_relationships WHERE school_id IN (8677,8678))`);
  await q("DELETE FROM mywildflower.school_relationships WHERE school_id IN (8677,8678)");
  await q("DELETE FROM mywildflower.schools WHERE id IN (8677,8678) AND external_identifier IN ($1,$2)", [school, other]);
});
const denied = (request: Promise<unknown>, ...codes: number[]) => assert.rejects(request,
  (e: any) => (codes.length ? codes : [400, 403, 404, 409, 410]).includes(e.status), "Expected a controlled refusal");
const newWindow = (sequence: number) => ({
  id: randomUUID(), sequence, openedOn: "2031-02-01", geographies: ["North"], pursuingLease: true, pursuingPurchase: false,
});
const candidate = (label: string): SearchCandidate => ({
  id: randomUUID(), name: label, status: "Considering", revision: "2031-02-02T10:00:00.000Z",
  street: null, city: null, state: null, postalCode: null, selectedLocationId: null,
});
const active: Pick<SharedSearch, "window" | "candidates"> = { window: null, candidates: [] };
const calls: { url: string; actor: string | null }[] = [];
const posts: { key: string | null; body: Record<string, unknown> }[] = [];
let offline = false;
process.env.SESSION_SECRET = randomUUID();
process.env.MW_STAGING = "1";
process.env.FIELD_GUIDE_API_URL = "https://field-guide.replit.dev";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "fixture";
setFieldGuideFetch(async (url, init) => {
  const headers = new Headers(init?.headers);
  calls.push({ url: String(url), actor: headers.get("x-acting-for") });
  if (offline) throw new TypeError("Offline");
  if (init?.method === "GET") return Response.json({ ...active,
    candidates: active.candidates.map(c => ({ ...c, notes: "Staff-only notes" })) });
  const body = JSON.parse(String(init?.body));
  posts.push({ key: headers.get("idempotency-key"), body });
  if (body.action === "open") {
    active.window ??= newWindow(1);
    return Response.json(active);
  }
  if (!active.window || body.windowId !== active.window.id) return Response.json({ error: "Search changed" }, { status: 409 });
  const row = body.action === "add" ? candidate(body.name) : active.candidates.find(c => c.id === body.candidateId);
  if (!row || (body.action !== "add" && body.revision !== row.revision)) return Response.json({ error: "Site changed" }, { status: 409 });
  if (body.action === "add") active.candidates.push(row);
  if (body.action === "select" && body.confirm === true) {
    row.status = "Selected";
    row.selectedLocationId = randomUUID();
  } else if (body.action === "add" || body.action === "edit") {
    Object.assign(row, { name: body.name, street: body.street ?? null, city: body.city ?? null, state: body.state ?? null,
      postalCode: body.postalCode ?? null, status: body.status ?? "Considering" });
  } else return Response.json({ error: "Unknown action" }, { status: 400 });
  row.revision = new Date(Date.UTC(2031, 2, 1, 10, posts.length)).toISOString();
  return Response.json({ ...active, candidateId: row.id });
});

const mcp = new Client({ name: "facilities-shared-search-test", version: "1" });
const [a, b] = InMemoryTransport.createLinkedPair();
const server = buildServer({ ...tl, isStaff: false }, "https://example.test");
await Promise.all([server.connect(a), mcp.connect(b)]);
async function call(suffix: string, args: Record<string, unknown>) {
  const result: any = await mcp.callTool({ name: "facilities_shared_search" + suffix, arguments: args });
  assert.ok(!result.isError, result.content[0].text);
  return JSON.parse(result.content[0].text);
}
await cleanup();
try {
  await asSystem(async q => {
    await q(`INSERT INTO mywildflower.schools (id,external_identifier,name,fg_school_id) VALUES
      (8677,$1,'Pine',$3),(8678,$2,'Pine',$4)`, [school, other, fgId, otherId]);
    await q("INSERT INTO mywildflower.school_relationships (person_id,school_id) VALUES (7001,8677),(7004,8677),(7004,8678)");
    await q(`INSERT INTO mywildflower.taggings (tag_id,taggable_type,taggable_id,context)
      SELECT 1,'SchoolRelationship',id,'roles' FROM mywildflower.school_relationships
      WHERE (school_id=8677 AND person_id=7001) OR (school_id=8678 AND person_id=7004)`);
  });
  const records = () => asSystem(q => q("SELECT id, to_jsonb(p)->>'name' AS name, fg_search_school_id, fg_window_id, fg_site_links, state, version FROM facilities_projects p WHERE school_key=$1", [school]));
  const start = () => projects.startSchoolSearch(tl.id, school, "web");
  const request = { school_key: school };
  const startTool = async (args: Record<string, unknown>, fails = false) => {
    const response: any = await mcp.callTool({ name: "facilities_start_search", arguments: { ...request, ...args } });
    assert.equal(!!response.isError, fails, response.content[0].text);
    return JSON.parse(response.content[0].text);
  };
  const tools = (await mcp.listTools()).tools.map(tool => tool.name);
  assert.ok(tools.includes("facilities_start_search"));
  assert.ok(!tools.includes("facilities_create_project") && !tools.includes("facilities_link_school"));
  for (const who of [member, staff]) {
    await denied(getSchoolSearch(who.id, school));
    await denied(projects.startSchoolSearch(who.id, school));
  }
  for (const params of [{ name }, { name, sample: true }, { name, schoolKey: school }]) {
    await denied(projects.createProject(tl.id, params, "web"));
  }
  await assert.rejects(asUser(tl.id, q => q(
    "INSERT INTO facilities_projects (state, created_by, school_key) VALUES ($1,wf_me(),$2)",
    [JSON.stringify(blankState()), school])), /search|Field Guide|permission denied/i);
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id=$1 WHERE id=8678", [fgId]));
  await denied(start());
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id=$1 WHERE id=8678", [otherId]));
  process.env.FIELD_GUIDE_API_URL = "https://outside-development.invalid";
  await denied(start(), 503);
  process.env.FIELD_GUIDE_API_URL = "https://field-guide.replit.dev";
  assert.equal(calls.length, 0, "unauthorized schools and ambiguous matches make no remote requests");
  assert.equal((await projects.schoolWorkspace(tl.id, school)).project, null);
  assert.equal((await call("", request)).window, null);
  offline = true;
  await denied(start(), 503);
  offline = false;
  const review = await startTool({});
  assert.ok(review.confirmation_key);
  active.window = newWindow(1);
  await startTool({ confirmation_key: review.confirmation_key }, true);
  assert.equal(posts.length, 0, "reading, failed starts and stale previews do not open searches");
  assert.equal((await records()).length, 0, "there is no independent local search");
  console.log("ok no standalone or practice searches, stale starts or ambiguous school links");

  active.window = null;
  const [first, second] = await Promise.all([start(), start()]);
  const { id } = first;
  assert.equal(second.id, id);
  assert.equal((await start()).id, id);
  assert.deepEqual(posts.map(p => p.body.action), ["open"], "concurrent starts open one search");
  const analyses = await records();
  assert.equal(analyses.length, 1);
  assert.equal(analyses[0].name, null, "the school supplies the display name");
  const [{ legacy }] = await asSystem(q => q("SELECT to_regclass('platform.facilities_members') IS NOT NULL AS legacy"));
  if (legacy) {
    assert.deepEqual(await asSystem(q => q("SELECT 1 FROM facilities_members WHERE project_id=$1", [id])), [],
      "school roles supply access without copying members");
    await assert.rejects(asUser(tl.id, q => q("SELECT 1 FROM facilities_members")), /permission denied/i);
  }
  assert.equal(analyses[0].fg_search_school_id, fgId);
  assert.equal(analyses[0].fg_window_id, active.window!.id);
  assert.equal((await projects.schoolWorkspace(tl.id, school)).project?.id, id);
  const current = () => projects.getProject(tl.id, id);
  const shared = () => getSharedSearch(tl.id, id);
  const preview = async (change: object) => previewSearch(tl.id, id,
    { expectedVersion: (await current()).version, windowId: active.window?.id ?? null, ...change });
  const confirm = (token: string) => confirmSearch(tl.id, id, { token, confirmed: true }, "web");
  const stored = async () => (await records()).find(row => row.id === id)!;
  const onlyReferences = async () => {
    const row = await stored();
    const events = await asSystem(q => q("SELECT action, detail FROM facilities_events WHERE project_id=$1", [id]));
    assert.ok(row.state.spaces.every((s: object) => !("address" in s) && !("link" in s)));
    assert.ok(!("roles" in row.state.prework1) && !("facilitiesContact" in row.state.prework1));
    assert.ok(!("schoolName" in row.state.prework1) && !("children" in row.state.school));
    assert.ok(!("planning" in row.state) && !("zoningRefs" in row.state));
    assert.doesNotMatch(JSON.stringify([row, events]), /Oak Hall|Oak Road|Birch Hall|Elm Street|Staff-only notes|Private trial/);
  };
  await onlyReferences();
  for (const who of [member, staff]) {
    await denied(projects.getProject(who.id, id));
    await denied(getSharedSearch(who.id, id));
  }
  await asSystem(q => q(`INSERT INTO mywildflower.taggings (tag_id,taggable_type,taggable_id,context)
    SELECT 1,'SchoolRelationship',id,'roles' FROM mywildflower.school_relationships WHERE school_id=8677 AND person_id=7004`));
  const pairStart = calls.length;
  const partner = await projects.startSchoolSearch(member.id, school);
  assert.equal(partner.id, id, "two Teacher Leaders use one analysis without inviting each other");
  assert.equal((await getSharedSearch(member.id, id)).canEdit, true);
  const pairEnd = calls.length;
  assert.ok(pairEnd > pairStart);
  await asSystem(q => q(`DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id IN
    (SELECT id FROM mywildflower.school_relationships WHERE school_id=8677 AND person_id=7004)`));
  await denied(projects.getProject(member.id, id));
  await denied(projects.linkSchool(tl.id, id, school, first.version, "web"));
  await denied(projects.updateProject(tl.id, id, [{ path: "spaces.0.address", value: "Private trial" }], first.version, "web"));
  for (const path of ["spaces.0.address", "spaces.0.link", "spaces.0.status", "school.children", "prework1.roles", "planning", "zoningRefs"]) {
    await assert.rejects(asUser(tl.id, q => q(`UPDATE facilities_projects SET state=jsonb_set(state,
      $2::text[],to_jsonb('Private trial'::text)) WHERE id=$1`, [id, path.split(".")])),
      /Field Guide|Planning and Staff|permission denied/i, `database must reject a copy of ${path}`);
  }
  assert.equal((await stored()).version, first.version);
  console.log("ok one Field Guide window, one analysis, no local address creation or relinking");

  const lead = { action: "add", name: "Oak Hall", street: "25 Oak Road", sqft: 1500, monthlyRent: 2250 };
  const add = await preview(lead);
  assert.match(add.description, /Pine/);
  assert.match(add.description, /1,500 sq ft.*2,250 per month/);
  await denied(confirmSearch(tl.id, id, { token: add.token, confirmed: false }, "web"));
  await denied(confirmSearch(member.id, id, { token: add.token, confirmed: true }, "claude"));
  assert.equal((await stored()).version, first.version);
  assert.equal(posts.length, 1);
  const result = await confirm(add.token);
  assert.deepEqual(posts.map(p => p.body.action), ["open", "add"]);
  assert.equal(active.candidates.length, 1);
  const oak = active.candidates[0];
  const view = await shared();
  assert.deepEqual(await call("", { project_id: id }), view);
  assert.doesNotMatch(JSON.stringify(view), /Staff-only notes|Private comment/);
  assert.equal(view.linkedWindowId, active.window!.id);
  assert.deepEqual(view.window?.geographies, ["North"]);
  assert.equal(view.links[result.propertyId!], oak.id);
  const saved = await current(), oakIndex = propertyIndex(saved.state, result.propertyId!);
  assert.equal(saved.state.spaces[oakIndex].address, oak.name);
  assert.equal(saved.state.spaces[oakIndex].sqft, 1500);
  assert.equal(saved.state.spaces[oakIndex].askingRent, 18);
  assert.equal((await stored()).fg_site_links[result.propertyId!], oak.id);
  await onlyReferences();
  await denied(confirm(add.token), 409);
  assert.equal(posts.length, 2, "replaying a confirmation cannot send a second write");
  await denied(projects.updateProject(tl.id, id, [{ path: `spaces.${oakIndex}.address`, value: "Private trial" }], saved.version, "web"));
  await assert.rejects(asUser(tl.id, q => q("UPDATE facilities_projects SET fg_site_links='{}' WHERE id=$1", [id])),
    /cannot change|permission denied|Field Guide/i);
  assert.equal((await stored()).version, saved.version);
  await denied(preview({ action: "add", name: "  Oak   Hall  " }), 409);
  await denied(preview({ ...lead, name: "Unlinked", propertyId: result.propertyId }), 400);
  console.log("ok names and addresses come from Field Guide, private estimates stay in MyWildflower");

  const staffSite = candidate("Birch Hall");
  active.candidates.unshift(staffSite);
  const ref = (c: SearchCandidate) => ({ candidateId: c.id, revision: c.revision });
  const observed = await current();
  assert.equal(observed.state.spaces[oakIndex].address, oak.name, "a reordered list keeps its comparison identities");
  const staffIndex = observed.state.spaces.findIndex(s => s.address === staffSite.name);
  assert.ok(staffIndex >= 0, "staff additions appear without import");
  const staffKey = propertyId(observed.state, staffIndex);
  assert.equal((await shared()).links[staffKey], staffSite.id);
  assert.equal(observed.version, saved.version + 1, "reserve the ID once to reject stale edits from other tabs");
  assert.equal((await current()).version, observed.version, "reading the same set of IDs leaves the analysis alone");
  await denied(projects.updateProject(tl.id, id, [{ path: `spaces.${staffIndex}.visitNotes`, value: "Wrong space" }], saved.version, "web"), 409);
  await denied(preview({ action: "link", ...ref(staffSite), propertyId: result.propertyId }), 400);
  const pending = await preview({ ...lead, name: "Willow Hall", street: "8 Willow Way" });
  await projects.updateProject(tl.id, id, [{ path: `spaces.${staffIndex}.visitNotes`, value: "Private comment" }], observed.version, "web");
  await denied(confirm(pending.token), 409);
  staffSite.name = "Birch Hall Annex";
  staffSite.revision = "2031-03-01T10:00:00.000Z";
  const another = candidate("Elm Street");
  active.candidates.unshift(another);
  const revised = await current();
  assert.equal(revised.state.spaces[staffIndex].address, staffSite.name);
  assert.equal(revised.state.spaces[staffIndex].visitNotes, "Private comment");
  assert.equal((await stored()).fg_site_links[staffKey], staffSite.id);
  // Withdraw a listing and add a different candidate with the same name.
  const replacement = candidate(staffSite.name);
  active.candidates = [replacement, oak, another];
  const changed = await current();
  const replacementIndex = changed.state.spaces.findIndex(s => s.address === replacement.name);
  assert.ok(replacementIndex >= 0 && replacementIndex !== staffIndex);
  assert.ok(!changed.state.spaces[staffIndex].address, "a withdrawn lead is no longer a visible listing");
  assert.ok(!changed.state.spaces[replacementIndex].visitNotes, "a matching name cannot inherit notes");
  assert.equal((await stored()).fg_site_links[staffKey], staffSite.id);
  await denied(projects.updateProject(tl.id, id, [{ path: `spaces.${staffIndex}.visitNotes`, value: "Wrong space" }], changed.version, "web"));
  active.candidates = [oak, another, staffSite];
  const restored = await current();
  assert.equal(restored.state.spaces[staffIndex].address, staffSite.name);
  assert.equal(restored.state.spaces[staffIndex].visitNotes, "Private comment");
  assert.equal((await current()).version, restored.version);
  assert.equal(posts.length, 2, "staff additions, corrections and private edits never create a second listing");
  await onlyReferences();
  console.log("ok staff updates appear on read and private notes follow the Field Guide candidate ID");

  const edit = { action: "edit", name: "Oak Hall East", status: "In talks", street: "25 Oak Road" };
  const stale = await preview({ ...edit, ...ref(oak) });
  oak.revision = "2031-04-01T00:00:00.000Z";
  await denied(confirm(stale.token), 409);
  assert.equal((await current()).state.spaces[oakIndex].address, "Oak Hall");
  const change = await call("_preview", { project_id: id, change: { ...edit, ...ref(oak),
    expectedVersion: (await current()).version, windowId: active.window!.id } });
  await call("_confirm", { project_id: id, token: change.token, confirmed: true });
  assert.equal(oak.status, "In talks");
  assert.equal((await current()).state.spaces[oakIndex].address, edit.name);
  assert.equal(oak.selectedLocationId, null);
  await denied(preview({ ...edit, ...ref(oak), status: "Selected" }), 400);
  await denied(preview({ action: "select", ...ref(another) }));
  const select = await preview({ action: "select", ...ref(oak) });
  assert.equal(oak.selectedLocationId, null, "previewing selection never creates a planned location");
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date='2020-01-01' WHERE school_id=8677 AND person_id=7001"));
  assert.deepEqual(await asUser(tl.id, q => q("SELECT id FROM facilities_projects WHERE id=$1", [id])), [],
    "creating the analysis does not preserve access after a role ends");
  await denied(confirm(select.token), 403, 404);
  assert.equal(oak.selectedLocationId, null, "authority is rechecked when confirming");
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date=NULL WHERE school_id=8677 AND person_id=7001"));
  await confirm((await preview({ action: "select", ...ref(oak) })).token);
  assert.ok(oak.selectedLocationId);
  assert.equal(posts.filter(p => p.body.action === "select").length, 1);
  assert.equal((await current()).state.spaces[oakIndex].askingRent, 18);
  console.log("ok stale revisions are refused, and only explicit selection creates a planned site");

  await onlyReferences();
  const local = await stored();
  const privateEdit = () => projects.updateProject(tl.id, id, [
    { path: `spaces.${oakIndex}.visitNotes`, value: "Offline change" },
  ], local.version, "web");
  offline = true;
  await denied(shared(), 503);
  await denied(privateEdit(), 503);
  assert.deepEqual(await stored(), local, "outages cannot write or change a private comparison");
  offline = false;
  const count = posts.length;
  active.window = newWindow(2);
  active.candidates = [candidate("Oak Hall East")];
  await denied(privateEdit());
  await denied(preview({ action: "add", name: "New search" }));
  assert.equal((await projects.schoolWorkspace(tl.id, school)).project, null);
  const nextReview = await startTool({});
  assert.ok(nextReview.confirmation_key);
  const opened = await startTool({ confirmation_key: nextReview.confirmation_key });
  assert.equal(opened.step, "sent");
  const fresh = await start();
  assert.notEqual(fresh.id, id);
  assert.equal((await projects.schoolWorkspace(tl.id, school)).project?.id, fresh.id);
  assert.equal((await getSharedSearch(tl.id, fresh.id)).linkedWindowId, active.window.id);
  assert.equal((await records()).length, 2);
  assert.equal(fresh.state.spaces.find(s => s.address === "Oak Hall East")?.askingRent, null,
    "a later search cannot inherit private costs by matching names");
  assert.equal(posts.length, count, "a new active window needs no remote write to start its analysis");
  assert.ok(calls.every((call, i) => call.actor === (i >= pairStart && i < pairEnd ? member.email : tl.email) &&
    call.url === `https://field-guide.replit.dev/api/integrations/mywildflower/v1/schools/${fgId}/facilities`));
  assert.ok(posts.every(p => p.key && p.key.length <= 200));
  assert.doesNotMatch(JSON.stringify(posts), /Private trial|Private comment|Staff-only notes|sqft|Rent|:2250|:1500|expectedVersion|propertyId/);
  console.log("ok private comparisons survive outages and retired search windows");
} finally {
  setFieldGuideFetch(null);
  await mcp.close();
  await cleanup();
}
process.exit(0);
