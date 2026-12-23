// Helpers from the project's own data: licensing answers from the city guide (empty rows only, checked), contractor
// quote amounts, the two early emails and the lease calendar. Run: npx tsx shared/facilities/helpers.test.ts
import { usDate } from "./dates";
import assert from "node:assert/strict";
import { aiFill, aiMark } from "./aiMarks";
import { computeAll } from "./calc";
import { applyChanges } from "./changes";
import { cleanLicensingAnswer, leaseCalendar, leaseEvents, licensingFills, licensingOfficeEmail, nextQuoteSlot, quoteFills, zoningLetterEmail } from "./helpers";
import { sampleState } from "./model";

let s = sampleState();
// The sample has rows 0 (35), 3 (15), 4 (Don't know) and 5 (75) filled; clear 5.
s = applyChanges(s, [{ path: "prework2.licensing.5.answer", value: "" }]);
assert.equal(cleanLicensingAnswer(0, "35 sq ft"), "35");
assert.equal(cleanLicensingAnswer(3, "1 per 10"), "1", "a number row takes the first number (the model is asked for the unit)");
assert.equal(cleanLicensingAnswer(5, "about 75"), "75");
assert.equal(cleanLicensingAnswer(5, "none"), "");
assert.equal(cleanLicensingAnswer(4, "a nearby park can count"), "A nearby park can count");
assert.equal(cleanLicensingAnswer(4, "Maybe"), "", "the choice row only takes one of its options");

const reads = [
  { row: 0, answer: "42", quote: "42 square feet per child", source: "State rules" },
  { row: 5, answer: "75", quote: "75 square feet of outdoor space per child", source: "State rules" },
  { row: 7, answer: "", quote: "", source: "" },
  { row: 8, answer: "Ground floor only for children under 5.", quote: "...", source: "" },
  { row: 99, answer: "x", quote: "", source: "" },
  { row: 6, answer: "Fence at least 4 feet high.", quote: "4 ft fence", source: "City code" },
];
const fills = licensingFills(s, reads, "the licensing guide for Minneapolis, MN");
assert.deepEqual(fills.map((f) => f.path), ["prework2.licensing.5.answer", "prework2.licensing.8.answer", "prework2.licensing.6.answer"], "filled rows, blank answers and bad rows are left out");
assert.match(fills[0].source, /^the licensing guide for Minneapolis, MN \(State rules\), read by AI: "75 square feet/);
s = applyChanges(s, aiFill(s, fills));
assert.equal(s.prework2.licensing[0].answer, "35", "the team's answer is kept");
assert.equal(s.prework2.licensing[5].answer, "75");
assert.equal(computeAll(s).school.outdoorPerChild, 75, "a filled number feeds the toolkit's math");
assert.ok(aiMark(s, "prework2.licensing.5.answer") && !aiMark(s, "prework2.licensing.5.answer")!.confirmed, "tagged, not yet confirmed");
assert.equal(licensingFills(s, reads, "g").length, 0, "nothing left to fill the second time");

// Contractor quotes: the first box with both amounts empty; only empty amounts are filled, rounded.
assert.equal(nextQuoteSlot(s, 0), s.spaces[0].quotes.findIndex((q) => q.required === null && q.nice === null));
s = applyChanges(s, [{ path: "spaces.1.quotes.0.required", value: 1000 }]);
assert.equal(nextQuoteSlot(s, 1), 1);
const qf = quoteFills(s, 1, 0, { required: 52000.4, nice: 8000 }, "acme.pdf");
assert.deepEqual(qf.map((f) => [f.path, f.value]), [["spaces.1.quotes.0.nice", 8000]], "the typed amount is kept");
assert.deepEqual(quoteFills(s, 1, 1, { required: 52000.4, nice: -5 }, "acme.pdf").map((f) => [f.path, f.value]), [["spaces.1.quotes.1.required", 52000]]);

// The emails use the project's numbers and leave brackets for what the toolkit doesn't know.
const c = computeAll(s);
const z = zoningLetterEmail(s, c, 0);
assert.match(z.subject, /Lake St \(sample\)/);
assert.match(z.body, new RegExp(`about ${c.school.maxKids} children`));
assert.match(z.body, /in writing/);
assert.match(z.body, /\[Your name\]/);
const lic = licensingOfficeEmail(s, c, 0);
assert.match(lic.body, /Square feet per child: 35/, "what the team knows so far");
assert.match(lic.body, /Our questions:\n1\. /);
assert.doesNotMatch(lic.body, /Wildflower recommends/);

// The lease calendar: the renewal notice deadline first, with reminders before it; past one-time dates left out.
s = applyChanges(s, [
  { path: "after.fields.Lease start date", value: "2027-09-01" }, { path: "after.fields.Length of lease (years)", value: "5" },
  { path: "after.fields.Months before lease end to give renewal notice", value: "6" }, { path: "after.fields.Rent start date", value: "2020-01-01" },
  { path: "after.fields.Insurance certificate renewal date", value: "2027-09-01" },
]);
const c2 = computeAll(s);
assert.equal(c2.after.renewalDeadline, "2032-02-29");
const ev = leaseEvents(s, c2, "2026-12-17");
assert.match(ev[0].title, /renewal notice deadline$/);
assert.equal(ev[0].date, "2032-02-29");
assert.match(ev[0].note, /by Feb 29, 2032/);
assert.equal(usDate("2026-09-30"), "Sep 30, 2026");
assert.equal(usDate(""), "");
assert.ok(ev.some((e) => /decide whether to renew/.test(e.title) && e.date === "2031-08-31"));
assert.ok(ev.some((e) => /due in 30 days/.test(e.title) && e.date === "2032-01-30"));
assert.ok(!ev.some((e) => /rent starts/.test(e.title)), "a past one-time date is left out");
const ics = leaseCalendar(ev, { stamp: "2026-12-17T10:00:00.000Z", until: c2.after.leaseEnd });
assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, ev.length);
assert.match(ics, /DTSTART;VALUE=DATE:20320229\r\nDTEND;VALUE=DATE:20320301/);
assert.match(ics, /RRULE:FREQ=YEARLY;UNTIL=20320831/, "yearly dates repeat until the lease ends");
assert.match(ics, /DTSTAMP:20261217T100000Z/);
assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "long lines are folded");
assert.ok(!/[^\\][,;](?=[^\r\n]*\r\n(?!\s))/.test(ics.split("\r\n").filter((l) => l.startsWith("SUMMARY:")).join("\r\n") + "\r\n"), "commas and semicolons are escaped in text");
assert.equal(leaseEvents(sampleState(), computeAll(sampleState()), "2026-12-17").length, 0, "no dates, no events");

console.log("helpers tests passed");
