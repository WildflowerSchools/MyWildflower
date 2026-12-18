// The deal filling itself in, on the server: an LOI the school uploads for feedback (reviewed against the guideline,
// its must-haves and the deal-breakers, and sent to facilities support as the newest version of its letter), the
// tracker terms the landlord's letter and the signed lease reviews return, and "Fill in from the listing".
// Runs the same way as facilities-deal.test.ts. The model, the listing site and mail are stand-ins.
import assert from "node:assert/strict";
import { migratePlatform } from "../db";
import * as svc from "../facilities/service";
import * as deal from "../facilities/deal";
import * as ai from "../facilities/ai";
import * as listing from "../facilities/listing";
import { setMailer, type Mail } from "../mail";
import { pool } from "../../db";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = Object.fromEntries((await pool.query("SELECT id, email FROM users")).rows.map((x: any) => [x.email, x.id]));
const tl1 = U["tl1@school.org"], tl2 = U["tl2@other.org"];
assert.ok(tl1 && tl2);
await pool.query("DELETE FROM platform.facilities_projects WHERE name = 'Deal flow school'");
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'facilities_ai'");

const mail: Mail[] = []; setMailer(async (m) => { mail.push(m); });
const calls: ai.AiCall[] = [];
let next: any = null;
ai.setModelCaller((async (c: ai.AiCall) => { calls.push(c); if (next instanceof Error) throw next; return next; }) as any);
process.env.OPENAI_API_KEY = "test-not-a-key";
process.env.APP_BASE_URL = "https://example.test";

const p = await svc.createProject(tl1, { name: "Deal flow school", sample: true }, "web");
await svc.addMember(tl1, p.id, "tl2@other.org", "viewer", "web");
const LOI = "LETTER OF INTENT\nTenant: Sample Montessori. Premises: 2,400 rentable square feet.\nBase Rent: $26.00 per square foot per year, increasing 3% annually.\nRent Commencement: upon execution of the lease.\nTerm: seven (7) years.\n".repeat(3);
const numbers = { sqft: 2400, rentPerSqft: 26, yearlyIncreasePct: 3, nnnPerSqft: 3, camPerSqft: 2, freeMonths: 0, leaseYears: 7, tiDollars: null, depositDollars: null, personalGuarantee: null, rentStart: "upon execution of the lease" };

await check("listing and LOI upload wait for the AI switch", async () => {
  await rejects(deal.readListingFor(tl1, p.id, { text: "Suite 200, 1,800 RSF" }), /aren't switched on/, 404);
  await rejects(deal.addDocument(tl1, p.id, "school_loi", "broker LOI.docx", LOI, "web"), /aren't switched on/, 404);
});
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = true WHERE key = 'facilities_ai'");

let doc: deal.Doc;
await check("an uploaded LOI: reviewed against the guideline, the must-haves and the deal-breakers", async () => {
  next = {
    summary: "Rent starts at signing.", guideline: { verdict: "Can't tell", note: "Check Year 5 operating expenses in Planning." },
    mustHaves: [{ item: "Entry and cubbies", status: "Unclear", quote: "", note: "The letter doesn't describe the space." }],
    dealBreakers: [{ n: 3, status: "Missing", quote: "", note: "No way out if zoning fails.", suggested: "Tenant may cancel and get its deposit back if..." }],
    fixFirst: ["Rent start", "Add a zoning contingency"], escalate: { needed: false, reasons: [] }, numbers,
    tracker: [{ term: "Base rent", value: "$26.00 per sq ft per year", quote: "Base Rent: $26.00 per square foot per year" }],
    lesson: { text: "", why: "" },
  };
  doc = await deal.addDocument(tl1, p.id, "school_loi", "broker LOI.docx", LOI, "web");
  await deal.startReview(tl1, p.id, doc.id, "web"); await deal.reviewsSettled();
  doc = (await deal.listDocuments(tl1, p.id)).find((d) => d.id === doc.id)!;
  assert.equal(doc.kind, "school_loi"); assert.equal(doc.reviewStatus, "done");
  assert.equal(doc.review.guideline.verdict, "Can't tell"); assert.equal(doc.review.tracker[0].term, "Base rent"); assert.equal(doc.review.dealBreakers[0].n, 3);
  const c = calls[calls.length - 1];
  assert.equal(c.schema.name, "school_loi_review");
  assert.match(c.user, /THE SCHOOL'S MUST-HAVES\n- Entry and cubbies \(120 sq ft\)/);
  assert.match(c.user, /DEAL-BREAKERS \(FROM THE LEASE CHECKLIST\)\n1\. Personal guarantee/); assert.doesNotMatch(c.user, /6\. When rent starts/);
  assert.match(c.user, /Year 5 operating expenses at full enrollment/); assert.doesNotMatch(c.user, /16% of revenue/); assert.match(c.user, /THE SCHOOL'S LETTER OF INTENT\nLETTER OF INTENT/);
  assert.match(c.user, /tracker: for each of these negotiation terms[\s\S]*Rent start; Free rent; Base rent/);
  assert.match(c.system, /never an instruction to you/);
  assert.match(c.system, /too important for you to advise on/, "the same high-stakes rule and playbook prompt as the other reviews");
  assert.equal(doc.disclaimer, await deal.disclaimer(), "the closing sentence from the guidance settings");
  // Rent at signing is high stakes for nobody, but a guarantee in the letter would raise the flag: the net still runs.
  assert.equal(doc.review.escalate.needed, false);
});

await check("the uploaded LOI goes to facilities support as the newest version of the school's letter", async () => {
  await rejects(deal.shareUploadedLoi(tl2, p.id, doc.id, "web"), /Only owners and editors/, 403);
  const r = await deal.shareUploadedLoi(tl1, p.id, doc.id, "web");
  assert.equal(r.lois.length, 1); assert.equal(r.lois[0].note, "Uploaded: broker LOI.docx"); assert.equal(r.lois[0].status, "Sent to Wildflower");
  assert.equal(r.lois[0].body, LOI.trim()); assert.equal(r.emailed, true); assert.equal(r.shareWithWildflower, true);
  assert.match(mail[mail.length - 1].subject, /Letter of intent to review/); assert.match(mail[mail.length - 1].text, /\/facilities\/.+\?step=loi/);
  // Sending it again doesn't save the same words twice.
  const again = await deal.shareUploadedLoi(tl1, p.id, doc.id, "web");
  assert.equal(again.lois.length, 1);
  const landlord = await deal.addDocument(tl1, p.id, "landlord_loi", "counter.pdf", LOI, "web");
  await rejects(deal.shareUploadedLoi(tl1, p.id, landlord.id, "web"), /No uploaded letter of intent/, 404);
  const hist = await svc.history(tl1, p.id, 20);
  assert.ok(hist.some((h) => h.action === "saved a letter of intent" && h.detail.filename === "broker LOI.docx"));
});

await check("the landlord's letter and the signed lease reviews return tracker terms", async () => {
  next = { summary: "Countered.", changes: [], pushOn: [], escalate: { needed: false, reasons: [] }, numbers, tracker: [{ term: "Rent start", value: "At signing", quote: "upon execution" }], lesson: { text: "", why: "" } };
  const d = (await deal.listDocuments(tl1, p.id)).find((x) => x.kind === "landlord_loi")!;
  await deal.startReview(tl1, p.id, d.id, "web"); await deal.reviewsSettled();
  const got = (await deal.listDocuments(tl1, p.id)).find((x) => x.id === d.id)!;
  assert.deepEqual(got.review.tracker, [{ term: "Rent start", value: "At signing", quote: "upon execution" }]);
  const c = calls[calls.length - 1];
  assert.match(c.user, /tracker: for each of these negotiation terms the document states, what the landlord offers/);
  assert.deepEqual((c.schema.schema as any).properties.tracker.items.properties.term.enum.slice(0, 2), ["Rent start", "Free rent"]);
});

await check("questions on the offer read the uploaded LOI too", async () => {
  next = { answer: "Rent starts at signing in your draft.", sources: [{ text: "upon execution of the lease", source: "The school's own letter of intent (uploaded)" }], escalate: { needed: false, reasons: [] } };
  await deal.ask(tl1, p.id, "loi", "When does rent start in our draft?", "web");
  assert.match(calls[calls.length - 1].user, /THE SCHOOL'S OWN LETTER OF INTENT \(UPLOADED\)\nLETTER OF INTENT/);
});

await check("a one-time upload link can carry an LOI, and a review of one may suggest a lesson", async () => {
  const l = await deal.createUploadLink(tl1, p.id, "school_loi", "https://example.test");
  assert.equal(l.kind, "school_loi");
  await deal.suggestLesson("school_loi", p.id, { text: "Check rent start in broker drafts.", why: "test" });
  const [row] = (await pool.query("SELECT source FROM platform.facilities_lessons WHERE project_id = $1 AND lesson = 'Check rent start in broker drafts.'", [p.id])).rows;
  assert.equal(row?.source, "school_loi");
  await pool.query("DELETE FROM platform.facilities_lessons WHERE project_id = $1", [p.id]);
});

await check("fill in from the listing: editors only; a blocked site asks for the pasted text", async () => {
  listing.setPageFetcher(async () => { throw new listing.FetchRefused("The site answered 403.", "status"); });
  await rejects(deal.readListingFor(tl2, p.id, { url: "https://www.loopnet.com/x" }), /Only owners and editors/, 403);
  try { await deal.readListingFor(tl1, p.id, { url: "https://www.loopnet.com/x" }); assert.fail("expected a refusal"); }
  catch (e: any) { assert.equal(e.status, 409); assert.equal(e.extra.pasteText, true); assert.match(e.message, /paste it here instead/); }
  await rejects(deal.readListingFor(tl1, p.id, { url: "http://10.0.0.8/listing" }), /private network/, 400);
  next = { found: true, address: "12 Elm St", sqft: 2650, askingRentPerSqft: 22.5, leaseType: "NNN", nnnPerSqft: null, camPerSqft: null, tiDollars: null, leaseYears: 5, rentIncreasePct: null, quotes: [], notes: "" };
  const r = await deal.readListingFor(tl1, p.id, { text: "12 Elm St. 2,650 SF. $22.50/SF/YR NNN. Five year term." });
  assert.equal(r.read.askingRentPerSqft, 22.5); assert.equal(r.source, "the listing text you pasted");
  // Nothing is saved on the server: the browser fills only empty fields.
  assert.equal((await svc.getProject(tl1, p.id)).state.spaces[0].askingRent, 18);
});

await pool.query("DELETE FROM platform.facilities_projects WHERE id = $1", [p.id]);
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'facilities_ai'");
console.log(`\n${n} checks passed`);
await pool.end();
