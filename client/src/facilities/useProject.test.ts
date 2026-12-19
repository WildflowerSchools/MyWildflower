// No network or database. Run with node --import tsx client/src/facilities/useProject.test.ts
import assert from "node:assert/strict";
import { applyChanges, type Change } from "@shared/facilities/changes";
import { blankState } from "@shared/facilities/model";
import { emptyPlanning } from "@shared/facilities/planning";
import { propertyView, scopeChanges } from "@shared/facilities/property";
import { answerPath, priorityRows, revisePriorities } from "@shared/facilities/priorities";
import { ApiError, type Project } from "./api";
import { ProjectSession } from "./useProject";

const patch = (path: string, value: unknown) => ({ path, value });
const listing = "spaces.0.askingRent";
const address = "spaces.0.address";
function server(id = "first") {
  let stored = { id, role: "owner", linked: false, version: 1, state: blankState() } as Project;
  const requests: Change[][] = [];
  const change = (...edits: Change[]) => {
    stored = { ...stored, version: stored.version + 1, state: applyChanges(stored.state, edits) };
  };
  const client = {
    get: async (key: string) => { assert.equal(id, key); return structuredClone(stored); },
    update: async (key: string, batch: Change[], version: number) => {
      assert.equal(id, key); requests.push(batch);
      if (stored.version !== version) throw new ApiError("New version", 409, {});
      change(...batch);
      return structuredClone(stored);
    },
    removeRow: async () => { throw new Error("Should not be called"); },
  };
  return { client, change, requests, value: () => stored, session: new ProjectSession(id, client) };
}

{
  const { client, requests, session, value } = server();
  const start = client.update;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  client.update = async (...args) => { await gate; return start(...args); };
  await session.reload();
  session.set(patch(listing, 23));
  const first = session.flush();
  session.set(patch(listing, 25));
  const leaving = session.flush();
  assert.equal(first, leaving);
  assert.equal(session.dirty(), true);
  const other = server("second");
  await other.session.reload();
  release();
  assert.ok(await leaving);
  assert.equal(session.dirty(), false);
  assert.equal(requests.length, 2);
  assert.equal(value().state.spaces[0].askingRent, 25);
  assert.equal(session.get().project?.state.spaces[0].askingRent, 25);
  assert.equal(other.value().state.spaces[0].askingRent, null);
}
{
  const { requests, session, change, value } = server();
  await session.reload();
  session.set([patch(listing, 23), patch("spaces.0.sqft", 1500)]);
  change(patch(listing, 30), patch("spaces.0.zoning", "Allowed"));
  assert.equal(await session.flush(), false);
  assert.equal(requests.length, 2);
  assert.equal(value().state.spaces[0].sqft, 1500);
  assert.equal(value().state.spaces[0].askingRent, 30);
  assert.equal(session.get().state?.spaces[0].zoning, "Allowed");
  const [collision] = session.get().conflicts;
  assert.equal(collision.label, "Space 1 · Asking rent per sq ft");
  assert.equal(collision.mine, "23"); assert.equal(collision.theirs, "30");
  assert.equal(await session.flush(), false);
  assert.equal(requests.length, 2);
  session.resolveConflict(collision.path, "mine");
  assert.ok(await session.flush());
  assert.equal(value().state.spaces[0].askingRent, 23);
}
{
  const { client, requests, session, value, change } = server();
  const save = client.update;
  let failed = 0;
  client.update = async () => { ++failed; throw new Error("Offline"); };
  await session.reload();
  session.set(patch(listing, 0));
  assert.equal(await session.flush(), false);
  assert.equal(failed, 1);
  assert.equal(session.get().status, "error");
  assert.equal(session.get().state?.spaces[0].askingRent, 0);
  client.update = save;
  change(patch("spaces.1.sqft", 1111));
  assert.ok(await session.flush());
  assert.equal(requests.length, 2);
  assert.equal(value().state.spaces[0].askingRent, 0);
  assert.equal(value().state.spaces[1].sqft, 1111);
}
{
  const { session, change, value } = server();
  change(patch(address, "10 Maple Lane"));
  await session.reload();
  session.set(patch(listing, 20));
  change(patch(address, ""));
  change(patch(address, "500 Elm Road"));
  assert.equal(await session.flush(), false);
  const [c] = session.get().conflicts;
  assert.equal(c.canKeepMine, false);
  session.resolveConflict(c.path, "mine");
  assert.equal(await session.flush(), false);
  session.resolveConflict(c.path, "theirs");
  assert.ok(await session.flush());
  assert.equal(value().state.spaces[0].askingRent, null);
}
{
  const { session, change, value } = server();
  await session.reload();
  session.set(scopeChanges(session.get().state!, 1, patch("afford.counter.rent", 26)));
  change(patch("afford.counter.rent", 12));
  assert.ok(await session.flush());
  assert.equal(value().state.afford.counter.rent, 12);
  assert.equal(propertyView(value().state, 1).afford.counter.rent, 26);
}
{
  const { session, change, value } = server();
  change(patch(address, "5 Main Street"), revisePriorities(value().state, { must: "Entry ramp", wish: "" }));
  await session.reload();
  const state = session.get().state!;
  const q = priorityRows(state)[0];
  const key = answerPath(state, 0, q);
  session.set(patch(key, "Yes"));
  change(patch(key, "No"));
  assert.equal(await session.flush(), false);
  assert.equal(session.get().conflicts[0].theirs, "No");
  session.resolveConflict(key, "theirs");
  session.set(revisePriorities(value().state, { must: "A yard", wish: "" }));
  change(revisePriorities(value().state, { must: "Front door", wish: "" }));
  assert.equal(await session.flush(), false);
  assert.equal(session.get().conflicts[0].canKeepMine, false);
  assert.equal(value().state.prework2.requirements[0].name, "Front door");
}
{
  const { session, value, requests } = server();
  const p = value();
  p.linked = true;
  p.planning = { ...emptyPlanning("school"), schoolName: "Local school", children: [5, 6, 7, 8, 9] };
  await session.reload();
  session.set(patch("school.children.0", 100));
  assert.equal(session.get().state?.school.children[0], 5);
  session.set(patch(listing, 15));
  p.planning.children[0] = 10;
  assert.ok(await session.flush());
  assert.equal(session.get().state?.school.children[0], 10);
  assert.equal(requests[0].length, 1);
}
{
  // Removing an earlier row cannot retarget a half-written phone number to its successor.
  const { session, value, change } = server();
  await session.reload();
  session.set(patch("prework1.team.1.contact", "555-0100"));
  value().state.prework1.team.shift();
  change(patch(listing, 31));
  assert.equal(await session.flush(), false);
  const [c] = session.get().conflicts;
  assert.equal(c.canKeepMine, false);
  assert.equal(c.mine, "555-0100");
  assert.equal(value().state.prework1.team[1].contact, "");
}
{
  const { session, value, change } = server();
  await session.reload();
  session.set([patch(listing, 23), patch("ai.filled.spaces/0/askingRent", "Listing"), patch("ai.confirmed.spaces/0/askingRent", "")]);
  change(patch(listing, 24));
  assert.equal(await session.flush(), false);
  assert.equal(session.get().conflicts.length, 1);
  session.resolveConflict(session.get().conflicts[0].path, "theirs");
  assert.ok(await session.flush());
  assert.deepEqual(value().state.ai.filled, {});
}
{
  const { session, value, change, client, requests } = server();
  await session.reload();
  session.set(patch(listing, 44));
  // The server committed the edit, but the original acknowledgement was lost.
  const save = client.update;
  client.update = async (...args) => { await save(...args); throw new Error("Disconnected"); };
  assert.equal(await session.flush(), false);
  client.update = save;
  change(patch("spaces.1.sqft", 1570));
  assert.equal(await session.retry(), true);
  assert.equal(value().state.spaces[0].askingRent, 44);
  assert.equal(requests.length, 2, "the already saved change was not replayed");
}
{
  const { session, client, value } = server();
  await session.reload();
  let fetch!: () => void;
  const delay = new Promise<void>(resolve => { fetch = resolve; });
  const read = client.get;
  client.get = async key => { const old = await read(key); await delay; return old; };
  const refresh = session.reload();
  await Promise.resolve();
  session.set(patch(listing, 36));
  await session.flush();
  fetch();
  await refresh;
  assert.equal(value().state.spaces[0].askingRent, 36);
  assert.equal(session.get().state?.spaces[0].askingRent, 36);
  assert.equal(session.get().project?.version, 2);
}
{
  const { session, change, value, requests } = server();
  change(patch(address, "Garden"));
  value().linkedPropertyIds = ["space-0-0"];
  await session.reload();
  session.set(patch(address, "Hill"));
  assert.match(session.get().message ?? "", /Edit listing/);
  session.set(patch(listing, 24));
  assert.ok(await session.flush());
  assert.equal(value().state.spaces[0].address, "Garden");
  assert.equal(value().state.spaces[0].askingRent, 24);
  assert.equal(requests.length, 1);
}
{
  const { session, requests } = server();
  await session.reload();
  session.set(patch(address, "Hill"));
  assert.match(session.get().message ?? "", /Add a space/);
  assert.equal(session.get().state?.spaces[0].address, "");
  assert.ok(await session.flush());
  assert.equal(requests.length, 0, "a new lead must go through the Field Guide confirmation");
}
{
  const { session, requests } = server();
  await session.reload();
  for (const path of ["spaces.0.link", "property.space-0-0.spaces.0.link", "ai.filled.spaces/0/link", "ai.filled.spaces/0/address"]) {
    session.set(patch(path, "https://example.org/listings/12-Elm"));
    assert.ok(await session.flush());
    assert.equal(requests.length, 0, path + " should not be saved");
  }
}
console.log("Facilities project saves: 14 checks passed");
