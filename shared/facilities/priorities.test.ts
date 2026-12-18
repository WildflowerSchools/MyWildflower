// Run with node --import tsx shared/facilities/priorities.test.ts
import assert from "node:assert/strict";
import { applyChanges, ChangeError, normalizeState, removeRow, type Change } from "./changes";
import { computeAll } from "./calc";
import { blankState, MAX_SPACES, sampleState, type FacilitiesState } from "./model";
import { propertyId, propertyView } from "./property";
import {
  answerPath, brokerSuggestion, detailPath, mustHaveResult, priorityConcerns, priorityFit,
  priorityResult, priorityReview, priorityRows, prioritySummary, priorityText, revisePriorities, walkIndex,
} from "./priorities";

const saved = (s: FacilitiesState, ...changes: Change[]) => normalizeState(JSON.parse(JSON.stringify(applyChanges(s, changes))));
const edit = (s: FacilitiesState, must: string, wish = "") => saved(s, revisePriorities(s, { must, wish }));
const observation = (s: FacilitiesState, site: number, n: number, value: string) =>
  ({ path: answerPath(s, site, priorityRows(s)[n]), value });

{
  const s = blankState();
  assert.equal(prioritySummary(s), "What matters for your school?");
  assert.equal(priorityFit(s, 0), "No must-haves set");
  const old = sampleState();
  const migrated = normalizeState(old);
  assert.deepEqual(migrated.prework2.requirements, old.prework2.requirements);
  assert.equal(migrated.prework2.requirements.length, 11);
  assert.equal(mustHaveResult(migrated, 0), "Yes");
  assert.equal(priorityResult(migrated, 0, priorityRows(migrated)[0]), "To check", "no invented answers from old assessment");
  const revised = edit(migrated, "Space for a freezer\nEntry and cubbies");
  assert.equal(mustHaveResult(revised, 0), "", "a legacy overall Yes does not answer a new question");
  assert.equal(revised.spaces[0].mustHaves, "Yes", "old overall judgment remains available");
  assert.deepEqual(revised.prework2.requirements[1], old.prework2.requirements[0]);
  assert.equal(revised.priorities!.history.find(q => q.name === "Office or staff space")?.sqft, 100);
}

{
  let s = blankState();
  s.spaces[0].address = "First building";
  s.spaces[1].address = "Second building";
  const otherDraft = edit(s, "Room for parents");
  assert.throws(() => saved(edit(s, "Room for staff"), observation(otherDraft, 0, 0, "Yes")), ChangeError, "concurrent questions cannot inherit one another’s answers");
  const original = revisePriorities(s, { must: "  Bicycle storage\r\n\nSafe drop-off and pick-up", wish: "Natural light" });
  s = saved(s, original);
  assert.equal(prioritySummary(s), "2 must-haves · 1 on the wish list");
  const bike = priorityRows(s)[0];
  s = saved(s, observation(s, 0, 0, "No"), observation(s, 1, 0, "Yes"), observation(s, 0, 1, "Partly"),
    observation(s, 0, 2, "Yes"), { path: detailPath(bike, "sqft"), value: 35 }, { path: detailPath(bike, "notes"), value: "Private note" });
  assert.equal(s.spaces[0].checks[0], "Partly");
  assert.equal(s.spaces[0].checks[4], "Good");
  assert.equal(walkIndex("Light in the art room"), -1);
  assert.equal(priorityFit(s, 0), "1 unmet must-have");
  assert.equal(mustHaveResult(s, 0), "No", "wishes cannot offset unmet requirements");
  assert.deepEqual(priorityConcerns(s, 0), ["Bicycle storage · No", "Safe drop-off and pick-up · Partly"]);
  assert.match(priorityReview(s, 0), /Wish list · Natural light \(Yes\)/);
  const oldChange = observation(s, 1, 0, "No");
  s = edit(s, "Safe drop-off and pick-up", "Natural light\nBicycle storage");
  assert.equal(priorityRows(s)[2].id, bike.id);
  assert.equal(priorityRows(s)[2].sqft, 35);
  assert.equal(priorityRows(s)[2].notes, "Private note");
  assert.equal(priorityResult(s, 1, priorityRows(s)[2]), "Yes", "reordering and tier change preserve answers");
  assert.equal(mustHaveResult(s, 0), "Partly");
  s = edit(s, "Bicycle storage for 15 bikes", "Natural light");
  assert.notEqual(priorityRows(s)[0].id, bike.id);
  assert.equal(priorityResult(s, 0, priorityRows(s)[0]), "To check");
  assert.equal(priorityResult(s, 1, priorityRows(s)[0]), "To check");
  const earlier = s.priorities!.history.find(q => q.name === "Bicycle storage")!;
  assert.equal(earlier.observations[propertyId(s, 0)], "No");
  assert.equal(earlier.observations[propertyId(s, 1)], "Yes");
  assert.equal(earlier.notes, "Private note");
  assert.equal(earlier.sqft, 35);
  assert.equal(s.priorities!.history.find(q => q.name === "Safe drop-off and pick-up")?.observations[propertyId(s, 0)], "Partly");
  assert.throws(() => saved(s, oldChange), ChangeError, "stale answer after replacement");
  assert.throws(() => saved(s, original), ChangeError, "stale list");
  const current = observation(s, 1, 0, "Yes");
  s = saved(s, current, { path: "spaces.1.address", value: "" }, { path: "spaces.1.address", value: "Third building" });
  assert.equal(priorityResult(s, 1, priorityRows(s)[0]), "To check", "slot reuse cannot carry old evidence");
  assert.throws(() => saved(s, current), ChangeError);
}

{
  const s = sampleState();
  s.ai.filled["prework2/requirements/1/sqft"] = "Room schedule";
  const reordered = edit(s, "Office or staff space\nEntry and cubbies");
  assert.equal(reordered.ai.filled["prework2/requirements/0/sqft"], "Room schedule");
  assert.equal(reordered.ai.filled["prework2/requirements/1/sqft"], undefined);
  let updated = saved(reordered, observation(reordered, 0, 0, "Yes"));
  updated = saved(updated, { path: "prework2.requirements.0.name", value: "Meeting room" });
  assert.equal(priorityResult(updated, 0, priorityRows(updated)[0]), "To check");
  assert.equal(updated.priorities!.history.at(-1)?.name, "Office or staff space");
  updated = saved(updated, { path: "prework2.requirements.2", value: { name: "Garden", kind: "Nice to have", sqft: 0 } });
  assert.equal(priorityText(updated).wish, "Garden");
  updated = saved(updated, observation(updated, 0, 2, "No"));
  updated = normalizeState(removeRow(updated, "prework2.requirements", 2));
  assert.equal(updated.priorities!.history.at(-1)?.observations[propertyId(s, 0)], "No");
  assert.equal(updated.priorities!.history.at(-1)?.sqft, 0);
}

{
  const s = edit(sampleState(), "Private office", "Near a park");
  s.prework2.requirements[0].notes = "Confidential";
  s.prework1.roles[0].who = "Private assignment";
  s.spaces[0].visitNotes = "Private visit";
  const off = { must: false, wish: false, rent: false };
  assert.doesNotMatch(brokerSuggestion(s, off, 2800), /Private office|Near a park|2,800/);
  const mustOnly = brokerSuggestion(s, { ...off, must: true }, 2800);
  assert.match(mustOnly, /Private office/);
  assert.doesNotMatch(mustOnly, /Near a park|Confidential|assignment|Private visit|2,800|17000/);
  const wishOnly = brokerSuggestion(s, { ...off, wish: true }, 2800);
  assert.match(wishOnly, /Near a park/);
  assert.doesNotMatch(wishOnly, /Private office|2,800/);
  assert.match(brokerSuggestion(s, { ...off, rent: true }, 2800), /\$2,800 per month/);
  for (const invalid of [
    observation(s, 0, 0, "Approved"), observation(s, 2, 0, "Yes"),
    { path: detailPath(priorityRows(s)[0], "sqft"), value: -1 },
    { path: "priorities.history.0.name", value: "replacement" },
    { path: "prework2.requirements.0.id", value: "p0-7" },
    { path: "prework2.requirements.0.kind", value: "unrecognized" },
    revisePriorities(s, { must: "Garden", wish: " garden " }),
    revisePriorities(s, { must: "a".repeat(5001), wish: "" }),
    revisePriorities(s, { must: Array.from({ length: 41 }, (_, i) => String(i)).join("\n"), wish: "" }),
  ]) assert.throws(() => saved(s, invalid), ChangeError, invalid.path);
}
{
  const old = sampleState();
  old.spaces = old.spaces.slice(0, 7);
  old.properties = { generations: [1, 2, 0, 0, 0, 0, 0], deals: {}, retired: {} };
  let s = normalizeState(old);
  assert.equal(MAX_SPACES, 20);
  assert.equal(s.spaces.length, MAX_SPACES);
  assert.deepEqual(s.spaces.slice(0, 7), old.spaces);
  assert.equal(propertyId(s, 1), "space-1-2");
  assert.equal(propertyId(s, 7), "space-7-0");
  assert.equal(s.properties?.generations.length, MAX_SPACES);
  for (let i = 7; i < MAX_SPACES; i++) {
    s = saved(s, { path: `spaces.${i}.address`, value: `Building ${i + 1}` },
      { path: "afford.selected", value: i + 1 },
      { path: "afford.counter.sqft", value: 1000 + i }, observation(s, i, 0, i === 7 ? "No" : "Yes"));
  }
  assert.equal(priorityResult(s, 7, priorityRows(s)[0]), "No");
  assert.equal(priorityResult(s, 19, priorityRows(s)[0]), "Yes");
  assert.equal(propertyView(s, 7).afford.counter.sqft, 1007);
  assert.equal(s.afford.counter.sqft, 1019);
  const computed = computeAll(s);
  assert.equal(computed.spaces.length, MAX_SPACES);
  assert.equal(computed.lease.selectedIndex, 19);
  assert.throws(() => saved(s, { path: "afford.selected", value: 21 }), ChangeError);
  assert.throws(() => saved(s, { path: "spaces.20.address", value: "Extra" }), ChangeError);
  assert.throws(() => normalizeState({ ...s, spaces: [...s.spaces, s.spaces[0]] }), ChangeError);
}
console.log("Facilities priorities, visit evidence and broker draft tests passed");
