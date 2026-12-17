// AI-filled values: only empty fields are filled, each is marked, a tick is kept per field, and typing over
// a value makes it the team's. Run: npx tsx shared/facilities/aiMarks.test.ts
import assert from "node:assert/strict";
import { aiConfirm, aiFill, aiMark, unconfirmedAi } from "./aiMarks";
import { applyChanges, normalizeState } from "./changes";
import { sampleState } from "./model";

let s = sampleState();
s = applyChanges(s, [{ path: "spaces.0.ti", value: null }]);
const before = s.spaces[0].sqft;
const fills = [
  { path: "spaces.0.sqft", value: 9999, source: "landlord.pdf, read by AI" },
  { path: "spaces.0.ti", value: 25000, source: "landlord.pdf, read by AI" },
  { path: "after.fields.Rent start date", value: "2027-08-01", source: "the signed lease, read by AI. Check it against the lease" },
];

// Only empty fields, unless the team picked rows to replace.
s = applyChanges(s, aiFill(s, fills));
assert.equal(s.spaces[0].sqft, before, "a filled field is left alone");
assert.equal(s.spaces[0].ti, 25000);
assert.equal(s.after.fields["Rent start date"], "2027-08-01");
assert.equal(aiMark(s, "spaces.0.sqft"), null);
assert.equal(aiMark(s, "spaces.0.ti")?.source, "landlord.pdf, read by AI");
assert.equal(unconfirmedAi(s).length, 2);
const replaced = applyChanges(s, aiFill(s, fills.slice(0, 1), { replace: true }));
assert.equal(replaced.spaces[0].sqft, 9999);

// The tick is kept per field and survives a reload.
s = applyChanges(s, [aiConfirm("spaces.0.ti", true, "2026-12-17T00:00:00Z")]);
assert.equal(aiMark(s, "spaces.0.ti")?.confirmed, true);
assert.equal(unconfirmedAi(s).length, 1);
s = normalizeState(JSON.parse(JSON.stringify(s)));
assert.equal(aiMark(s, "spaces.0.ti")?.confirmedAt, "2026-12-17T00:00:00Z");
s = applyChanges(s, [aiConfirm("spaces.0.ti", false)]);
assert.equal(aiMark(s, "spaces.0.ti")?.confirmed, false);

// Typing over an AI value makes it the team's: the mark goes. Other marks stay.
s = applyChanges(s, [{ path: "spaces.0.ti", value: 20000 }]);
assert.equal(aiMark(s, "spaces.0.ti"), null);
assert.ok(aiMark(s, "after.fields.Rent start date"));

// An old project without marks loads with none.
const old: any = JSON.parse(JSON.stringify(sampleState())); delete old.ai;
assert.deepEqual(normalizeState(old).ai, { filled: {}, confirmed: {} });

console.log("ALL CHECKS PASS");
