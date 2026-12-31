// The toolkit's second round: licensing guides by city, flagged answers and where schools get stuck, playbook
// lessons, and what other Wildflower schools got. The model is a stand-in and Field Guide isn't set up, so nothing
// here reaches the network. Runs after facilities-deal.test.ts, the same way.
import assert from "node:assert/strict";
import { migratePlatform } from "../db";
import * as svc from "../facilities/service";
import * as deal from "../facilities/deal";
import * as support from "../facilities/support";
import * as terms from "../facilities/terms";
import * as ai from "../facilities/ai";
import * as jobs from "../facilities/jobs";
import { sampleState } from "@shared/facilities/model";
import { pool } from "../../db";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };
const settle = () => new Promise((r) => setTimeout(r, 150));

await migratePlatform(); await migratePlatform();
await pool.query(`INSERT INTO platform.platform_identities(provider, subject, user_id, email, email_verified, hosted_domain)
  SELECT 'google', 'g-' || u.email, u.id, u.email, true, CASE WHEN u.email LIKE '%@wildflowerschools.org' THEN 'wildflowerschools.org' END FROM users u ON CONFLICT DO NOTHING`);
await pool.query("INSERT INTO platform.program_staff (email, name) VALUES ('staff.member@wildflowerschools.org', 'Staff Member') ON CONFLICT (email) DO NOTHING");
const U = Object.fromEntries((await pool.query("SELECT id, email FROM users")).rows.map((x: any) => [x.email, x.id]));
const tl1 = U["tl1@school.org"], tl2 = U["tl2@other.org"], staff = U["staff.member@wildflowerschools.org"];
assert.ok(tl1 && tl2 && staff);

await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'facilities_ai'");
await pool.query("DELETE FROM platform.facilities_city_guides");
await pool.query("DELETE FROM platform.facilities_lessons");
await pool.query("DELETE FROM platform.facilities_deal_terms");
await pool.query("DELETE FROM platform.facilities_projects WHERE name LIKE 'R2 %'");
delete process.env.FIELD_GUIDE_API_URL;
process.env.OPENAI_API_KEY = "test-not-a-key";

const calls: ai.AiCall[] = [];
let next: any = null;
ai.setModelCaller((async (c: ai.AiCall) => { calls.push(c); if (typeof next === "function") return next(c); if (next instanceof Error) throw next; return next; }) as any);

const GUIDE: ai.CityGuide = {
  summary: "The state licenses the school; the city's zoning decides where it can go.",
  sections: [{ title: "Zoning", points: [{ text: "Schools need a conditional use permit in most districts.", sources: [0] }] }],
  offices: [{ name: "City zoning office", handles: "Zoning letters", website: "https://city.example.gov/zoning", phone: "" }],
  steps: ["Get zoning in writing."], askTheOffices: ["Is a school allowed at this address?"],
  sources: [{ title: "Zoning code", url: "https://city.example.gov/code", official: true }, { title: "bad", url: "javascript:alert(1)", official: false }],
};

// ----- licensing guides by city -----
await check("city guide: none yet; anyone can build one, with no daily cap, even with the AI switch off", async () => {
  assert.equal(await support.getCityGuide(tl1, { city: "Minneapolis", state: "MN" }), null);
  next = GUIDE;
  for (const city of ["Ely", "Hibbing", "Moorhead", "Brainerd", "Bemidji", "Owatonna"]) {
    assert.equal((await support.buildCityGuide(tl1, { city, state: "MN" })).buildStatus, "running");
    await support.guidesSettled();
  }
  assert.equal((await support.getCityGuide(tl1, { city: "Owatonna", state: "MN" }))?.buildStatus, "done");
  await rejects(support.buildCityGuide(tl1, { city: "", state: "MN" }), /Enter the city/);
  await rejects(support.buildCityGuide(tl1, { city: "Springfield", state: "ZZ" }), /Enter the state/);
});
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = true WHERE key = 'facilities_ai'");
let guideId = "";
await check("city guide: built from the web, kept, a draft, with the AI note", async () => {
  next = GUIDE; calls.length = 0;
  const g = await support.buildCityGuide(tl1, { place: "Minneapolis, Minnesota" });
  assert.equal(g.buildStatus, "running"); assert.equal(g.state, "MN"); guideId = g.id;
  await support.guidesSettled();
  const done = (await support.getCityGuide(tl2, { city: "minneapolis ", state: "mn" }))!;
  assert.equal(done.buildStatus, "done"); assert.equal(done.reviewStatus, "draft"); assert.match(done.status, /Draft, not yet reviewed/); assert.match(done.note, /Made with AI from official city and state sources/);
  assert.equal(done.guide!.sources.length, 1, "a link that isn't http(s) is dropped");
  assert.equal(calls.length, 1); assert.equal(calls[0].webSearch, true); assert.match(calls[0].user, /Minneapolis, Minnesota/); assert.match(calls[0].user, /no researched rules for this state/);
});
await check("city guide: reused, not built again; 'St. Paul' and 'Saint Paul' are one place", async () => {
  calls.length = 0;
  const again = await support.buildCityGuide(tl2, { city: "MINNEAPOLIS", state: "Minnesota" });
  assert.equal(again.id, guideId); assert.equal(calls.length, 0);
  assert.equal(support.placeKey("Saint Paul", "MN"), support.placeKey("St. Paul", "MN"));
  assert.deepEqual(terms.parsePlace("Saint Paul, Minnesota"), { city: "Saint Paul", state: "MN" });
  assert.deepEqual(terms.parsePlace("Brooklyn, New York"), { city: "Brooklyn", state: "NY" });
  assert.deepEqual(terms.parsePlace("Denver CO"), { city: "Denver", state: "CO" });
});
await check("city guide: a long 'rules as of' note is shortened to fit, and a guide that can't be saved says so", async () => {
  assert.equal(support.shortDate("2025-11-12"), "2025-11-12");
  assert.equal(support.shortDate("Rules as published November 12, 2025; ".repeat(8)).length, 100);
  next = { ...GUIDE, summary: Array.from({ length: 60_000 }, () => Math.random().toString(36).slice(2)).join("") }; // more than the table holds
  const g = await support.buildCityGuide(tl1, { city: "Rochester", state: "MN" });
  await support.guidesSettled();
  const after = (await support.getCityGuide(tl1, { id: g.id }))!;
  assert.equal(after.buildStatus, "failed"); assert.match(after.buildError!, /couldn't be saved/);
  await pool.query("DELETE FROM platform.facilities_city_guides WHERE id = $1", [g.id]); next = GUIDE;
});
await check("city guide: only staff review it, rebuild it, or list them; a rebuild is a draft again", async () => {
  await rejects(support.reviewCityGuide(tl1, guideId, { reviewed: true }), /Only Wildflower staff/, 403);
  await rejects(support.listCityGuides(tl1), /Only Wildflower staff/, 403);
  await rejects(support.buildCityGuide(tl1, { city: "Minneapolis", state: "MN", rebuild: true }), /Only Wildflower staff/, 403);
  const r = await support.reviewCityGuide(staff, guideId, { reviewed: true, note: "Checked with the city in December." });
  assert.equal(r.reviewStatus, "reviewed"); assert.equal(r.reviewedBy, "staff.member@wildflowerschools.org"); assert.match(r.status, /Reviewed by Wildflower/);
  assert.equal((await support.listCityGuides(staff)).length, 7); // Minneapolis plus the six built above
  next = { ...GUIDE, summary: "New text." };
  await support.buildCityGuide(staff, { city: "Minneapolis", state: "MN", rebuild: true });
  await support.guidesSettled();
  const g = (await support.getCityGuide(tl1, { id: guideId }))!;
  assert.equal(g.guide!.summary, "New text."); assert.equal(g.reviewStatus, "draft"); assert.equal(g.reviewedAt, null);
});
await check("city guide: a failed build says so and can be tried again; a team can't write the table", async () => {
  next = new ai.AiError("The review took too long. Please try again.");
  await support.buildCityGuide(tl1, { city: "Duluth", state: "MN" });
  await support.guidesSettled();
  const f = (await support.getCityGuide(tl1, { city: "Duluth", state: "MN" }))!;
  assert.equal(f.buildStatus, "failed"); assert.match(f.buildError!, /guide took too long/);
  next = GUIDE;
  await support.buildCityGuide(tl1, { city: "Duluth", state: "MN" }); await support.guidesSettled();
  assert.equal((await support.getCityGuide(tl1, { city: "Duluth", state: "MN" }))!.buildStatus, "done");
  const { asUser } = await import("../db");
  await rejects(asUser(tl1, (q) => q("UPDATE platform.facilities_city_guides SET review_status = 'reviewed'")).then((r: any) => { if (!r.length) throw new Error("permission denied (no rows)"); }), /permission denied|no rows/);
  await rejects(asUser(tl1, (q) => q("UPDATE platform.facilities_city_guides SET guide = '{}'::jsonb")), /permission denied/);
});
await check("city guide: a build that hangs is stopped at its deadline and says why; Try again works", async () => {
  jobs.limits.deadlineMs = 200;
  next = () => new Promise(() => {}); // a model call that never answers
  const g = await support.buildCityGuide(tl1, { city: "Cambridge", state: "MA" });
  assert.equal(g.buildStatus, "running"); assert.ok(g.buildStartedAt); assert.equal(g.stuck, false);
  await support.guidesSettled();
  const f = (await support.getCityGuide(tl1, { city: "Cambridge", state: "MA" }))!;
  assert.equal(f.buildStatus, "failed"); assert.match(f.buildError!, /took longer than/);
  jobs.limits.deadlineMs = 6 * 60_000;
  next = GUIDE;
  await support.buildCityGuide(tl1, { city: "Cambridge", state: "MA" }); await support.guidesSettled();
  assert.equal((await support.getCityGuide(tl1, { city: "Cambridge", state: "MA" }))!.buildStatus, "done");
});
await check("city guide: a stuck build can be started again, and only the newest attempt saves", async () => {
  let release = () => {};
  next = () => new Promise((ok) => { release = () => ok({ ...GUIDE, summary: "From the old run." }); });
  calls.length = 0;
  const g = await support.buildCityGuide(tl1, { city: "Somerville", state: "MA" });
  assert.equal(g.buildStatus, "running");
  const again = await support.buildCityGuide(tl1, { city: "Somerville", state: "MA" });
  assert.equal(again.buildStatus, "running"); assert.equal(calls.length, 1, "no second build while the first is within its deadline");
  await pool.query("UPDATE platform.facilities_city_guides SET build_started_at = now() - interval '7 minutes' WHERE id = $1", [g.id]);
  const stuck = (await support.getCityGuide(tl1, { id: g.id }))!;
  assert.equal(stuck.buildStatus, "running"); assert.equal(stuck.stuck, true);
  assert.ok((await support.listCityGuides(staff)).find((x) => x.id === g.id)!.stuck);
  next = { ...GUIDE, summary: "From the new run." };
  await support.buildCityGuide(tl1, { city: "Somerville", state: "MA" }); await support.guidesSettled();
  assert.equal(calls.length, 2);
  assert.equal((await support.getCityGuide(tl1, { id: g.id }))!.guide!.summary, "From the new run.");
  release(); await settle();
  const after = (await support.getCityGuide(tl1, { id: g.id }))!;
  assert.equal(after.buildStatus, "done"); assert.equal(after.guide!.summary, "From the new run.", "the old run finished late and did not overwrite");
});
await check("city guide: one left running for ten minutes is marked failed when read and at startup", async () => {
  const key = support.placeKey("Somerville", "MA");
  await pool.query("UPDATE platform.facilities_city_guides SET build_status = 'running', build_started_at = now() - interval '11 minutes' WHERE place_key = $1", [key]);
  const f = (await support.getCityGuide(tl1, { city: "Somerville", state: "MA" }))!;
  assert.equal(f.buildStatus, "failed"); assert.match(f.buildError!, /stopped before it finished/);
  assert.equal((await pool.query("SELECT build_status FROM platform.facilities_city_guides WHERE place_key = $1", [key])).rows[0].build_status, "failed");
  const cam = support.placeKey("Cambridge", "MA");
  await pool.query("UPDATE platform.facilities_city_guides SET build_status = 'running', build_started_at = now() - interval '11 minutes' WHERE place_key = $1", [cam]);
  await pool.query("UPDATE platform.facilities_city_guides SET build_status = 'running', build_started_at = now() - interval '1 minute' WHERE place_key = $1", [key]);
  await jobs.failStaleJobs();
  const st = Object.fromEntries((await pool.query("SELECT place_key, build_status FROM platform.facilities_city_guides WHERE place_key IN ($1, $2)", [key, cam])).rows.map((r: any) => [r.place_key, r.build_status]));
  assert.deepEqual(st, { [cam]: "failed", [key]: "running" }, "only the one past ten minutes");
  await pool.query("UPDATE platform.facilities_city_guides SET build_status = 'done' WHERE place_key IN ($1, $2)", [key, cam]);
});

// ----- lessons, flagged answers, where schools get stuck -----
const a = await svc.createProject(tl1, { name: "R2 school A", sample: true }, "web");
const b = await svc.createProject(tl2, { name: "R2 school B", sample: true }, "web");
await check("a review's suggested lesson waits for facilities support; an empty one is dropped", async () => {
  const lease = "LEASE. ".repeat(60) + "Tenant shall pay for replacement of the roof.";
  const d = await deal.addDocument(tl1, a.id, "draft_lease", "lease.txt", lease, "web");
  next = { summary: "s", items: [], escalate: { needed: false, reasons: [] }, numbers: null, lesson: { text: "Flag any clause that makes the school pay to replace the roof.", why: "This lease did." } };
  await deal.startReview(tl1, a.id, d.id, "web"); await deal.reviewsSettled();
  const doc = (await deal.listDocuments(tl1, a.id)).find((x) => x.id === d.id)!;
  assert.equal(doc.review.lesson, undefined, "the lesson is not kept on the school's review");
  next = { summary: "s", items: [], escalate: { needed: false, reasons: [] }, numbers: null, lesson: { text: "", why: "" } };
  await deal.startReview(tl1, a.id, d.id, "web"); await deal.reviewsSettled();
  await rejects(support.listLessons(tl1), /Only Wildflower staff/, 403);
  const l = await support.listLessons(staff);
  assert.equal(l.length, 1); assert.equal(l[0].status, "suggested"); assert.equal(l[0].source, "A draft lease review");
});
await check("an approved lesson (reworded) reaches the next review and answer; a declined one doesn't", async () => {
  const [l] = await support.listLessons(staff);
  await support.decideLesson(staff, l.id, { status: "approved", lesson: "Never let the school pay to replace the roof or the structure." });
  await rejects(support.decideLesson(tl1, l.id, { status: "declined" }), /Only Wildflower staff/, 403);
  next = { answer: "Push back on the roof clause.", quotes: [], escalate: { needed: false, reasons: [] } }; calls.length = 0;
  await deal.ask(tl1, a.id, "lease", "Who pays for the roof?", "web");
  assert.match(calls[0].system, /Lessons Wildflower facilities support has added[\s\S]*Never let the school pay to replace the roof/);
  await support.decideLesson(staff, l.id, { status: "declined" });
  calls.length = 0; await deal.ask(tl1, a.id, "lease", "Who pays for the roof?", "web");
  assert.doesNotMatch(calls[0].system, /Never let the school pay/);
});
await check("flagging sends the question to facilities support even on an unshared project, with a lesson suggestion", async () => {
  next = { answer: "Rent should start at signing.", quotes: [], escalate: { needed: false, reasons: [] } };
  const q = await deal.ask(tl2, b.id, "loi", "When should rent start?", "web");
  next = { text: "Rent should start when the school opens, never at signing.", why: "An answer said signing." };
  await deal.flagAnswer(tl2, b.id, q.id, true, "That's not what Wildflower says.");
  await settle();
  assert.equal((await deal.staffQuestions(staff)).filter((x) => x.id === q.id).length, 0, "the old list still shows only shared projects");
  const f = (await support.flaggedAnswers(staff)).find((x) => x.id === q.id)!;
  assert.ok(f); assert.equal(f.shared, false); assert.match(f.project, /not shared with Wildflower/); assert.equal(f.flagNote, "That's not what Wildflower says."); assert.equal(f.handled, false); assert.ok(f.flaggedAt);
  await rejects(support.flaggedAnswers(tl2), /Only Wildflower staff/, 403);
  assert.ok((await support.listLessons(staff)).some((l) => l.source === "A flagged answer" && /when the school opens/.test(l.lesson)));
  await support.handleFlag(staff, q.id, { handled: true, note: "Wrote back to the school." });
  const h = (await support.flaggedAnswers(staff)).find((x) => x.id === q.id)!;
  assert.equal(h.handled, true); assert.equal(h.handledBy, "staff.member@wildflowerschools.org"); assert.equal(h.staffNote, "Wrote back to the school.");
  await rejects(support.handleFlag(tl2, q.id, { handled: true }), /Only Wildflower staff/, 403);
});
await check("where schools get stuck: counts from every project; a question shows only when two schools asked it", async () => {
  next = { answer: "x", quotes: [], escalate: { needed: false, reasons: [] } };
  await deal.ask(tl1, a.id, "loi", "When should rent start?", "web");
  await deal.ask(tl1, a.id, "loi", "Is there a personal guarantee in our private deal with Jane?", "web");
  const r = await support.stuckReport(staff, 90);
  assert.ok(r.asked >= 5); assert.ok(r.projects >= 2); assert.ok(r.escalated >= 1); assert.ok(r.flagged >= 1);
  assert.ok(r.common.some((x) => /when should rent start/i.test(x.question) && x.projects >= 2));
  assert.ok(!r.common.some((x) => /Jane/.test(x.question)));
  assert.ok(r.reasons.some((x) => /personal guarantee/i.test(x.reason)));
  await rejects(support.stuckReport(tl1), /Only Wildflower staff/, 403);
});

// ----- what other Wildflower schools got -----
await check("terms: owners only, once the letter is Agreed or Signed; what is kept names nobody", async () => {
  const s0 = await terms.termsStatus(tl1, a.id);
  assert.equal(s0.shared, false); assert.equal(s0.canShare, false); assert.match(s0.why!, /Agreed or Signed/);
  await deal.saveLoi(tl1, a.id, { body: "Our letter." }, "web");
  await deal.setLoiStatus(tl1, a.id, "Agreed", "web");
  await svc.addMember(tl1, a.id, "tl2@other.org", "editor", "web");
  await rejects(terms.shareTerms(tl2, a.id, "web"), /Only an owner/, 403);
  const s1 = await terms.shareTerms(tl1, a.id, "web");
  assert.equal(s1.shared, true); assert.equal(s1.preview!.stage, "Agreed"); assert.equal(s1.preview!.state, "MN");
  const [row] = (await pool.query("SELECT * FROM platform.facilities_deal_terms WHERE project_id = $1", [a.id])).rows;
  const all = JSON.stringify(row);
  assert.doesNotMatch(all, /Sample Montessori|Lake St|R2 school/); assert.equal(row.stage, "Agreed");
  assert.ok(Number(row.rent_per_sqft) > 0);
  await rejects(terms.termsStatus(tl1, "00000000-0000-0000-0000-000000000000"), /No facilities project/, 404);
});
await check("terms: nothing shows until three schools shared; then ranges, in the state when three there", async () => {
  let o = await terms.otherSchools("MN");
  assert.equal(o.enough, false); assert.deepEqual(o.stats, []); assert.equal(o.guarantee, null);
  assert.equal(await terms.otherSchoolsText(sampleState()), "");
  for (const [who, name, rent] of [[tl2, "R2 school C", 20], [tl2, "R2 school D", 24]] as const) {
    const p = await svc.createProject(who, { name, sample: true }, "web");
    const full = await svc.getProject(who, p.id);
    await svc.updateProject(who, p.id, [{ path: `spaces.${full.computed.lease.selectedIndex}.rentOffered`, value: rent }], full.version, "web");
    await deal.saveLoi(who, p.id, { body: "Letter." }, "web"); await deal.setLoiStatus(who, p.id, "Signed", "web");
    await terms.shareTerms(who, p.id, "web");
  }
  o = await terms.otherSchools("MN");
  assert.equal(o.enough, true); assert.equal(o.schools, 3); assert.equal(o.scope, "Minnesota");
  const rent = o.stats.find((x) => x.label === "Base rent")!;
  assert.equal(rent.n, 3); assert.ok(rent.low! <= rent.median! && rent.median! <= rent.high!);
  assert.equal((await terms.otherSchools("CA")).scope, "Wildflower schools everywhere");
  const txt = await terms.otherSchoolsText(sampleState());
  assert.match(txt, /WHAT OTHER WILDFLOWER SCHOOLS GOT \(3 schools/);
  next = { answer: "Schools got 2 to 4 months.", quotes: [], escalate: { needed: false, reasons: [] } }; calls.length = 0;
  await deal.ask(tl1, a.id, "loi", "How much free rent did other schools get?", "web");
  assert.match(calls[0].user, /WHAT OTHER WILDFLOWER SCHOOLS GOT/);
});
await check("terms: an owner takes them back", async () => {
  const s = await terms.withdrawTerms(tl1, a.id, "web");
  assert.equal(s.shared, false);
  assert.equal((await terms.otherSchools("MN")).enough, false);
  await rejects(terms.withdrawTerms(tl2, a.id, "web"), /Only an owner/, 403);
});

await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'facilities_ai'");
console.log(`\n${n} checks passed`);
await pool.end();
process.exit(0);
