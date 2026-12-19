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
  await q("DELETE FROM facilities_projects WHERE name=$1", [name]);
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
  if (body.action === "add" && body.windowId === null && !active.window) active.window = newWindow(1);
  else if (!active.window || body.windowId !== active.window.id) return Response.json({ error: "Search changed" }, { status: 409 });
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
  const { id } = await projects.createProject(tl.id, { name, schoolKey: school }, "web");
  const current = () => projects.getProject(tl.id, id);
  const shared = () => getSharedSearch(tl.id, id);
  const preview = async (change: object) => previewSearch(tl.id, id,
    { expectedVersion: (await current()).version, windowId: active.window?.id ?? null, ...change });
  const confirm = (token: string) => confirmSearch(tl.id, id, { token, confirmed: true }, "web");
  for (const who of [member, staff]) {
    await projects.addMember(tl.id, id, who.email, "editor", "web");
    await denied(getSharedSearch(who.id, id));
    await denied(previewSearch(who.id, id, { action: "open", windowId: null, expectedVersion: (await current()).version }));
  }
  for (const sample of [true, false]) {
    const local = await projects.createProject(tl.id, { name, sample }, "web");
    await denied(getSharedSearch(tl.id, local.id));
  }
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id=$1 WHERE id=8678", [fgId]));
  await denied(shared());
  await asSystem(q => q("UPDATE mywildflower.schools SET fg_school_id=$1 WHERE id=8678", [otherId]));
  process.env.FIELD_GUIDE_API_URL = "https://outside-development.invalid";
  await denied(shared(), 503);
  process.env.FIELD_GUIDE_API_URL = "https://field-guide.replit.dev";
  assert.equal(calls.length, 0, "no remote requests for unverified school, role or project");
  assert.equal((await getSchoolSearch(tl.id, school)).window, null);
  assert.equal((await call("", { school_key: school })).window, null);
  assert.equal((await shared()).window, null);
  console.log("ok project access, same name and leadership elsewhere do not grant shared search access");

  const before = await current();
  const lead = { action: "add", name: "Oak Hall", street: "25 Oak Road", sqft: 1500, monthlyRent: 2250 };
  const first = await preview(lead);
  assert.match(first.description, /Pine/);
  assert.match(first.description, /1,500 sq ft.*2,250 per month/);
  assert.doesNotMatch(first.description, /Private comment/);
  await denied(confirmSearch(tl.id, id, { token: first.token, confirmed: false }, "web"));
  await denied(confirmSearch(member.id, id, { token: first.token, confirmed: true }, "claude"));
  assert.equal((await current()).version, before.version);
  await projects.updateProject(tl.id, id, [{ path: "spaces.0.address", value: "Private trial" },
    { path: "spaces.0.visitNotes", value: "Private comment" }], before.version, "web");
  await denied(confirm(first.token), 409);
  assert.equal(posts.length, 0, "read, preview, wrong person, missing consent, and old version leave Field Guide untouched");
  const add = await preview(lead);
  const result = await confirm(add.token);
  assert.deepEqual(posts.map(p => p.body.action), ["add"], "opening and adding are one atomic action");
  assert.equal(active.candidates.length, 1);
  const oak = active.candidates[0];
  const view = await shared();
  assert.deepEqual(await call("", { project_id: id }), view);
  assert.doesNotMatch(JSON.stringify(view), /Staff-only notes|Private comment/);
  assert.equal(view.linkedWindowId, active.window!.id);
  assert.deepEqual(view.window?.geographies, ["North"]);
  assert.equal(view.links[result.propertyId!], oak.id);
  const saved = await current(), oakIndex = propertyIndex(saved.state, result.propertyId!);
  assert.equal(saved.state.spaces[oakIndex].sqft, 1500);
  assert.equal(saved.state.spaces[oakIndex].askingRent, 18);
  assert.equal(saved.state.spaces[0].visitNotes, "Private comment");
  await denied(confirm(add.token), 409);
  assert.equal(posts.length, 1, "replaying a confirmation cannot send a second write");
  await denied(projects.updateProject(tl.id, id, [{ path: `spaces.${oakIndex}.address`, value: "" }], saved.version, "web"), 409);
  await assert.rejects(asUser(tl.id, q => q("UPDATE facilities_projects SET fg_site_links='{}' WHERE id=$1", [id])),
    /cannot change|permission denied/i);
  assert.equal((await current()).version, saved.version);
  await denied(preview({ action: "add", name: "  Oak   Hall  " }), 409);
  console.log("ok first lead opens one window, shares only basic data, and retains private costs");

  const staffSite = candidate("Birch Hall");
  active.candidates.push(staffSite);
  const ref = (c: SearchCandidate) => ({ candidateId: c.id, revision: c.revision });
  assert.equal((await shared()).candidates.length, 2);
  const attach = await preview({ action: "link", ...ref(staffSite), propertyId: propertyId(saved.state, 0) });
  await confirm(attach.token);
  const linked = await current();
  assert.equal(linked.state.spaces[0].address, staffSite.name);
  assert.equal(linked.state.spaces[0].visitNotes, "Private comment");
  assert.equal((await shared()).links[propertyId(linked.state, 0)], staffSite.id);
  staffSite.name = "Birch Hall Annex";
  staffSite.revision = "2031-03-01T10:00:00.000Z";
  assert.equal((await shared()).candidates.find(c => c.id === staffSite.id)?.name, staffSite.name);
  await confirm((await preview({ action: "link", ...ref(staffSite), propertyId: propertyId(linked.state, 0) })).token);
  assert.equal((await current()).state.spaces[0].address, staffSite.name);
  assert.equal((await current()).state.spaces[0].visitNotes, "Private comment");
  const another = candidate("Elm Street");
  active.candidates.push(another);
  const imported = await confirm((await preview({ action: "link", ...ref(another) })).token);
  assert.equal((await shared()).links[imported.propertyId!], another.id);
  assert.equal(posts.length, 1, "connecting and importing existing leads never creates another candidate");
  console.log("ok staff-added leads can be connected to an existing comparison or imported");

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
  await denied(confirm(select.token), 403);
  assert.equal(oak.selectedLocationId, null, "authority is rechecked when confirming");
  await asSystem(q => q("UPDATE mywildflower.school_relationships SET end_date=NULL WHERE school_id=8677 AND person_id=7001"));
  await confirm((await preview({ action: "select", ...ref(oak) })).token);
  assert.ok(oak.selectedLocationId);
  assert.equal(posts.filter(p => p.body.action === "select").length, 1);
  assert.equal((await current()).state.spaces[oakIndex].askingRent, 18);
  console.log("ok stale revisions are refused, and only explicit selection creates a planned site");

  const local = await current();
  offline = true;
  await denied(shared(), 503);
  assert.deepEqual((await current()).state, local.state);
  offline = false;
  const count = posts.length;
  active.window = newWindow(2);
  active.candidates = [];
  await denied(preview({ action: "add", name: "New search" }));
  assert.equal(posts.length, count, "an old project cannot post its comparisons into a later search");
  assert.equal((await shared()).canEdit, false);
  const fresh = await projects.createProject(tl.id, { name, schoolKey: school }, "web");
  active.window = null;
  const opening = () => previewSearch(tl.id, fresh.id, { expectedVersion: fresh.version, windowId: null, action: "open" });
  const reviews = await Promise.all([opening(), opening()]);
  const attempts = await Promise.allSettled(reviews.map(review =>
    confirmSearch(tl.id, fresh.id, { token: review.token, confirmed: true }, "web")));
  assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
  assert.ok(attempts.some(r => r.status === "rejected" && r.reason.status === 409));
  assert.equal(posts.length, count + 1, "two tabs opening a search make one request");
  assert.equal(posts.at(-1)?.body.action, "open");
  const opened = await getSharedSearch(tl.id, fresh.id);
  assert.ok(opened.window && opened.window.id === opened.linkedWindowId);
  assert.equal(opened.candidates.length, 0);
  assert.ok(calls.every(call => call.actor === tl.email &&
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
