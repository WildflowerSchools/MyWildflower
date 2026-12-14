// In-app forms: only the school's people fill its forms; drafts save as you go (one per person); answers are kept to
// the form's own questions; required ones are checked on submit; a request form opens a Support@ request; the support
// team reads submitted forms. Reuses support.test.ts's stub users and schools (tl1@school.org is at sup-a; staff.member
// is on the support team). Run: DATABASE_URL=... npx tsx server/platform/tests/forms.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setMailer, type Mail } from "../mail";

const sent: Mail[] = [];
setMailer(async (m) => { sent.push(m); });
const s = await import("../forms/service");
const defs = await import("../forms/defs");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => { await q("DELETE FROM form_responses"); });
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): s.Person => ({ userId: U.find((u) => u.email === email)!.id, email, name: email.split("@")[0] });
const tl = P("tl1@school.org"), other = P("other@example.org"), staff = P("staff.member@wildflowerschools.org");

await check("old Typeform and Google Form links open the form here", () => {
  assert.equal(defs.formForLink("https://wildflowerschools.typeform.com/to/CHgC2L"), "visioning_survey");
  assert.equal(defs.formForLink("https://forms.gle/6dQt9FkE34BRoWct5"), "membership_request");
  assert.equal(defs.formForLink("https://connected.wildflowerschools.org/posts/1"), null);
});

await check("a draft: only the school's people; one per person; only the form's questions kept", async () => {
  await rejects(s.saveDraft(other, "sup-a", "visioning_survey", { answers: {} }), /people at this school/, 403);
  await rejects(s.getForm(tl, "sup-a", "nope"), /No such form/, 404);
  const a = await s.saveDraft(tl, "sup-a", "visioning_survey", { answers: { pronouns: "she/her", hack: "x", adviceDone: "yes" } });
  const b = await s.saveDraft(tl, "sup-a", "visioning_survey", { answers: { pronouns: "they/them", openOn: "2028-09-01" } });
  assert.equal(a.id, b.id);
  assert.deepEqual(b.answers, { pronouns: "they/them", openOn: "2028-09-01" });
  await rejects(s.saveDraft(tl, "sup-a", "visioning_survey", { answers: { openOn: "soon" } }), /needs a date/, 400);
  const g = await s.getForm(tl, "sup-a", "visioning_survey");
  assert.equal(g.draft.id, a.id);
  assert.equal(g.sent.length, 0);
});

await check("a survey: submit clears the draft and keeps the answers; no Support@ request", async () => {
  sent.length = 0;
  const r = await s.submit(tl, "sup-a", "visioning_survey", { answers: { experience: "Lovely", adviceDone: "yes" }, schoolName: "Acorn" });
  assert.equal(r.request, null);
  assert.equal(sent.length, 0);
  const g = await s.getForm(tl, "sup-a", "visioning_survey");
  assert.equal(g.draft, null);
  assert.equal(g.sent.length, 1);
});

await check("a request: required answers checked, then a Support@ request opens with the answers", async () => {
  await rejects(s.submit(tl, "sup-a", "membership_request", { answers: {} }), /Please answer/, 400);
  const ready = Object.fromEntries(defs.formByKey("membership_request")!.fields.find((f) => f.key === "ready")!.options!.map((o) => [o, "Yes"]));
  await rejects(s.submit(tl, "sup-a", "membership_request", { answers: { signers: [{ name: "Ana", email: "ana@acorn.test" }], ready: { [Object.keys(ready)[0]]: "Yes" }, questions: "No, we are ready to move ahead" } }), /every line/, 400);
  const r = await s.submit(tl, "sup-a", "membership_request", { schoolName: "Acorn", answers: { signers: [{ name: "Ana", email: "Ana@Acorn.test" }], ready, questions: "No, we are ready to move ahead" } });
  assert.ok(r.request?.id);
  assert.equal(r.response.supportRequestId, r.request!.id);
  const support = await import("../support/service");
  const req = await support.getRequest(tl.userId, r.request!.id);
  assert.match(req.body, /ana@acorn.test/);
  assert.match(req.body, /We have completed our Planning album: Yes/);
  assert.equal(req.topic, "startup");
});

await check("the support team reads submitted forms; others can't", async () => {
  await rejects(s.teamList(tl), /support team/, 403);
  const l = await s.teamList(staff);
  assert.equal(l.responses.length, 2);
  assert.equal((await s.teamList(staff, { form: "membership_request" })).responses.length, 1);
});

await check("one response: its school and the support team can read it, others can't", async () => {
  const l = await s.teamList(staff, { form: "membership_request" });
  const id = (l.responses[0] as any).id;
  assert.equal(((await s.getResponse(staff, id)).response as any).formKey, "membership_request");
  assert.equal(((await s.getResponse(tl, id)).response as any).id, id);
  await rejects(s.getResponse(other, id), /No such response/, 404);
  await rejects(s.getResponse(tl, "not-an-id"), /No such response/, 404);
});

await check("answers Field Guide holds are shown, not asked; the Membership Agreement waits on the Planning Advice Process", async () => {
  const known = await import("../forms/known");
  const facts: any[] = [{ key: "program", inForce: { value: ["Primary: 3 to 6 years", "Toddler community: 12/15 months to 3 years"] }, working: null }];
  const ctx = (): any => ({ connected: true, linked: true, fgId: "fg-1", facts, message: null, school: {
    school: { name: "Acorn", state: "MN", stage: "planning", status: "emerging", legalEntity: null, addresses: { physical: "1 Oak St, Minneapolis, MN", mailing: "PO Box 9, Minneapolis, MN" } },
    teacherLeaders: [{ name: "Tee Ell", email: "TL1@school.org" }, { name: "Co Leader", email: "co@school.org" }], board: [], documents: [] } });
  known.setFieldGuideLoader(async () => ctx());
  const g = await s.getForm(tl, "sup-a", "membership_request");
  assert.equal(g.known.address.value, "PO Box 9, Minneapolis, MN");
  assert.deepEqual(g.known.signers.value, [{ name: "Tee Ell", email: "tl1@school.org" }, { name: "Co Leader", email: "co@school.org" }]);
  assert.match(g.blockedBy!.text, /Planning Advice Process/);
  // a typed answer to a known question isn't kept
  const d = await s.saveDraft(tl, "sup-a", "membership_request", { answers: { address: "typed over", opsGuide: "Pat" } });
  assert.deepEqual(d.answers, { opsGuide: "Pat" });
  const ready = Object.fromEntries(defs.formByKey("membership_request")!.fields.find((f) => f.key === "ready")!.options!.map((o) => [o, "Yes"]));
  const answers = { ready, questions: "No, we are ready to move ahead", address: "typed over", signers: [{ name: "Someone", email: "x@y.org" }] };
  await rejects(s.submit(tl, "sup-a", "membership_request", { answers }), /Not yet: Complete your Planning Advice Process/, 409);
  facts.push({ key: "planningAdviceCompletedOn", inForce: { value: "2026-11-30" }, working: null });
  const r = await s.submit(tl, "sup-a", "membership_request", { answers });
  assert.equal((r.response as any).answers.address, "PO Box 9, Minneapolis, MN");
  assert.equal((r.response as any).answers.signers.length, 2);
  // the co-leader is the other teacher leader; ages come from the school's program
  const v = await s.getForm(tl, "sup-a", "visioning_survey");
  assert.equal(v.known.coLeader.value, "Co Leader");
  assert.equal(v.known.adviceDone, undefined);
  const t = await s.getForm(tl, "sup-a", "tc_setup");
  assert.deepEqual(t.known.ages.value, ["Toddler", "Primary"]);
  assert.equal(t.known.affiliated, undefined); // still planning: not signed yet
  assert.deepEqual(t.known.partners.value, [{ name: "Co Leader", email: "co@school.org" }]);
});

console.log(`forms: ${n} passed`);
process.exit(0);
