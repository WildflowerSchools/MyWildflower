// No database. Run with node --import tsx server/platform/tests/facilities-storage.test.ts.
import assert from "node:assert/strict";
import { applyChanges, normalizeState } from "@shared/facilities/changes";
import { blankState, MAX_SPACES } from "@shared/facilities/model";
import { emptyPlanning, isPlanningField, withPlanning } from "@shared/facilities/planning";
import { answerPath, priorityResult, priorityRows, revisePriorities } from "@shared/facilities/priorities";
import { propertyView, scopeChanges } from "@shared/facilities/property";
import { storedAnalysis } from "../facilities/storedAnalysis";

const blank = storedAnalysis(blankState());
assert.equal(blank.spaces.length, MAX_SPACES);
assert.ok(blank.spaces.every(space => !Object.keys(space).length));
assert.ok(!("facilitiesContact" in blank.prework1));
assert.deepEqual(normalizeState(blank), normalizeState(blankState()), "defaults return only on read");

const plan = { ...emptyPlanning("pine", "School display name"), cityState: "School location", children: [7, 12, 15, 16, 16] };
let state = withPlanning(blankState(), plan);
state.spaces[0].address = "First building";
state.spaces[1].address = "Second building";
state.spaces[0].link = "https://example.org/first-building";
state.prework1.roles[0].who = "Staff assignment";
state.prework1.facilitiesContact = "support@example.org";
state.prework1.team[0].contact = "broker@example.org";
state.prework2.jurisdiction = "Town, ST";
state.spaces[1].visitNotes = "Check the ramp";
state = applyChanges(state, [revisePriorities(state, { must: "Vegetable garden", wish: "" })]);
state = applyChanges(state, [
  { path: answerPath(state, 1, priorityRows(state)[0]), value: "Yes" },
  ...scopeChanges(state, 0, { path: "afford.counter.rent", value: 18 }),
  ...scopeChanges(state, 1, { path: "afford.counter.rent", value: 25 }),
]);
state.ai.filled = { "spaces/0/address": "First building", "spaces/0/link": "Listing URL",
  "spaces/0/status": "First building",
  "spaces/0/sqft": 'the listing at first-building.example.org, read by AI: "First building"',
  "spaces/1/askingRent": 'the listing text you pasted, read by AI: "Second building"',
  "prework1/roles/0/who": "Staff assignment", "school/children/0": "School plan", "spaces/1/sqft": "Measurement" };
state.ai.confirmed = { "spaces/0/link": "Earlier confirmation", "spaces/1/sqft": "Checked" };
const view = { ...state, zoningRefs: { "space-0-0": "Zoning lookup" } };
Object.assign(view.spaces[0], { name: "First building", street: "Main Street", status: "Considering" });
const before = structuredClone(view);
const raw = storedAnalysis(view);
assert.deepEqual(view, before, "serializing must leave the displayed calculation untouched");
assert.ok(!("planning" in raw) && !("zoningRefs" in raw) && !("roles" in raw.prework1));
assert.ok(raw.spaces.every(space => !("address" in space) && !("link" in space) && !("status" in space)));
assert.ok(raw.properties && !("retired" in raw.properties));
for (const group of ["prework1", "school"] as const) {
  assert.ok(Object.keys(raw[group]).every(key => !isPlanningField(group + "." + key)));
}
assert.doesNotMatch(JSON.stringify(raw), /School display name|School location|First building|Second building|first-building|Main Street|Staff assignment|Zoning lookup/);
assert.deepEqual(raw.ai, { filled: { "spaces/1/sqft": "Measurement", "spaces/0/sqft": "Listing page, read by AI",
  "spaces/1/askingRent": "Pasted listing, read by AI" }, confirmed: { "spaces/1/sqft": "Checked" } });

const restored = normalizeState(JSON.parse(JSON.stringify(raw)));
assert.equal(restored.prework1.facilitiesContact, "support@example.org");
assert.equal(restored.prework1.team[0].contact, "broker@example.org");
assert.equal(restored.prework2.jurisdiction, "Town, ST");
assert.equal(restored.spaces[1].visitNotes, "Check the ramp");
assert.equal(priorityResult(restored, 1, priorityRows(restored)[0]), "Yes");
assert.equal(propertyView(restored, 0).afford.counter.rent, 18);
assert.equal(propertyView(restored, 1).afford.counter.rent, 25);
assert.deepEqual(storedAnalysis(restored), raw, "the next save is stable after hydration");
console.log("ok only private Facilities analysis survives storage and defaults return on read");
