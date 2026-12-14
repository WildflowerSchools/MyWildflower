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
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  if (url.endsWith("/nonprofit_formation/US")) return json({ entries: [
    { id: "66666666-6666-4666-8666-666666666666", title: "Every state: Wildflower know-how", data: { Kind: "Wildflower know-how", Tips: "- File a 990 every year.", Glossary: "Registered agent: Receives legal papers for the school." } },
  ] });
  if (url.endsWith("/nonprofit_formation/MN")) return json({ entries: [
    { id: "77777777-7777-4777-8777-777777777777", title: "Minnesota", data: {
      Summary: "File articles with the Secretary of State.", "Filing office": "Minnesota Secretary of State", "Filing office website": "https://sos.example",
      "Formation document": "Articles of Incorporation", "Filing fee": "$70 by mail; $90 online.", Board: "At least three directors.",
      Steps: "1) Check the name. 2) File the articles. 3) Appoint the board.", "Annual report": "Free renewal by December 31.",
      "Wisdom guide": "Nonprofit Formation - MN - https://library.example/library/item/00000000-0000-4000-8000-0000000000bb" }, researchStatus: "partial", confidence: "medium" },
    { id: "88888888-8888-4888-8888-888888888888", title: "Minnesota: Wildflower know-how", data: {
      Kind: "Wildflower know-how", Tips: "- Use Wildflower's articles.", "Paperwork checklist": "## Form the corporation\n### File the articles of incorporation\nSubmit: Yes, to the Secretary of State\nFile online.\n- template: Minnesota articles | https://docs.example.org/d/mn/edit" } },
  ] });
  if (url.endsWith("/child_care_licensing/US")) return json({ entries: [
    { id: "33333333-3333-4333-8333-333333333333", title: "All states: Wildflower know-how", data: { Kind: "Wildflower know-how", Tips: "- Read the whole card first." } },
    { id: "44444444-4444-4444-8444-444444444444", title: "All states: licensing glossary", data: { Kind: "Glossary", Glossary: "Ratio: How many children one adult may care for.\nGroup size: The most children in one group." } },
  ] });
  if (url.endsWith("/quality_rating_systems/US")) return json({ entries: [] });
  if (url.endsWith("/quality_rating_systems/PA")) return json({ entries: [
    { id: "66666666-6666-4666-8666-666666666666", title: "Pennsylvania", data: {
      Summary: "Keystone STARS rates programs from STAR 1 to STAR 4.", "System name": "Keystone STARS",
      "Administering agency": "Office of Child Development and Early Learning (OCDEL)", Website: "https://example.org/stars",
      "Rating levels": "STAR 1 to STAR 4.", "Accreditation and Montessori": "AMS or AMI/USA accreditation can lead to STAR 4.",
      "Steps to join": "1) Get licensed. 2) Register in the registry. 3) Ask for a designation.",
      "Recent changes": "Grants changed in 2025.", "Changes since Wisdom guide": "No Wildflower guide for this state.",
      Verification: "Suggested, awaiting staff review." }, researchStatus: "partial", confidence: "medium" },
  ] });
  assert.equal(url, "https://fieldguide.test/api/integrations/mywildflower/v1/state-policy/child_care_licensing/MN");
  return json({ entries: [
    { id: "11111111-1111-4111-8111-111111111111", title: "Minnesota", data: {
      Summary: "Rule 3 center license (Minn. R. ch. 9503).", "Licensing agency": "DCYF", "Ratios and group sizes": "Infant 1:4, group 8 (Minn. R. 9503.0040 subp. 1).",
      Timeline: "No processing time stated on the pages read (Not found).", Fees: "$500 (Minn. Stat. 142B.12 subds. 3-4).",
      "Application steps": "1) Attend a session. 2) Secure a location. 3) Apply online.",
      "Changes since Wisdom guide": "- Agency moved to DCYF.\n- Online application.",
      Sources: "DCYF page - https://dcyf.example/a\nRule 3 - https://revisor.example/9503",
      "Wisdom guide": "Old licensing guide - https://library.example/library/item/00000000-0000-4000-8000-0000000000aa",
      "Rules as of": "Nov 2025" }, researchStatus: "verified", confidence: "high" },
    { id: "22222222-2222-4222-8222-222222222222", title: "Minnesota: Wildflower know-how", data: {
      Kind: "Wildflower know-how", Tips: "- Start early.\n- Make copies.", "Paperwork checklist": checklist, Credit: "A teacher leader",
      "Field notes": "Timeline: Schools took 3-4 months; review took 1-2 months.\nFees: Fingerprinting costs extra.", Glossary: "Rule 3: The center rules." } },
    { id: "55555555-5555-4555-8555-555555555555", title: "Minnesota: rules in plain words", data: {
      Kind: "Plain words", "Plain words": "Ratios and group sizes: One adult for every 4 infants,\nin groups of up to 8." } },
  ] });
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
  const ratio = c.facts.find((f) => f.label === "Ratios and group sizes")!;
  assert.equal(ratio.value, "One adult for every 4 infants, in groups of up to 8.", "plain words come first");
  assert.equal(ratio.rule, "Infant 1:4, group 8.", "the exact rule, with its citation moved out");
  assert.deepEqual(ratio.cites, ["Minn. R. 9503.0040 subp. 1"]);
  assert.equal(c.summary, "Rule 3 center license.");
  assert.equal(c.checklist.length, 2);
  assert.equal(c.oldGuides[0].itemId, "00000000-0000-4000-8000-0000000000aa");
  assert.equal(c.sources.length, 2);
  assert.equal(c.stale, false);
});

await check("teacher leaders' notes stand in where the research found nothing; every-state tips and glossary join", async () => {
  const c = await getCard("licensing", "MN");
  const timeline = c.facts.find((f) => f.label === "Timeline")!;
  assert.equal(timeline.ruleMissing, true);
  assert.equal(timeline.value, "Schools took 3-4 months; review took 1-2 months.");
  const fees = c.facts.find((f) => f.label === "Fees")!;
  assert.equal(fees.value, "$500.");
  assert.equal(fees.note, "Fingerprinting costs extra.");
  assert.deepEqual(c.everyStateTips, ["Read the whole card first."]);
  assert.deepEqual(c.glossary.map((g) => g.term), ["Group size", "Ratio", "Rule 3"]);
});

await check("a quality rating card reads its own fields and words", async () => {
  const c = await getCard("qris", "PA");
  assert.equal(c.found, true);
  assert.equal(c.title, "Quality rating (QRIS)");
  assert.equal(c.agency.name, "Office of Child Development and Early Learning (OCDEL)");
  assert.equal(c.agency.website, "https://example.org/stars");
  assert.deepEqual(c.steps, ["Get licensed.", "Register in the registry.", "Ask for a designation."]);
  assert.deepEqual(c.changes, ["Grants changed in 2025.", "No Wildflower guide for this state."]);
  assert.deepEqual(c.facts.map((f) => f.label), ["System", "Rating levels", "Accreditation and Montessori"]);
  assert.equal(c.words.steps, "How to join");
  assert.equal(c.words.crumb.href, "/library/subjob/license.quality");
  assert.equal(c.research?.status, "partial");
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

await check("a nonprofit formation card uses its own facts, filing office, steps and words", async () => {
  const c = await getCard("nonprofit", "MN");
  assert.equal(c.found, true);
  assert.equal(c.title, "Nonprofit formation");
  assert.deepEqual(c.agency, { name: "Minnesota Secretary of State", website: "https://sos.example" });
  assert.equal(c.words.agency, "File with");
  assert.equal(c.words.crumb.href, "/library/subjob/nonprofit.formation");
  assert.deepEqual(c.steps, ["Check the name.", "File the articles.", "Appoint the board."]);
  assert.deepEqual(c.facts.map((f) => f.label), ["What you file", "Fee", "Board", "Annual report"]);
  assert.equal(c.facts[0].group, "Form the corporation");
  assert.equal(c.checklist[0].tasks[0].submit, "Yes, to the Secretary of State");
  assert.deepEqual(c.everyStateTips, ["File a 990 every year."]);
  assert.deepEqual(c.glossary.map((g) => g.term), ["Registered agent"]);
  assert.equal(c.oldGuides[0].itemId, "00000000-0000-4000-8000-0000000000bb");
  const lic = await getCard("licensing", "MN");
  assert.equal(lic.words.steps, "How to get licensed", "the licensing card keeps its own words");
});

await check("unknown topics and states are refused", async () => {
  await assert.rejects(getCard("zoning", "MN"), /No such card/);
  await assert.rejects(getCard("licensing", "XX"), /No such state/);
});

await asSystem((q) => q("DELETE FROM state_facts_cache"));
console.log(`${n} checks passed`);
process.exit(0);
