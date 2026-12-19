// The toolkit's AI helpers: licensing answers read from the city guide (kept with the guide), a contractor quote split,
// the zoning first read and local funding (kept, run in the background), and the draft lease check: what it reads
// beyond the checklist and sharing it with facilities support. The model and mail are stand-ins: nothing here reaches
// the network. Runs the same way as facilities-deal.test.ts.
import assert from "node:assert/strict";
import { facilityProject, cleanupFacilities, addFixtureLeader, removeFixtureLeader } from "./facilities-fixture";
import { closePlatformPool, migratePlatform } from "../db";
import * as svc from "../facilities/service";
import * as deal from "../facilities/deal";
import * as helpers from "../facilities/helpers";
import * as ai from "../facilities/ai";
import { setMailer, type Mail } from "../mail";
import { aiFill } from "@shared/facilities/aiMarks";
import { applyChanges } from "@shared/facilities/changes";
import { licensingFills } from "@shared/facilities/helpers";
import { zoningSubject } from "@shared/facilities/jurisdiction";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform(); await migratePlatform();
await pool.query(`INSERT INTO platform.platform_identities(provider, subject, user_id, email, email_verified, hosted_domain)
  SELECT 'google', 'g-' || u.email, u.id, u.email, true, CASE WHEN u.email LIKE '%@wildflowerschools.org' THEN 'wildflowerschools.org' END FROM users u ON CONFLICT DO NOTHING`);
const U = Object.fromEntries((await pool.query("SELECT id, email FROM users")).rows.map((x: any) => [x.email, x.id]));
const tl1 = U["tl1@school.org"], tl2 = U["tl2@other.org"];
assert.ok(tl1 && tl2);

await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'facilities_ai'");
await pool.query("DELETE FROM platform.facilities_city_guides WHERE place_key = 'minneapolis|MN'");
const mail: Mail[] = []; setMailer(async (m) => { mail.push(m); });
const calls: ai.AiCall[] = [];
let next: any = null;
ai.setModelCaller((async (c: ai.AiCall) => { calls.push(c); if (typeof next === "function") return next(c); if (next instanceof Error) throw next; return next; }) as any);
process.env.OPENAI_API_KEY = "test-not-a-key";
process.env.APP_BASE_URL = "https://example.test";

const p = await facilityProject(tl1, { name: "Helpers school", sample: true });
const QUOTE = "ACME BUILDERS QUOTE\n" + "Install exit signs and emergency lights: $4,000. Paint classrooms: $3,000. Child-size toilets (2): $9,000. ".repeat(4) + "\nTotal: $64,000";

await check("off until the switch is on", async () => {
  await rejects(helpers.licensingFromGuide(tl1, p.id, {}, "web"), /aren't switched on/, 404);
  await rejects(helpers.startHelper(tl1, p.id, { kind: "zoning_read", space: 0 }, "web"), /aren't switched on/, 404);
  assert.equal(calls.length, 0);
});
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = true WHERE key = 'facilities_ai'");

// ----- licensing answers from the city guide -----
await check("licensing: no guide yet", async () => {
  await rejects(helpers.licensingFromGuide(tl1, p.id, {}, "web"), /no licensing guide for this city yet/, 409);
  await rejects(helpers.licensingFromGuide(tl2, p.id, {}, "web"), /No facilities project/, 404);
});
const GUIDE = {
  summary: "The state licenses child care centers.",
  sections: [{ title: "State child care licensing", points: [{ text: "Each child needs 35 square feet of indoor space and 75 square feet of outdoor space; one toilet for every 15 children.", sources: [0] }] },
    { title: "Zoning", points: [{ text: "Schools need a conditional use permit in residential districts.", sources: [1] }] }],
  offices: [], steps: [], askTheOffices: [],
  sources: [{ title: "Minnesota Rules 9503", url: "https://www.revisor.mn.gov/rules/9503/", official: true }, { title: "Minneapolis zoning code", url: "https://library.municode.com/mn/minneapolis", official: true }],
};
await pool.query(`INSERT INTO platform.facilities_city_guides (place_key, city, state, build_status, guide, built_at) VALUES ('minneapolis|MN', 'Minneapolis', 'MN', 'done', $1, now())`, [JSON.stringify(GUIDE)]);
await check("licensing: read from the guide, kept with it, filled only where empty", async () => {
  next = { answers: [{ row: 0, answer: "35", quote: "35 square feet of indoor space", sources: [0] }, { row: 3, answer: "15", quote: "one toilet for every 15 children", sources: [0] }, { row: 5, answer: "75", quote: "75 square feet of outdoor space", sources: [0] }, { row: 7, answer: "", quote: "", sources: [] }, { row: 40, answer: "x", quote: "", sources: [] }] };
  const before = calls.length;
  const r = await helpers.licensingFromGuide(tl1, p.id, {}, "web");
  assert.equal(calls.length, before + 1);
  assert.match(calls[calls.length - 1].user, /35 square feet of indoor space and 75 square feet/);
  assert.match(calls[calls.length - 1].user, /ANSWER WITH ONE NUMBER: children per toilet/);
  assert.match(calls[calls.length - 1].system, /Do not give advice/, "pulling answers out of the guide, not advising");
  assert.equal(r.cached, false); assert.equal(r.guide.city, "Minneapolis"); assert.equal(r.guide.reviewed, false);
  assert.deepEqual(r.reads.map((x) => x.row), [0, 3, 5, 7], "a row that isn't on the worksheet is dropped");
  assert.equal(r.reads[0].source, "Minnesota Rules 9503");
  const again = await helpers.licensingFromGuide(tl1, p.id, { city: "Minneapolis", state: "MN" }, "web");
  assert.equal(calls.length, before + 1, "the next school in the city gets the kept answers");
  assert.equal(again.cached, true); assert.deepEqual(again.reads, r.reads);
  // The page fills only empty answers: the sample has 0, 3 and 5 filled, so clear 5 to see it filled.
  let s = applyChanges(p.state, [{ path: "prework2.licensing.5.answer", value: "" }]);
  s = applyChanges(s, aiFill(s, licensingFills(s, r.reads, "the licensing guide for Minneapolis, MN")));
  assert.equal(s.prework2.licensing[5].answer, "75"); assert.equal(s.prework2.licensing[0].answer, "35");
  assert.deepEqual(Object.keys(s.ai.filled), ["prework2/licensing/5/answer"]);
  // A guide built again drops the kept answers.
  await pool.query("UPDATE platform.facilities_city_guides SET built_at = now() + interval '1 second' WHERE place_key = 'minneapolis|MN'");
  await helpers.licensingFromGuide(tl1, p.id, {}, "web");
  assert.equal(calls.length, before + 2);
});

// ----- a contractor quote -----
await check("quote: split by the model, with the school's must-haves", async () => {
  next = { contractor: "Acme Builders", total: 64000, required: 52000, nice: 12000, lines: [{ text: "Exit signs", amount: 4000, kind: "Required to open", why: "Fire code" }], note: "Overhead spread in proportion." };
  const r = await helpers.splitQuote(tl1, p.id, 0, { buffer: Buffer.from(QUOTE), originalname: "acme.txt" }, "web");
  assert.equal(r.required, 52000); assert.equal(r.nice, 12000); assert.equal(r.filename, "acme.txt");
  assert.match(calls[calls.length - 1].user, /ACME BUILDERS QUOTE/); assert.match(calls[calls.length - 1].user, /Space 1/);
  assert.doesNotMatch(calls[calls.length - 1].user, /Lake St/);
  assert.match(calls[calls.length - 1].system, /Do not give advice/); assert.doesNotMatch(calls[calls.length - 1].user, /anything to check with the contractor/);
  await rejects(helpers.splitQuote(tl1, p.id, 0, { buffer: Buffer.from("tiny"), originalname: "q.txt" }, "web"), /ask the contractor for a PDF/);
  await rejects(helpers.splitQuote(tl1, p.id, 6, { buffer: Buffer.from(QUOTE), originalname: "q.txt" }, "web"), /Pick a space first/);
  await rejects(helpers.splitQuote(tl2, p.id, 0, { buffer: Buffer.from(QUOTE), originalname: "q.txt" }, "web"), /No facilities project/, 404);
});

// ----- zoning first read and local funding -----
await check("zoning read: runs in the background, kept for the team, sources checked", async () => {
  await pool.query("UPDATE platform.facilities_guidance SET playbook = 'Playbook line for the zoning test.', disclaimer = 'A closing sentence from the settings.'");
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  next = async () => { await gate; return { escalate: { needed: false, reasons: [] }, district: "C1", allowed: "Needs a permit or hearing", summary: "Probably needs a permit.", points: [{ text: "Schools are conditional uses.", sources: [0] }], askTheZoningOffice: ["Can you confirm in writing?"], sources: [{ title: "Zoning code", url: "https://library.municode.com/mn/minneapolis", official: true }, { title: "bad", url: "javascript:alert(1)", official: false }] }; };
  const h = await helpers.startHelper(tl1, p.id, { kind: "zoning_read", space: 0 }, "web");
  assert.equal(h.status, "running"); assert.equal(h.subject, zoningSubject(p.state, 0)); assert.equal(h.spaceIndex, 0);
  assert.match(h.subject, /^[0-9a-f]{32}$/);
  const same = await helpers.startHelper(tl1, p.id, { kind: "zoning_read", space: 0 }, "web");
  assert.equal(same.id, h.id, "asking again while it runs doesn't start a second one");
  const c = calls[calls.length - 1];
  assert.match(c.system, /too important for you to advise on/, "the high-stakes rule, as for the document reviews");
  assert.match(c.system, /Playbook line for the zoning test\./, "facilities support's playbook");
  assert.match(c.system, /Rezoning, a variance or a special permit/);
  assert.equal(h.disclaimer, "A closing sentence from the settings.");
  assert.equal(c.webSearch, true); assert.match(c.user, /Lake St \(sample\), Minneapolis, MN/); assert.match(c.user, /conditional use permit in residential districts/, "the city guide's zoning section goes along");
  assert.doesNotMatch(c.user, /35 square feet of indoor/, "only its zoning section");
  release(); await helpers.helpersSettled();
  await addFixtureLeader(p.id, tl2);
  const list = await helpers.listHelpers(tl2, p.id);
  await removeFixtureLeader(p.id, tl2);
  const done = list.find((x) => x.id === h.id)!;
  assert.ok(done.result && "district" in done.result);
  assert.equal(done.disclaimer, "A closing sentence from the settings.");
  assert.equal(done.result.escalate.needed, true, "a permit or hearing raises the flag, whatever the model says");
  assert.ok(done.result.escalate.reasons.includes(ai.HIGH_STAKES[2]));
  await pool.query("UPDATE platform.facilities_guidance SET playbook = '', disclaimer = ''");
  assert.equal((await helpers.listHelpers(tl1, p.id))[0].disclaimer, ai.DEFAULT_DISCLAIMER, "the default closing when none is saved");
  assert.equal(done.status, "done"); assert.equal(done.result.district, "C1"); assert.equal(done.result.sources.length, 1, "a source that isn't a web link is dropped");
  await rejects(helpers.startHelper(tl2, p.id, { kind: "zoning_read", space: 0 }, "web"), /No facilities project/, 404);
  await rejects(helpers.startHelper(tl1, p.id, { kind: "zoning_read", space: 6 }, "web"), /address first/);
  await rejects(helpers.startHelper(tl1, p.id, { kind: "rezone" }, "web"), /isn't something/);
});
await check("local funding: a failure is kept with its reason; a stale run reads as failed", async () => {
  next = new ai.AiError("The review took too long. Please try again.");
  await helpers.startHelper(tl1, p.id, { kind: "local_funding" }, "web");
  await helpers.helpersSettled();
  const f = (await helpers.listHelpers(tl1, p.id)).find((x) => x.kind === "local_funding")!;
  assert.equal(f.subject, "Minneapolis, MN"); assert.equal(f.status, "failed"); assert.equal(f.error, "The lookup took too long. Please try again.");
  await pool.query("UPDATE platform.facilities_ai_helpers SET status = 'running', started_at = now() - interval '20 minutes' WHERE id = $1", [f.id]);
  const stale = (await helpers.listHelpers(tl1, p.id)).find((x) => x.id === f.id)!;
  assert.equal(stale.status, "failed"); assert.match(stale.error!, /interrupted/);
  next = { escalate: { needed: false, reasons: [] }, summary: "Two programs.", programs: [{ name: "City facility grant", who: "City of Minneapolis", what: "Renovation", amount: "Up to $50,000", howToApply: "Apply online.", sources: [0] }], sources: [{ title: "Grant page", url: "https://www.minneapolismn.gov/", official: true }] };
  const again = await helpers.startHelper(tl1, p.id, { kind: "local_funding" }, "web");
  assert.notEqual(again.id, f.id, "a stale run can be started again");
  await helpers.helpersSettled();
  const got = (await helpers.listHelpers(tl1, p.id)).find((x) => x.kind === "local_funding")!;
  assert.ok(got.result && "programs" in got.result);
  assert.equal(got.id, again.id); assert.equal(got.result.programs[0].name, "City facility grant");
  assert.equal(got.result.escalate.needed, false);
  assert.match(calls[calls.length - 1].system, /too important for you to advise on/);
  assert.deepEqual(helpers.escalateFor("local_funding", { summary: "The Sunlight Loan Fund could help.", programs: [] }).reasons, [ai.HIGH_STAKES[7]], "the net under the model");
  await rejects(helpers.listHelpers(tl2, (await facilityProject(tl1, { name: "Helpers other" })).id), /No facilities project/, 404);
});

// ----- the draft lease check -----
const LEASE = "LEASE AGREEMENT\n" + "Tenant shall pay Base Rent of $22.00 per rentable square foot per year on 2,400 square feet, or $5,000 per month. ".repeat(5) + "\nTenant shall replace the HVAC system at its own cost.";
await check("draft lease: read beyond the checklist, with the offer and the negotiation tracker", async () => {
  await svc.updateProject(tl1, p.id, [{ path: "loi.tracker.0.asked", value: "$18" }, { path: "loi.tracker.0.agreed", value: "$19" }], null, "web");
  next = {
    summary: "Rent is higher than agreed.", items: [{ n: 1, status: "Gap", quote: "", note: "", suggested: "" }], escalate: { needed: false, reasons: [] },
    numbers: { sqft: 2400, rentPerSqft: 22, yearlyIncreasePct: null, nnnPerSqft: null, camPerSqft: null, freeMonths: null, leaseYears: null, tiDollars: null, depositDollars: null, personalGuarantee: null, rentStart: null },
    lesson: { text: "", why: "" }, plainSummary: "You rent 2,400 sq ft for $22.", notAgreed: [{ term: "Base rent", agreed: "$19", lease: "$22", quote: "Base Rent of $22.00" }],
    oneSided: [], hiddenCosts: [{ cost: "HVAC replacement", note: "You pay for a new system.", quote: "replace the HVAC system" }], doesntAddUp: [{ issue: "$22 x 2,400 / 12 is $4,400, not $5,000.", quote: "$5,000 per month" }], lawyerQuestions: ["Can the HVAC clause be capped?"],
  };
  const d = await deal.addDocument(tl1, p.id, "draft_lease", "draft.pdf", LEASE, "web");
  await deal.startReview(tl1, p.id, d.id, "web"); await deal.reviewsSettled();
  const c = calls[calls.length - 1];
  assert.match(c.user, /THE NEGOTIATION TRACKER[^]*: asked \$18; landlord \(blank\); agreed \$19/);
  assert.match(c.user, /THE SCHOOL'S OFFER \(from its letter of intent\)\n[^]*Base rent/i);
  assert.match(c.user, /hiddenCosts/); assert.match(c.user, /lawyerQuestions/);
  const schema: any = (c.schema as any).schema;
  for (const k of ["plainSummary", "notAgreed", "oneSided", "hiddenCosts", "doesntAddUp", "lawyerQuestions"]) assert.ok(schema.required.includes(k), k);
  const [doc] = (await deal.listDocuments(tl1, p.id)).filter((x) => x.id === d.id);
  assert.equal(doc.review.doesntAddUp[0].quote, "$5,000 per month"); assert.equal(doc.review.notAgreed[0].lease, "$22");
});
await check("draft lease: share with facilities support (the same as the letter of intent)", async () => {
  const [doc] = (await deal.listDocuments(tl1, p.id)).filter((x) => x.kind === "draft_lease");
  await rejects(deal.shareDocumentWithSupport(tl2, p.id, doc.id, "web"), /No facilities project/, 404);
  mail.length = 0;
  const r = await deal.shareDocumentWithSupport(tl1, p.id, doc.id, "web");
  assert.equal(r.shareWithWildflower, true); assert.equal(r.emailed, true);
  assert.ok(r.doc.review.sharedAt); assert.equal(r.doc.review.sharedBy, "tl1@school.org");
  assert.equal(mail.length, 1); assert.match(mail[0].subject, /^Draft lease to look at: /); assert.match(mail[0].text, /You rent 2,400 sq ft for \$22\./); assert.match(mail[0].text, /https:\/\/example\.test\/facilities\/.*\?step=lease/);
  assert.equal((await pool.query("SELECT share_with_wildflower FROM platform.facilities_projects WHERE id = $1", [p.id])).rows[0].share_with_wildflower, true);
  const h = (await svc.history(tl1, p.id, 100)).map((e) => e.action);
  assert.ok(h.includes("sent a document check to facilities support"));
  const fresh = await deal.addDocument(tl1, p.id, "draft_lease", "other.pdf", LEASE, "web");
  await rejects(deal.shareDocumentWithSupport(tl1, p.id, fresh.id, "web"), /Wait for the check to finish/, 409);
});

await pool.query("DELETE FROM platform.facilities_city_guides WHERE place_key = 'minneapolis|MN'");
console.log(`\n${n} checks passed`);
await cleanupFacilities();
await closePlatformPool();
await pool.end();
