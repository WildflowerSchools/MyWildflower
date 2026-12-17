// The deal filling itself in: listings, the landlord's letter, an uploaded LOI and the signed lease fill only empty
// fields, tagged with their source; the tracker keeps its rounds; what to ask for is checked by running the numbers.
// Run: npx tsx shared/facilities/dealFlow.test.ts
import assert from "node:assert/strict";
import { aiConfirm, aiFill, aiMark } from "./aiMarks";
import { computeAll } from "./calc";
import { applyChanges, normalizeState } from "./changes";
import * as D from "./dealFlow";
import { blankState, sampleState } from "./model";

let n = 0;
const check = (name: string, fn: () => void) => { fn(); n++; console.log("ok", name); };

const listing: D.ListingRead = {
  found: true, address: "12 Elm St", sqft: 2650.4, askingRentPerSqft: 22.5, leaseType: "NNN", nnnPerSqft: 4.25, camPerSqft: null,
  tiDollars: 40000, leaseYears: 5, rentIncreasePct: 3, quotes: [{ field: "askingRentPerSqft", quote: "$22.50/SF/YR NNN" }], notes: "",
};

check("listing: a new space on Search and screen, every field tagged with the listing and its words", () => {
  const s = blankState();
  const ch = D.listingFills(listing, 0, { source: "the listing at loopnet.com", on: "search" });
  const t = applyChanges(s, [...aiFill(s, ch), ...D.listingLinkChange(s, 0, "https://www.loopnet.com/x")]);
  assert.equal(t.spaces[0].address, "12 Elm St"); assert.equal(t.spaces[0].sqft, 2650); assert.equal(t.spaces[0].askingRent, 22.5);
  assert.equal(t.spaces[0].leaseType, "NNN"); assert.equal(t.spaces[0].nnn, 4.25); assert.equal(t.spaces[0].cam, null); assert.equal(t.spaces[0].ti, 40000);
  assert.equal(t.spaces[0].rentIncrease, 0.03); assert.equal(t.spaces[0].rentOffered, null, "on Search and screen the offer is left to the landlord");
  assert.equal(t.spaces[0].link, "https://www.loopnet.com/x"); assert.equal(aiMark(t, "spaces.0.link"), null, "the team gave the link");
  assert.match(aiMark(t, "spaces.0.askingRent")!.source, /loopnet\.com, read by AI: "\$22\.50\/SF\/YR NNN"/);
  assert.equal(aiMark(t, "spaces.0.askingRent")!.confirmed, false);
});

check("listing: on Can we afford this space? only empty fields fill, and the asking rent is the offered rent", () => {
  const s = sampleState(); // space 1 has its numbers
  s.spaces[0].ti = null; s.spaces[0].rentOffered = null;
  const ch = aiFill(s, D.listingFills(listing, 0, { source: "the listing text you pasted", on: "afford" }));
  const t = applyChanges(s, ch);
  assert.equal(t.spaces[0].sqft, s.spaces[0].sqft, "a filled field is left alone"); assert.equal(t.spaces[0].address, s.spaces[0].address);
  assert.equal(t.spaces[0].ti, 40000); assert.equal(t.spaces[0].rentOffered, 22.5);
  assert.equal(aiMark(t, "spaces.0.sqft"), null); assert.ok(aiMark(t, "spaces.0.rentOffered"));
  // Nonsense numbers are dropped, not filled.
  const bad = D.listingFills({ ...listing, sqft: -4, askingRentPerSqft: 1e9, leaseType: "Weird" as any }, 1, { source: "x", on: "search" });
  assert.ok(!bad.some((f) => /sqft|askingRent|leaseType/.test(f.path)));
});

check("landlord's letter: its terms fill the space's empty fields only", () => {
  const s = sampleState(); s.spaces[0].ti = null; s.spaces[0].deposit = null; s.spaces[0].personalGuarantee = "";
  const nums = { sqft: 9999, rentPerSqft: 21, yearlyIncreasePct: 3.5, nnnPerSqft: null, camPerSqft: null, freeMonths: 1, leaseYears: 10, tiDollars: 55000, depositDollars: 7000, personalGuarantee: "Yes" as const };
  const t = applyChanges(s, aiFill(s, D.letterFills(nums, 0, "the landlord's letter (counter.pdf), read by AI")));
  assert.equal(t.spaces[0].sqft, s.spaces[0].sqft); assert.equal(t.spaces[0].ti, 55000); assert.equal(t.spaces[0].deposit, 7000); assert.equal(t.spaces[0].personalGuarantee, "Yes");
  assert.match(aiMark(t, "spaces.0.ti")!.source, /counter\.pdf/);
});

check("tracker: a document fills empty cells, tagged; unknown or repeated terms are skipped", () => {
  const s = sampleState();
  s.loi.tracker[0].response = "At signing (typed by the team)";
  const rows = [{ term: "Rent start", value: "At lease signing", quote: "Rent shall commence upon execution" }, { term: "Base rent", value: "$20.00 per sq ft", quote: "Base Rent: $20.00" }, { term: "Base rent", value: "$1", quote: "" }, { term: "Parking", value: "2 spaces", quote: "" }];
  const t = applyChanges(s, D.trackerDocChanges(s, rows, "response", "the landlord's letter (counter.pdf)"));
  assert.equal(t.loi.tracker[0].response, "At signing (typed by the team)", "a typed cell is left alone");
  assert.equal(t.loi.tracker[2].response, "$20.00 per sq ft");
  assert.match(aiMark(t, "loi.tracker.2.response")!.source, /counter\.pdf\), read by AI: "Base Rent: \$20\.00"/);
  assert.ok(D.trackerColumnBusy(s, rows, "response"));
  assert.ok(!D.trackerColumnBusy(blankState(), rows, "response"));
});

check("tracker: a new round keeps the old one in the history and fills the cleared cells", () => {
  let s = sampleState();
  s = applyChanges(s, [{ path: "loi.tracker.0.asked", value: "When the school opens" }, { path: "loi.tracker.0.agreed", value: "" }]);
  s = applyChanges(s, D.trackerDocChanges(s, [{ term: "Rent start", value: "At signing", quote: "upon execution" }], "response", "letter 1"));
  assert.equal(D.currentRound(s), 1);
  const second = [{ term: "Rent start", value: "60 days after signing", quote: "sixty (60) days" }];
  assert.ok(D.trackerColumnBusy(s, second, "response"));
  s = applyChanges(s, D.trackerDocChanges(s, second, "response", "letter 2", { newRound: true }));
  assert.equal(D.currentRound(s), 2);
  const r = D.rounds(s);
  assert.equal(r.length, 1); assert.equal(r[0].round, 1);
  assert.deepEqual(r[0].rows.map((x) => [x.term, x.asked, x.response]), [["Rent start", "When the school opens", "At signing"]]);
  assert.equal(s.loi.tracker[0].asked, "", "What we asked starts again for the next round");
  assert.equal(s.loi.tracker[0].response, "60 days after signing");
  assert.match(aiMark(s, "loi.tracker.0.response")!.source, /letter 2/);
  // The history survives a reload; an old project without one gets an empty history.
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s))).loi.history, s.loi.history);
  const old: any = JSON.parse(JSON.stringify(sampleState())); delete old.loi.history;
  assert.deepEqual(normalizeState(old).loi.history, []);
});

check("tracker: What we asked comes from Your offer (the team's wording first), with no AI tag", () => {
  const s = sampleState(); const c = computeAll(s);
  const asked = D.askedFromOffer(s, c);
  assert.equal(asked[D.TRACKER_TERMS.indexOf("Rent start")], "When the school opens");
  assert.match(asked[D.TRACKER_TERMS.indexOf("Base rent")], /^\$[\d.]+ per sq ft per year$/);
  assert.match(asked[D.TRACKER_TERMS.indexOf("Lease length and renewals")], /^7 years; Two 5-year options/);
  s.loi.overrides["Personal guarantee"] = "None, ever";
  s.loi.tracker[0].asked = "typed";
  const t = applyChanges(s, D.askedChanges(s, computeAll(s)));
  assert.equal(t.loi.tracker[0].asked, "typed");
  assert.equal(t.loi.tracker[D.TRACKER_TERMS.indexOf("Personal guarantee")].asked, "None, ever");
  assert.equal(Object.keys(t.ai.filled).length, 0, "the toolkit's own numbers are not AI");
});

check("tracker: Agreed takes the response, else the ask; an unchecked AI value keeps its tag", () => {
  let s = sampleState();
  s = applyChanges(s, [{ path: "loi.tracker.0.asked", value: "When we open" }, { path: "loi.tracker.1.asked", value: "4 months" }]);
  s = applyChanges(s, D.trackerDocChanges(s, [{ term: "Free rent", value: "2 months", quote: "two (2) months" }], "response", "the landlord's letter"));
  s = applyChanges(s, D.agreedChanges(s));
  assert.equal(s.loi.tracker[0].agreed, "When we open"); assert.equal(aiMark(s, "loi.tracker.0.agreed"), null);
  assert.equal(s.loi.tracker[1].agreed, "2 months"); assert.match(aiMark(s, "loi.tracker.1.agreed")!.source, /landlord's response in this tracker/);
  // Once the team ticks the response, a copy is theirs.
  let u = sampleState();
  u = applyChanges(u, D.trackerDocChanges(u, [{ term: "Free rent", value: "2 months", quote: "" }], "response", "letter"));
  u = applyChanges(u, [aiConfirm("loi.tracker.1.response", true)]);
  u = applyChanges(u, D.agreedChanges(u));
  assert.equal(aiMark(u, "loi.tracker.1.agreed"), null);
});

check("tracker: the signed lease fills Agreed; agreed terms show on their lease checklist items", () => {
  let s = sampleState();
  s = applyChanges(s, D.trackerDocChanges(s, [{ term: "Personal guarantee", value: "None", quote: "No guaranty" }, { term: "Rent start", value: "2027-09-01", quote: "" }], "agreed", "the signed lease (signed.pdf)"));
  s = applyChanges(s, [{ path: "loi.tracker.2.agreed", value: "$19.00 per sq ft" }]);
  const m = D.agreedForChecklist(s);
  assert.deepEqual(m[1], [{ term: "Personal guarantee", agreed: "None", ai: true }]);
  assert.deepEqual(m[6], [{ term: "Rent start", agreed: "2027-09-01", ai: true }]);
  assert.deepEqual(m[7], [{ term: "Base rent", agreed: "$19.00 per sq ft", ai: false }]);
});

check("what to ask for: over only while enrollment grows → free rent or a ramp, checked by the numbers", () => {
  const s = sampleState();
  assert.equal(computeAll(s).lease.status, "Close to the guideline");
  const a = D.askFor(s);
  assert.equal(a.rent, null); assert.ok(a.freeMonths! > (s.spaces[0].freeMonths ?? 0)); assert.ok(a.ramp && a.ramp.y1 < 18);
  assert.match(a.text, /^To fit the 16% guideline while enrollment grows, ask for about \d+ months of free rent/);
  assert.match(a.text, /rent ramp: about \$[\d.]+ per sq ft in year 1/);
  // The team's own numbers don't change what to ask the landlord for.
  const t = structuredClone(s); t.afford.counter.rent = 5;
  assert.equal(D.askFor(t).text, a.text);
});

check("what to ask for: over after enrollment grows → the rent that fits, which fits year 3 when run again", () => {
  const s = sampleState(); s.spaces[0].rentOffered = 26;
  const a = D.askFor(s);
  assert.ok(a.rent !== null && a.rent < 26); assert.equal(a.currentRent, 26);
  assert.match(a.text, /^To fit the 16% guideline, rent would need to be about \$[\d.]+ per sq ft \(the landlord asks \$26\.00\)/);
  assert.equal(a.tone, "bad");
  assert.equal(a.rent, Math.round(computeAll(s).lease.summary.fitRentY1 * 100) / 100, "the same rent the toolkit shows elsewhere");
  const t = structuredClone(s); t.afford.counter.rent = a.rent;
  assert.notEqual(computeAll(t).lease.years[2].compare, "Over", "year 3 fits when run again");
  // Carried into Your offer as the team's own wording, which the LOI then uses.
  const u = applyChanges(s, D.askForOfferChanges(a));
  assert.equal(u.loi.overrides["Base rent ($ per sq ft per year)"], `$${a.rent!.toFixed(2)}`);
  assert.equal(u.loi.overrides["Rent starts"], "When the school opens");
});

check("what to ask for: within the guideline → terms, not price; no space → nothing", () => {
  const s = sampleState(); s.spaces[0].rentOffered = 8; s.spaces[0].monthsBeforeOpening = 0;
  const a = D.askFor(s);
  assert.match(a.text, /fits the 16% guideline every year/); assert.deepEqual(D.askForOfferChanges(a), []);
  assert.equal(D.askFor(blankState()).text, "");
});

check("an uploaded LOI: its numbers as your own numbers, and the toolkit's own guideline check", () => {
  const s = sampleState();
  const nums = { sqft: 2400, rentPerSqft: 26, yearlyIncreasePct: 3, nnnPerSqft: 3, camPerSqft: 2, freeMonths: 0, leaseYears: 7 };
  const g = D.loiAgainstGuideline(s, nums)!;
  assert.equal(g.status, "Above the guideline"); assert.ok(g.pctY3 > 0.16);
  s.afford.counter.rent = 20;
  const t = applyChanges(s, aiFill(s, D.counterFills(nums, "your uploaded LOI (broker.pdf), read by AI")));
  assert.equal(t.afford.counter.rent, 20, "a number the team typed is kept"); assert.equal(t.afford.counter.increase, 0.03);
  assert.ok(aiMark(t, "afford.counter.sqft")); assert.equal(D.loiAgainstGuideline(s, null), null);
});

console.log(`\n${n} checks passed`);
