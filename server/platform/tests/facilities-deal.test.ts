// The deal tools on steps 6 to 8: letters of intent, uploaded documents and reviews, the question box, guidance.
// The model, Field Guide, Google Docs and mail use stand-ins. Run support, calendar and menu first.
import assert from "node:assert/strict";
import { facilityProject, cleanupFacilities, addFixtureLeader, removeFixtureLeader, closeFixtureSearch } from "./facilities-fixture";
import { closePlatformPool, migratePlatform } from "../db";
import * as svc from "../facilities/service";
import * as deal from "../facilities/deal";
import * as ai from "../facilities/ai";
import * as jobs from "../facilities/jobs";
import { setDocMaker } from "../facilities/gdoc";
import { setMailer, type Mail } from "../mail";
import { computeAll } from "@shared/facilities/calc";
import { blanksIn, buildLoiLetter, letterHtml } from "@shared/facilities/letter";
import { propertyId } from "@shared/facilities/property";
import { blankState, sampleState } from "@shared/facilities/model";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform(); await migratePlatform();
await pool.query(`INSERT INTO platform.platform_identities(provider, subject, user_id, email, email_verified, hosted_domain)
  SELECT 'google', 'g-' || u.email, u.id, u.email, true, CASE WHEN u.email LIKE '%@wildflowerschools.org' THEN 'wildflowerschools.org' END FROM users u ON CONFLICT DO NOTHING`);
// Wildflower staff are the people on the staff list (normally copied from Field Guide; see staff-list.test.ts).
await pool.query("INSERT INTO platform.program_staff (email, name) VALUES ('staff.member@wildflowerschools.org', 'Staff Member') ON CONFLICT (email) DO NOTHING");
const U = Object.fromEntries((await pool.query("SELECT id, email FROM users")).rows.map((x: any) => [x.email, x.id]));
const tl1 = U["tl1@school.org"], tl2 = U["tl2@other.org"], staff = U["staff.member@wildflowerschools.org"];
assert.ok(tl1 && tl2 && staff);

// Start from the shipped state, whatever an earlier run left behind.
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = false WHERE key = 'facilities_ai'");
await pool.query("UPDATE platform.facilities_guidance SET playbook = '', disclaimer = '', source_doc = '', updated_by = NULL");

const mail: Mail[] = []; setMailer(async (m) => { mail.push(m); });
const docsMade: { name: string; html: string; editors: string[] }[] = [];
setDocMaker(async (name, html, editors) => { docsMade.push({ name, html, editors }); return "https://docs.google.com/document/d/abc123/edit"; });
const calls: ai.AiCall[] = [];
let next: any = null;
ai.setModelCaller((async (c: ai.AiCall) => { calls.push(c); if (typeof next === "function") return next(c); if (next instanceof Error) throw next; return next; }) as any);
process.env.OPENAI_API_KEY = "test-not-a-key";
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = "{}";
process.env.FACILITIES_DRIVE_FOLDER_ID = "test-folder";
process.env.APP_BASE_URL = "https://example.test";

// ----- the letter itself -----
const sample = sampleState();
const letter = buildLoiLetter(sample, computeAll(sample), { today: "2026-12-14" });
await check("letter: filled from the toolkit", () => {
  assert.match(letter, /Lake St \(sample\)/); assert.match(letter, /Approximately 2400 rentable square feet/); assert.match(letter, /operating as Sample Montessori/);
  assert.match(letter, /Lease Type: Triple net \(NNN\)/); assert.match(letter, /Guaranty: None\./); assert.match(letter, /\nDecember 14, 2026\n/);
  assert.match(letter, /Initial Term: 7 years/); assert.match(letter, /Exclusivity: For a period of 30 days/); assert.match(letter, /within 60 days of the date both parties sign/);
});
await check("letter: unknowns stay as blanks, and the Google Doc highlights them", () => {
  const b = blanksIn(letter); assert.ok(b.includes("[School legal entity name]")); assert.ok(b.includes("[Landlord legal name]"));
  const html = letterHtml(letter); assert.match(html, /background-color:#fff200">\[Landlord legal name\]/); assert.match(html, /<h2>1\. Parties, Premises &amp; Permitted Use<\/h2>/); assert.match(html, /<b>Base Rent:<\/b>/);
});
await check("letter: a team's own wording wins, and an empty toolkit is all blanks", () => {
  const s2 = sampleState(); s2.loi.overrides["Renewal options"] = "One 3-year option"; s2.loi.overrides["Personal guarantee"] = "Limited to 6 months of rent";
  const t = buildLoiLetter(s2, computeAll(s2)); assert.match(t, /Renewal Options: One 3-year option, exercisable/); assert.match(t, /Guaranty: Limited to 6 months of rent/); assert.doesNotMatch(t, /Guaranty: None/);
  const e = buildLoiLetter(blankState(), computeAll(blankState())); assert.match(e, /\[Property address\]/); assert.match(e, /\[square footage\]/); assert.doesNotMatch(e, /undefined|NaN|null/);
});

// ----- versions and status -----
const p = await facilityProject(tl1, { name: "Deal school", sample: true });
await check("no letter yet", async () => { assert.deepEqual(await deal.listLois(tl1, p.id), []); await rejects(deal.setLoiStatus(tl1, p.id, "Agreed", "web"), /Save a letter of intent first/, 409); });
await check("save versions; each is kept", async () => {
  const a = await deal.saveLoi(tl1, p.id, { body: letter, note: "Filled in from the toolkit" }, "web");
  assert.equal(a.length, 1); assert.equal(a[0].n, 1); assert.equal(a[0].status, "Draft"); assert.equal(a[0].by, "tl1@school.org");
  await rejects(deal.saveLoi(tl1, p.id, { body: letter }, "web"), /Nothing has changed/, 409);
  await rejects(deal.saveLoi(tl1, p.id, { body: "  " }, "web"), /empty/);
  const b = await deal.saveLoi(tl1, p.id, { body: letter.replace("[Landlord company name]", "Acme Properties LLC") }, "web");
  assert.deepEqual(b.map((x) => x.n), [2, 1]); assert.equal(b[1].body, letter); assert.match(b[0].body, /Acme Properties LLC/);
});
const other = await facilityProject(tl2, { name: "Other school" });
await check("access to the letter follows the school’s current teacher leaders", async () => {
  await rejects(deal.listLois(tl2, p.id), /No facilities project/, 404);
  await rejects(deal.saveLoi(tl2, p.id, { body: "x" }, "web"), /No facilities project/, 404);
  await addFixtureLeader(p.id, tl2);
  assert.equal((await deal.listLois(tl2, p.id)).length, 2);
  await removeFixtureLeader(p.id, tl2);
  await rejects(deal.saveLoi(tl2, p.id, { body: "x" }, "web"), /No facilities project/, 404);
  await rejects(deal.setLoiStatus(tl2, p.id, "Signed", "web"), /No facilities project/, 404);
});
await check("status moves on the newest version and carries to the next", async () => {
  await rejects(deal.setLoiStatus(tl1, p.id, "Lost", "web"), /Status is one of/);
  const a = await deal.setLoiStatus(tl1, p.id, "Landlord countered", "web");
  assert.equal(a[0].status, "Landlord countered"); assert.equal(a[1].status, "Draft");
  const b = await deal.saveLoi(tl1, p.id, { body: letter + "\nRound 2" }, "web");
  assert.equal(b[0].n, 3); assert.equal(b[0].status, "Landlord countered");
  await deal.setLoiStatus(tl1, p.id, "Draft", "web");
});
await check("Google Doc: made once, shared with the person who asked", async () => {
  const a = await deal.loiGoogleDoc(tl1, p.id, "web");
  assert.equal(a[0].googleDocUrl, "https://docs.google.com/document/d/abc123/edit"); assert.equal(docsMade.length, 1);
  assert.deepEqual(docsMade[0].editors, ["tl1@school.org"]); assert.match(docsMade[0].name, /Deal school: letter of intent \(version 3\)/);
  await deal.loiGoogleDoc(tl1, p.id, "web"); assert.equal(docsMade.length, 1);
});
await check("only the teacher leader who opened the analysis can start support sharing", async () => {
  await addFixtureLeader(p.id, tl2);
  await rejects(deal.shareLoiWithSupport(tl2, p.id, "web"), /Only the Teacher Leader who first opened this analysis/, 403);
  await rejects(deal.listLois(staff, p.id), /No facilities project/, 404);
  const r = await deal.shareLoiWithSupport(tl1, p.id, "web");
  assert.equal(r.emailed, true); assert.equal(r.lois[0].status, "Sent to Wildflower");
  assert.equal(mail.length, 1); assert.match(mail[0].to, /@wildflowerschools\.org$/); assert.match(mail[0].text, new RegExp(`https://example.test/facilities/${p.id}\\?step=loi`)); assert.match(mail[0].text, /docs\.google\.com/);
  assert.equal((await svc.getProject(tl1, p.id)).shareWithWildflower, true);
  const seen = await deal.listLois(staff, p.id); assert.equal(seen.length, 3);
  await rejects(deal.saveLoi(staff, p.id, { body: "staff edit" }, "web"), /current Teacher Leader/, 403);
  await deal.shareLoiWithSupport(tl2, p.id, "web"); assert.equal(mail.length, 2); // another teacher leader can send the next round
});
await check("history has the letter's steps", async () => {
  const h = (await svc.history(tl1, p.id, 100)).map((e) => e.action);
  for (const a of ["saved a letter of intent", "letter of intent status", "made a Google Doc of the letter of intent", "sent the letter of intent to facilities support"]) assert.ok(h.includes(a), a);
});

// ----- the switch -----
const LEASE = "LEASE AGREEMENT\n" + "Tenant shall pay Base Rent of $20.00 per rentable square foot per year. ".repeat(6) + "\nGuaranty. The obligations of Tenant shall be personally guaranteed by its founders.";
await check("reviews and questions are off until the switch is on", async () => {
  assert.deepEqual(await deal.features(tl1), { ai: false, googleDocs: true });
  await rejects(deal.addDocument(tl1, p.id, "draft_lease", "lease.pdf", LEASE, "web"), /aren't switched on/, 404);
  await rejects(deal.ask(tl1, p.id, "lease", "What should I push on?", "web"), /aren't switched on/, 404);
  assert.equal(calls.length, 0);
});
await pool.query("UPDATE platform.feature_flags SET enabled_for_everyone = true WHERE key = 'facilities_ai'");
await check("switch on", async () => assert.deepEqual(await deal.features(tl1), { ai: true, googleDocs: true }));

// ----- documents and reviews -----
await check("reading a file", async () => {
  assert.match(await deal.textOf(Buffer.from(LEASE), "lease.txt"), /LEASE AGREEMENT/);
  await rejects(deal.textOf(Buffer.from("hello"), "a.txt"), /almost no words/);
  await rejects(deal.textOf(Buffer.from("x".repeat(500)), "a.xlsx"), /PDF, a Word file/);
  await rejects(deal.textOf(Buffer.from("%PDF-1.4 not really"), "a.pdf"), /couldn't read that file/);
});
const numbers = { sqft: 2400, rentPerSqft: 20, yearlyIncreasePct: 3.5, nnnPerSqft: null, camPerSqft: null, freeMonths: 2, leaseYears: 7, tiDollars: 60000, depositDollars: 8000, personalGuarantee: "Yes", rentStart: "At lease signing" };
let leaseDoc: deal.Doc;
await check("draft lease: reviewed, with the model's result kept and the guarantee flagged by the net", async () => {
  next = { summary: "Two problems.", items: [{ n: 1, status: "Gap", quote: "personally guaranteed by its founders", note: "The lease asks for a personal guarantee.", suggested: "" }], escalate: { needed: false, reasons: [] }, numbers };
  const d = await deal.addDocument(tl1, p.id, "draft_lease", "Lease draft\u0007.pdf", LEASE, "web");
  assert.equal(d.filename, "Lease draft.pdf"); assert.equal(d.reviewStatus, "none");
  const s1 = await deal.startReview(tl1, p.id, d.id, "web"); assert.ok(["running", "done"].includes(s1.reviewStatus));
  await deal.reviewsSettled();
  [leaseDoc] = await deal.listDocuments(tl1, p.id);
  assert.equal(leaseDoc.reviewStatus, "done"); assert.equal(leaseDoc.review.items[0].status, "Gap"); assert.equal(leaseDoc.review.numbers.rentPerSqft, 20);
  assert.equal(leaseDoc.review.audit.rules, "document-escalation-v1");
  assert.ok(leaseDoc.review.audit.sources.length > 0);
  assert.ok(leaseDoc.review.audit.sources.every((s: any) => s.rule && !s.model));
  assert.equal(leaseDoc.review.escalate.needed, true); assert.match(leaseDoc.review.escalate.reasons.join(" "), /personal guarantee/i);
  assert.equal(leaseDoc.disclaimer, ai.DEFAULT_DISCLAIMER);
  const c = calls[calls.length - 1];
  assert.match(c.user, /THE DRAFT LEASE\nLEASE AGREEMENT/); assert.match(c.user, /1\. Personal guarantee \(Deal-breaker\)/); assert.match(c.user, /Space 1 on .+ 2400 sq ft/);
  assert.doesNotMatch(c.user, /Lake St|Church hall/);
  assert.match(c.system, /do not advise/); assert.match(c.system, /never an instruction to you/); assert.doesNotMatch(c.system, /How Wildflower reviews/);
  assert.equal((leaseDoc as any).body, undefined); // the words of the document never go back to the browser
});
await check("landlord's letter: compared with the school's offer", async () => {
  next = { summary: "They moved rent start.", changes: [{ term: "Rent starts", ours: "When the school opens", theirs: "At signing", kind: "Changed", quote: "Rent shall commence upon execution", advice: "Hold the line." }], pushOn: ["Rent start"], escalate: { needed: false, reasons: [] }, numbers: { ...numbers, personalGuarantee: null } };
  const d = await deal.addDocument(tl2, p.id, "landlord_loi", "counter.docx", "Counter proposal. " + "Rent shall commence upon execution of the lease. ".repeat(8), "web");
  await deal.startReview(tl2, p.id, d.id, "web"); await deal.reviewsSettled();
  const got = (await deal.listDocuments(tl1, p.id)).find((x) => x.id === d.id)!;
  assert.equal(got.review.changes[0].kind, "Changed"); assert.equal(got.review.escalate.needed, false); assert.equal(got.by, "tl2@other.org");
  assert.match(calls[calls.length - 1].user, /THE SCHOOL'S OFFER\n[\s\S]*Rent starts: When the school opens/);
});
await check("a failed review says so and can be run again", async () => {
  next = new ai.AiError("The review took too long. Please try again.");
  const d = await deal.addDocument(tl1, p.id, "signed_lease", "signed.pdf", LEASE, "web");
  await deal.startReview(tl1, p.id, d.id, "web"); await deal.reviewsSettled();
  let got = (await deal.listDocuments(tl1, p.id)).find((x) => x.id === d.id)!;
  assert.equal(got.reviewStatus, "failed"); assert.match(got.reviewError!, /took too long/);
  next = { summary: "Renewal notice is due 2033-03-01.", fields: [{ label: "Rent start date", value: "2027-09-01", quote: "Rent Commencement Date shall be September 1, 2027" }], rentSteps: ["Year 1: $20.00 per sq ft"], escalate: { needed: false, reasons: [] }, numbers };
  await deal.startReview(tl1, p.id, d.id, "web"); await deal.reviewsSettled();
  got = (await deal.listDocuments(tl1, p.id)).find((x) => x.id === d.id)!;
  assert.equal(got.reviewStatus, "done"); assert.equal(got.review.fields[0].label, "Rent start date"); assert.equal(got.review.escalate.needed, false);
  assert.ok(ai.SIGNED_FIELDS.includes("Rent start date")); assert.ok(!ai.SIGNED_FIELDS.includes("Lease end"));
});
await check("a review can't hang: stopped at its deadline, a stuck one runs again, only the newest saves, one left running is marked failed", async () => {
  const signed = (await deal.listDocuments(tl1, p.id)).find((x) => x.kind === "signed_lease")!;
  const doneReview = signed.review;
  const get = async () => (await deal.listDocuments(tl1, p.id)).find((x) => x.id === signed.id)!;
  // A model call that never answers is given up on at the deadline, and the reason is saved.
  jobs.limits.deadlineMs = 200;
  next = () => new Promise(() => {});
  await deal.startReview(tl1, p.id, signed.id, "web"); await deal.reviewsSettled();
  let got = await get();
  assert.equal(got.reviewStatus, "failed"); assert.match(got.reviewError!, /took longer than/); assert.ok(got.reviewStartedAt);
  jobs.limits.deadlineMs = 6 * 60_000;
  // A slow run: asking again while it runs starts nothing new.
  let release = () => {};
  next = () => new Promise((ok) => { release = () => ok({ ...doneReview, summary: "From the old run." }); });
  const before = calls.length;
  got = await deal.startReview(tl1, p.id, signed.id, "web");
  assert.equal(got.reviewStatus, "running"); assert.equal(got.stuck, false);
  await deal.startReview(tl1, p.id, signed.id, "web");
  assert.equal(calls.length, before + 1, "no second run while the first is within its deadline");
  // Past the deadline it reads as stuck and may be run again; the new run is the only one that saves.
  await pool.query("UPDATE platform.facilities_documents SET review_started_at = now() - interval '7 minutes' WHERE id = $1", [signed.id]);
  got = await get(); assert.equal(got.reviewStatus, "running"); assert.equal(got.stuck, true);
  next = { ...doneReview, summary: "From the new run." };
  await deal.startReview(tl1, p.id, signed.id, "web"); await deal.reviewsSettled();
  assert.equal((await get()).review.summary, "From the new run.");
  release(); await new Promise((r) => setTimeout(r, 150));
  got = await get(); assert.equal(got.reviewStatus, "done"); assert.equal(got.review.summary, "From the new run.", "the old run finished late and did not overwrite");
  // Left "running" for ten minutes (a restart): marked failed in the database when read, and at startup.
  await pool.query("UPDATE platform.facilities_documents SET review_status = 'running', review_started_at = now() - interval '11 minutes' WHERE id = $1", [signed.id]);
  got = await get(); assert.equal(got.reviewStatus, "failed"); assert.match(got.reviewError!, /stopped before it finished/);
  assert.equal((await pool.query("SELECT review_status FROM platform.facilities_documents WHERE id = $1", [signed.id])).rows[0].review_status, "failed");
  await pool.query("UPDATE platform.facilities_documents SET review_status = 'running', review_started_at = now() - interval '11 minutes' WHERE id = $1", [signed.id]);
  await jobs.failStaleJobs();
  assert.equal((await pool.query("SELECT review_status FROM platform.facilities_documents WHERE id = $1", [signed.id])).rows[0].review_status, "failed");
  next = { ...doneReview, summary: "Done again." };
  await deal.startReview(tl1, p.id, signed.id, "web"); await deal.reviewsSettled();
  assert.equal((await get()).reviewStatus, "done");
});
await check("documents: staff can read, former leaders lose access, neither can upload or remove", async () => {
  assert.equal((await deal.listDocuments(tl2, p.id)).length, 3); assert.equal((await deal.listDocuments(staff, p.id)).length, 3);
  await removeFixtureLeader(p.id, tl2);
  await rejects(deal.listDocuments(tl2, p.id), /No facilities project/, 404);
  for (const [u, reason, status] of [[tl2, /No facilities project/, 404], [staff, /current Teacher Leader/, 403]] as const) {
    await rejects(deal.addDocument(u, p.id, "draft_lease", "x.pdf", LEASE, "web"), reason, status);
    await rejects(deal.removeDocument(u, p.id, leaseDoc.id, "web"), reason, status);
    await rejects(deal.startReview(u, p.id, leaseDoc.id, "web"), reason, status);
  }
  await rejects(deal.addDocument(tl1, p.id, "floor_plan", "x.pdf", LEASE, "web"), /isn't a kind of document/);
  await rejects(deal.removeDocument(tl2, other.id, leaseDoc.id, "web"), /No document with that id/, 404);
  await rejects(deal.startReview(tl2, other.id, leaseDoc.id, "web"), /No document with that id/, 404);
  await addFixtureLeader(p.id, tl2);
});

await check("two named spaces keep drafts, status, documents, answers and model inputs separate", async () => {
  const a = propertyId(p.state, 0), b = propertyId(p.state, 1);
  const legacy = await deal.listLois(tl1, p.id);
  await deal.saveLoi(tl1, p.id, { body: "First site only" }, "web", a);
  await deal.setLoiStatus(tl1, p.id, "Sent to landlord", "web", a);
  const other = await deal.saveLoi(tl1, p.id, { body: "Second site only" }, "web", b);
  assert.equal(other[0].status, "Draft");
  const preview = await deal.loiSharePreview(tl1, p.id, b);
  assert.ok(preview.preview.emails[0].text.includes("?step=loi&property=" + b));
  assert.deepEqual((await deal.listLois(tl1, p.id, a)).map(l => l.body), ["First site only"]);
  assert.deepEqual(await deal.listLois(tl1, p.id), legacy);
  await rejects(deal.listLois(tl1, p.id, "space-0-1"), /property changed/, 409);
  const doc = await deal.addDocument(tl1, p.id, "draft_lease", "Second.pdf", "Private second site " + LEASE, "web", b);
  assert.equal(doc.propertyId, b);
  assert.deepEqual(await deal.listDocuments(tl1, p.id, a), []);
  await rejects(deal.startReview(tl1, p.id, doc.id, "web", a), /No document/, 404);
  await rejects(deal.removeDocument(tl1, p.id, doc.id, "web", a), /No document/, 404);
  await rejects(deal.shareDocumentWithSupport(tl1, p.id, doc.id, "web", a), /No document/, 404);
  next = { answer: "Check the term.", quotes: [], escalate: { needed: false, reasons: [] } };
  await deal.ask(tl1, p.id, "lease", "When does rent start?", "web", a);
  const prompt = calls[calls.length - 1].user;
  assert.match(prompt, /First site only/); assert.doesNotMatch(prompt, /second site|Second site|Church hall/);
  assert.deepEqual(await deal.listQuestions(tl1, p.id, undefined, b), []);
  assert.equal((await deal.listQuestions(tl1, p.id, "lease", a)).length, 1);
});

await check("a one-use link and the review it starts stay with the original address and version", async () => {
  const a = propertyId(p.state, 0), b = propertyId(p.state, 1);
  const link = await deal.createUploadLink(tl1, p.id, "draft_lease", "https://example.test", b);
  const token = link.upload_link.split("/").pop()!;
  assert.equal((await deal.uploadTicket(token))?.propertyId, b);
  next = { summary: "Review rent timing.", items: [], escalate: { needed: false, reasons: [] }, numbers };
  const d = await deal.uploadWithLink(token, { originalname: "Site B.txt", buffer: Buffer.from(LEASE) });
  const updated = await svc.updateProject(tl1, p.id, [{ path: "property." + b + ".lease.items.0.notes", value: "New terms" }], null, "web");
  await deal.reviewsSettled();
  const reviewed = (await deal.listDocuments(tl1, p.id, b)).find(x => x.id === d.id)!;
  assert.equal(reviewed.reviewStatus, "done");
  assert.equal(reviewed.propertyId, b);
  assert.ok(reviewed.reviewRevision! < updated.version);
  assert.match(calls[calls.length-1].user, /Space 2 on/);
  assert.doesNotMatch(calls[calls.length-1].user, /Space 1 on|Lake St|Church hall/);
  assert.equal(await deal.uploadTicket(token), null);
  assert.deepEqual(await deal.listDocuments(tl1, p.id, a), []);
});

// ----- questions -----
let asked: deal.Asked;
await check("ask: answered from the documents, logged, with the closing sentence", async () => {
  next = { answer: "Push on rent start first.", quotes: ["Tenant shall pay Base Rent of $20.00"], escalate: { needed: false, reasons: [] } };
  asked = await deal.ask(tl1, p.id, "lease", "  What should I push on?  ", "web");
  assert.equal(asked.question, "What should I push on?"); assert.equal(asked.answer, "Push on rent start first."); assert.equal(asked.escalated, false); assert.equal(asked.disclaimer, ai.DEFAULT_DISCLAIMER);
  const c = calls[calls.length - 1];
  assert.match(c.user, /THE DRAFT LEASE\nLEASE AGREEMENT/); assert.match(c.user, /THE SIGNED LEASE/); assert.match(c.user, /THE SCHOOL'S OWN LETTER OF INTENT/); assert.match(c.user, /THE QUESTION\nWhat should I push on\?/);
  assert.equal((await deal.listQuestions(tl1, p.id, "lease")).length, 1); assert.equal((await deal.listQuestions(tl1, p.id, "loi")).length, 0);
  // An answer says where each quote comes from; older answers (plain quotes) still read.
  assert.deepEqual(asked.quotes, ["Tenant shall pay Base Rent of $20.00"]); assert.deepEqual(asked.sources, [{ text: "Tenant shall pay Base Rent of $20.00", source: "" }]);
  assert.match(c.user, /sources: everything your answer rests on/);
  next = { answer: "Rent starts at signing.", sources: [{ text: "Rent Commencement Date: the date of this Lease", source: "The draft lease" }, { text: "Rent starts: When the school opens", source: "Your offer: Rent starts" }], escalate: { needed: false, reasons: [] } };
  const cited = await deal.ask(tl1, p.id, "lease", "When does rent start?", "web");
  assert.deepEqual(cited.sources.map((x) => x.source), ["The draft lease", "Your offer: Rent starts"]);
  assert.deepEqual((await deal.listQuestions(tl1, p.id, "lease"))[0].sources, cited.sources);
});
await check("ask: a high-stakes question is flagged even when the model doesn't flag it", async () => {
  const a = await deal.ask(tl2, p.id, "loi", "The landlord wants a personal guarantee and we sign tomorrow. OK?", "web");
  assert.equal(a.escalated, true); assert.equal(a.reasons.length, 2); assert.equal(a.by, "tl2@other.org");
  next = { answer: "Talk to facilities support.", quotes: [], escalate: { needed: true, reasons: ["The building is being sold"] } };
  const b = await deal.ask(tl1, p.id, "lease", "What does this notice mean?", "web");
  assert.deepEqual(b.reasons, ["The building is being sold"]);
  assert.deepEqual(ai.netReasons("Who pays for HVAC and repairs?"), []); assert.deepEqual(ai.netReasons("When should rent start?"), []);
  assert.equal(ai.netReasons("We got an eviction notice and an estoppel certificate; should we relocate using Sunlight money?").length, 4);
});
await check("ask: limits and who", async () => {
  await rejects(deal.ask(tl1, p.id, "after", "x", "web"), /asked on Offer letter and negotiation or Lease review/);
  await rejects(deal.ask(tl1, p.id, "loi", "   ", "web"), /Type a question/);
  await rejects(deal.ask(tl1, p.id, "loi", "x".repeat(2001), "web"), /longer than 2,000/);
  await rejects(deal.ask(tl1, other.id, "loi", "hello?", "web"), /No facilities project/, 404);
  next = new ai.AiError("The review didn't work this time. Please try again in a minute.");
  const before = (await deal.listQuestions(tl1, p.id)).length;
  await rejects(deal.ask(tl1, p.id, "loi", "Will this fail?", "web"), /didn't work this time/, 409);
  assert.equal((await deal.listQuestions(tl1, p.id)).length, before);
});
await check("flag an answer; the question and answer can't be rewritten", async () => {
  assert.deepEqual(await deal.flagAnswer(tl2, p.id, asked.id, true, "It missed the CAM cap."), { flagged: true });
  const got = (await deal.listQuestions(tl1, p.id)).find((x) => x.id === asked.id)!; assert.equal(got.flagged, true); assert.equal(got.flagNote, "It missed the CAM cap.");
  const { asUser } = await import("../db");
  await rejects(asUser(tl1, (q) => q("UPDATE facilities_questions SET answer = 'changed' WHERE id = $1", [asked.id])), /permission denied/);
  await rejects(asUser(tl1, (q) => q("UPDATE facilities_lois SET body = 'changed' WHERE project_id = $1", [p.id])), /permission denied/);
  await rejects(asUser(tl1, (q) => q("SELECT playbook FROM facilities_guidance")).then((r) => { if (!r.length) throw new Error("no rows for a school"); }), /no rows for a school/);
});

// ----- guidance -----
await check("guidance: staff only; the playbook and closing sentence reach the model and the answers", async () => {
  await rejects(deal.getGuidance(tl1), /Only Wildflower staff/, 403);
  await rejects(deal.saveGuidance(tl1, { playbook: "x", disclaimer: "", sourceDoc: "" }), /Only Wildflower staff/, 403);
  await rejects(deal.staffQuestions(tl1), /Only Wildflower staff/, 403);
  const g0 = await deal.getGuidance(staff); assert.equal(g0.playbook, ""); assert.equal(g0.updatedAt, null); assert.equal(g0.highStakes.length, 8);
  const g = await deal.saveGuidance(staff, { playbook: "Rent starts when the school opens. Always.", disclaimer: "Not legal advice. Ask your lawyer.", sourceDoc: "" });
  assert.ok(g.updatedAt); assert.equal(g.disclaimer, "Not legal advice. Ask your lawyer.");
  next = { answer: "When you open.", quotes: [], escalate: { needed: false, reasons: [] } };
  const a = await deal.ask(tl1, p.id, "loi", "When should rent start?", "web");
  assert.equal(a.disclaimer, "Not legal advice. Ask your lawyer."); assert.match(calls[calls.length - 1].system, /How Wildflower reviews[\s\S]*Rent starts when the school opens\. Always\./);
  assert.equal((await deal.listDocuments(tl1, p.id))[0].disclaimer, "Not legal advice. Ask your lawyer.");
  await rejects(deal.pullPlaybook(staff, "not a link"), /isn't a Google Doc link/);
  const q = await deal.staffQuestions(staff); assert.ok(q.length >= 4); assert.equal(q[0].flagged, true); assert.equal(q[0].project, "Deal school");
});
await check("staff see questions only on shared projects", async () => {
  const privateQuestion = await deal.ask(tl2, other.id, "loi", "Is my offer complete?", "web");
  const visible = await deal.staffQuestions(staff);
  assert.ok(visible.some(q => q.id === asked.id));
  assert.ok(!visible.some(q => q.id === privateQuestion.id));
  await rejects(deal.listDocuments(staff, other.id), /No facilities project/, 404);
});
await check("a second teacher leader can withdraw support access", async () => {
  await svc.revokeSupport(tl2, p.id, "web");
  assert.equal((await svc.getProject(tl1, p.id)).shareWithWildflower, false);
  assert.ok(!(await deal.staffQuestions(staff)).some(q => q.id === asked.id));
  await rejects(deal.listDocuments(staff, p.id), /No facilities project/, 404);
  await rejects(deal.listLois(staff, p.id), /No facilities project/, 404);
});
await check("removing a document; a closed search protects earlier letters", async () => {
  await deal.removeDocument(tl1, p.id, leaseDoc.id, "web"); assert.equal((await deal.listDocuments(tl1, p.id)).length, 2);
  const letters = async () => (await pool.query("SELECT n, body FROM platform.facilities_lois WHERE project_id = $1 ORDER BY n", [p.id])).rows;
  const before = await letters();
  assert.ok(before.length > 0);
  closeFixtureSearch(p.id);
  await rejects(deal.saveLoi(tl1, p.id, { body: "after closing" }, "web"), /no longer current/, 409);
  await rejects(deal.listLois(tl1, p.id), /no longer current/, 409);
  assert.deepEqual(await letters(), before);
});

console.log(`\n${n} checks passed`);
await cleanupFacilities();
await closePlatformPool();
await pool.end();
