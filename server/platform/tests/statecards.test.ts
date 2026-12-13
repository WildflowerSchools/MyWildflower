// The Library's state cards: built from Field Guide's State policy entries (a stand-in here; nothing leaves the machine),
// kept as a last copy, and still shown from that copy when Field Guide is down.
// Run: DATABASE_URL=... npx tsx server/platform/tests/statecards.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import { getCard, parseChecklist } from "../statecards/service";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform();
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
await asSystem((q) => q("DELETE FROM state_facts_cache"));

const checklist = [
  "## Before you have a space",
  "### Learn the process",
  "Submit: No · Time: A few hours · When: Planning year",
  "Go to an information session.",
  "- state: Rule 3 | https://example.org/rule3",
  "### Apply online",
  "Submit: Yes · When: As soon as the site is known",
  "Apply in the portal.",
  "Changed: Was a mailed paper form.",
  "- template: Org chart | https://docs.example.org/d/abc/edit",
  "",
  "## Staff",
  "### Trainings",
  "Submit: No",
].join("\n");
let calls = 0, down = false;
setFieldGuideFetch((async (url: string) => {
  calls++;
  if (down) throw new Error("offline");
  assert.equal(url, "https://fieldguide.test/api/integrations/mywildflower/v1/state-policy/child_care_licensing/MN");
  return new Response(JSON.stringify({ entries: [
    { id: "11111111-1111-4111-8111-111111111111", title: "Minnesota", data: {
      Summary: "Rule 3 center license.", "Licensing agency": "DCYF", "Ratios and group sizes": "Infant 1:4",
      "Application steps": "1) Attend a session. 2) Secure a location. 3) Apply online.",
      "Changes since Wisdom guide": "- Agency moved to DCYF.\n- Online application.",
      Sources: "DCYF page - https://dcyf.example/a\nRule 3 - https://revisor.example/9503",
      "Wisdom guide": "Old licensing guide - https://library.example/library/item/00000000-0000-4000-8000-0000000000aa",
      "Rules as of": "Nov 2025" }, researchStatus: "verified", confidence: "high" },
    { id: "22222222-2222-4222-8222-222222222222", title: "Minnesota: Wildflower know-how", data: {
      Kind: "Wildflower know-how", Tips: "- Start early.\n- Make copies.", "Paperwork checklist": checklist, Credit: "A teacher leader" } },
  ] }), { status: 200, headers: { "content-type": "application/json" } });
}) as any);

await check("the checklist text becomes phases, tasks, details and links", () => {
  const p = parseChecklist(checklist);
  assert.deepEqual(p.map((x) => x.phase), ["Before you have a space", "Staff"]);
  assert.equal(p[0].tasks[0].time, "A few hours");
  assert.equal(p[0].tasks[1].time, null);
  assert.equal(p[0].tasks[1].changed, "Was a mailed paper form.");
  assert.deepEqual(p[0].tasks[1].links, [{ kind: "template", title: "Org chart", url: "https://docs.example.org/d/abc/edit" }]);
  assert.equal(p[1].tasks[0].submit, "No");
});

await check("a card joins the rules and the know-how, and names the old guide it replaces", async () => {
  const c = await getCard("licensing", "MN");
  assert.equal(c.stateName, "Minnesota");
  assert.equal(c.found, true);
  assert.deepEqual(c.steps, ["Attend a session.", "Secure a location.", "Apply online."]);
  assert.deepEqual(c.tips, ["Start early.", "Make copies."]);
  assert.equal(c.changes.length, 2);
  assert.equal(c.facts.find((f) => f.label === "Ratios and group sizes")?.value, "Infant 1:4");
  assert.equal(c.checklist.length, 2);
  assert.equal(c.oldGuides[0].itemId, "00000000-0000-4000-8000-0000000000aa");
  assert.equal(c.sources.length, 2);
  assert.equal(c.stale, false);
});

await check("a second read within hours uses the kept copy", async () => {
  const before = calls;
  await getCard("licensing", "MN");
  assert.equal(calls, before);
});

await check("when Field Guide is down, the kept copy is shown and marked stale", async () => {
  down = true;
  const c = await getCard("licensing", "MN", { refresh: true });
  assert.equal(c.stale, true);
  assert.equal(c.summary, "Rule 3 center license.");
  await assert.rejects(getCard("licensing", "WI"), /could not be reached/);
  down = false;
});

await check("unknown topics and states are refused", async () => {
  await assert.rejects(getCard("zoning", "MN"), /No such card/);
  await assert.rejects(getCard("licensing", "XX"), /No such state/);
});

await asSystem((q) => q("DELETE FROM state_facts_cache"));
console.log(`${n} checks passed`);
process.exit(0);
