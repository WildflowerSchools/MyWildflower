// Run with node --import tsx shared/facilities/steps.test.ts
import assert from "node:assert/strict";
import { CONTENT } from "./content";
import { STEPS, stepLabel, stepNumber, tab, Tab, tabRange, tabs, Tabs } from "./steps";

// Old project links and saved questions still address the same workflow.
assert.deepEqual(STEPS.map(s => s.key), ["start", "prework1", "prework2", "school", "search", "visit", "reno", "afford", "loi", "lease", "after"]);
for (const s of STEPS) {
  assert.equal(stepNumber(s.key), null);
  assert.equal(stepLabel(s.key), s.name);
  assert.doesNotMatch(s.label, /^\d+\./);
}
assert.equal(stepLabel("start"), "Getting started");
assert.equal(stepLabel("prework2"), "Before you visit");
assert.equal(tab("afford"), "Costs and terms");
assert.equal(Tab("loi"), "Offer letter and negotiation");
assert.equal(tabs("visit", "reno"), "Visit checklist and Renovations");
assert.equal(Tabs("lease", "after"), "Lease review and After signing");
assert.equal(tabs("prework2", "visit"), "Before you visit and Visit checklist");
assert.equal(tabRange("search", "afford"), "Our search to Costs and terms");

function checkCopy(value: unknown, at: string) {
  if (typeof value === "string") {
    assert.doesNotMatch(value, /\b(tabs?|steps?|prework|row)\s+\d+|yellow cells|tabs in order/i, at);
    assert.doesNotMatch(value, /\b16\s*%|board(?:'s|’s)?\s+approv/i, at);
  } else if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      checkCopy(key, `${at} (key)`);
      checkCopy(v, `${at}.${key}`);
    }
  }
}
checkCopy(CONTENT, "CONTENT");
assert.match(CONTENT.lease.lawyerNote, /board for ratification/);
assert.match(CONTENT.prework1.milestones[4].name, /ratifies/);
assert.match(CONTENT.ourSchool.notes.guideline, /Year 5 base rent.*Year 5 operating expenses at full enrollment/);
assert.match(CONTENT.ourSchool.notes.guideline, /13%.*20%/);
assert.match(CONTENT.ourSchool.notes.guideline, /cash.*expected enrollment/);
assert.equal(CONTENT.lease.items.find(r => r.term === "Rent and yearly increases")?.why, CONTENT.ourSchool.notes.guideline);
assert.equal(CONTENT.search.help["Year 5 base rent share"], CONTENT.ourSchool.notes.guideline);
assert.equal(CONTENT.afford.summaryHelp["Year 5 base rent share"], CONTENT.ourSchool.notes.guideline);
// Field labels are persisted as keys. The historical entry stays readable without promoting it as a target.
assert(CONTENT.after.fields.some(f => f.label === "Total cost of the space, % of revenue this year"));
console.log("Facilities links and guidance checks passed");
