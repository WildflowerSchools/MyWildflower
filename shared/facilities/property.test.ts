// node --import tsx shared/facilities/property.test.ts
import assert from "node:assert/strict";
import { aiConfirm, aiFill, aiMark } from "./aiMarks";
import { applyChanges, normalizeState, removeRow } from "./changes";
import { blankState, sampleState } from "./model";
import { propertyId, propertyIndex, propertyView, scopeChanges } from "./property";

let n = 0;
function check(name: string, test: () => void) { test(); n++; console.log("ok", name); }

check("original calculator selection owns legacy edits and viewing a second address is read only", () => {
  const original = sampleState();
  original.afford.selected = 2;
  original.afford.counter.rent = 57;
  original.reno.funding[0].notes = "Grant for second building";
  original.loi.overrides["Rent starts"] = "After opening";
  original.after.fields["Opening"] = "2028-09-01";
  const s = normalizeState(original), before = structuredClone(s);
  const a = propertyView(s, 0);
  assert.deepEqual(a.lease, blankState().lease);
  assert.deepEqual(a.reno, blankState().reno);
  assert.deepEqual(a.loi, blankState().loi);
  assert.deepEqual(a.after, blankState().after);
  assert.equal(a.afford.counter.rent, null);
  assert.deepEqual(s, before);
  const restored = propertyView(normalizeState(JSON.parse(JSON.stringify(a))), 1);
  assert.deepEqual(restored.lease, original.lease);
  assert.deepEqual(restored.loi, original.loi);
  assert.deepEqual(restored.reno, original.reno);
  assert.deepEqual(restored.after, original.after);
  assert.equal(restored.afford.counter.rent, 57);
});

check("interleaved saves keep each address, lease, quote, funding and task with its owner", () => {
  const s = sampleState();
  const changes = [0, 1].flatMap(i => scopeChanges(s, i, [
    { path: "afford.counter.rent", value: 20 + i },
    { path: "reno.items.0.low", value: 70 + i },
    { path: "reno.funding.0.notes", value: "Source " + i },
    { path: "loi.overrides.Base rent", value: "$" + (20 + i) },
    { path: "lease.items.1.notes", value: "Clause " + i },
    { path: "after.fields.Rent date", value: "2029-09-0" + (i + 1) },
  ]));
  const updated = normalizeState(applyChanges(s, changes));
  assert.equal(updated.afford.selected, 1);
  for (const i of [1, 0]) {
    const view = propertyView(updated, i);
    assert.equal(view.afford.counter.rent, 20 + i);
    assert.equal(view.reno.items[0].low, 70 + i);
    assert.equal(view.reno.funding[0].notes, "Source " + i);
    assert.equal(view.loi.overrides["Base rent"], "$" + (20 + i));
    assert.equal(view.lease.items[1].notes, "Clause " + i);
    assert.equal(view.after.fields["Rent date"], "2029-09-0" + (i + 1));
  }
});

check("legacy selection change restores confirmed AI suggestions only at their own property", () => {
  const s = sampleState();
  const p = "loi.tracker.2.response";
  const a = applyChanges(s, [...aiFill(s, [{ path: p, value: "$21", source: "Counter" }]), aiConfirm(p, true)]);
  const b = normalizeState(applyChanges(a, [{ path: "afford.selected", value: 2 }, { path: p, value: "$28" }]));
  assert.equal(aiMark(b, p), null);
  const a2 = applyChanges(b, [{ path: "afford.selected", value: 1 }]);
  assert.equal(aiMark(a2, p)?.confirmed, true);
  assert.equal(a2.loi.tracker[2].response, "$21");
  assert.equal(propertyView(a2, 1).loi.tracker[2].response, "$28");
});

check("clearing a slot preserves its history, prevents delayed edits and starts the new space clean", () => {
  const s = sampleState();
  const id = propertyId(s, 0);
  const delayed = scopeChanges(s, 0, { path: "after.checklist.0.notes", value: "stale" });
  const renamed = applyChanges(s, scopeChanges(s, 0, { path: "spaces.0.address", value: "Lake St #1" }));
  assert.equal(propertyId(renamed, 0), id);
  const free = normalizeState(applyChanges(renamed, scopeChanges(renamed, 0, { path: "spaces.0.address", value: "" })));
  const next = applyChanges(free, scopeChanges(free, 0, { path: "spaces.0.address", value: "New St" }));
  assert.notEqual(propertyId(next, 0), id);
  assert.equal(propertyIndex(next, id), -1);
  assert.equal(next.properties?.retired[id].address, "Lake St #1");
  assert.deepEqual(next.properties?.deals[id].lease, s.lease);
  assert.deepEqual(next.lease, blankState().lease);
  assert.throws(() => applyChanges(next, delayed), /space or field changed/);
  assert.throws(() => applyChanges(next, [{ path: "property." + propertyId(next, 1) + ".spaces.0.address", value: "oops" }]), /space or field changed/);
});

check("history deletion applies to the right address and keeps the existing projection", () => {
  const s = sampleState();
  const row = { round: 1, term: "Base rent", asked: "20", response: "21", agreed: "", at: "2030-01-01" };
  const updated = applyChanges(s, [0,1].flatMap(i => scopeChanges(s, i, { path: "loi.history.0", value: row })));
  const next = removeRow(normalizeState(updated), "property." + propertyId(updated, 1) + ".loi.history", 0);
  assert.deepEqual(next.loi.history, [row]);
  assert.deepEqual(propertyView(next, 1).loi.history, []);
});
console.log(n, "checks passed");
