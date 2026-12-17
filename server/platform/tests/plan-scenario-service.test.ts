// "Test a change" through the plan service: a preview writes nothing, a save makes one new draft and leaves the plan
// it came from alone, a retry gives the same draft, a plan that moved since the test is refused, and only the
// school's people can ask. Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-scenario-service.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { blankInputs, cleanInputs } from "../plan/model";

const s = await import("../plan/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected a refusal"); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), other = P("other@example.org");
await asSystem((q) => q("DELETE FROM plan_versions WHERE school_key = 'sup-a'"));
const count = async () => (await asSystem((q) => q<{ n: number }>("SELECT count(*)::int AS n FROM plan_versions WHERE school_key = 'sup-a'")))[0].n;

const i = blankInputs("independent");
i.enrollment.programs = [{ name: "Primary", seats: 20, students: 20, ageGroup: "preschool", rooms: 1 }];
i.tuition.rates = [{ program: "Primary", option: "Full day, 5 days", annual: 10000 }];
i.staffing.positions = [];
i.facilities.rentMonthly = 2500;
i.otherExpenses = [{ name: "Everything else", amount: 198000, group: "other" }];
const base: any = await s.createVersion(tl, { schoolKey: "sup-a", schoolName: "Support A", fiscalYear: 2027, name: "Plan for the board", from: "blank" });
await s.updateVersion(tl.userId, base.id, { inputs: cleanInputs(i) });
const body = { change: { students: [{ program: "Primary", students: 16 }], openLateMonths: 1 }, basis: { startingCash: 20000 } };

let digest = "";
await check("a preview answers and writes nothing", async () => {
  const before = await count();
  const p: any = await s.previewChange(tl.userId, base.id, body);
  assert.equal(p.base.name, "Plan for the board"); assert.equal(p.nothingChanged, false);
  assert.deepEqual(p.months.slice(0, 3).map((m: any) => m.after), [1000, -2000, -5000]);
  assert.equal(p.after.spaceShare, 18.75);
  assert.equal("afterInputs" in p, false);
  assert.equal(await count(), before);
  digest = p.digest;
});

await check("a bad change is refused in plain words", async () => {
  await rejects(s.previewChange(tl.userId, base.id, { change: { students: [{ program: "Primary", students: -2 }] } }), /less than zero/, 400);
  await rejects(s.saveChange(tl, base.id, { change: {}, digest }), /Change something first/, 400);
});

let draftId = "";
await check("saving makes one new draft and leaves the plan it came from alone", async () => {
  const d: any = await s.saveChange(tl, base.id, { ...body, digest });
  draftId = d.id;
  assert.equal(d.status, "draft"); assert.equal(d.copiedFrom, base.id); assert.equal(d.fiscalYear, 2027);
  assert.equal(d.name, "What if: 16 children, opening 1 month late");
  assert.match(d.notes, /A tested change, saved \d{4}-\d{2}-\d{2} from "Plan for the board"\./);
  assert.match(d.notes, /\$20,000 at the start of the school year/);
  assert.equal(d.inputs.enrollment.programs[0].students, 16);
  assert.equal(d.computed.net, -68000 - 16000);
  assert.equal(d.resolutionId, null);
  const still: any = await s.getVersion(tl.userId, base.id);
  assert.equal(still.inputs.enrollment.programs[0].students, 20); assert.equal(still.name, "Plan for the board");
});

await check("the same save again gives the draft already made", async () => {
  const before = await count();
  const again: any = await s.saveChange(tl, base.id, { ...body, digest });
  assert.equal(again.id, draftId); assert.equal(await count(), before);
  const named: any = await s.saveChange(tl, base.id, { ...body, digest, name: "Smaller room" });
  assert.notEqual(named.id, draftId); assert.equal(named.name, "Smaller room");
});

await check("a plan that changed since the test is refused, and a fresh test saves", async () => {
  const moved = cleanInputs(i); moved.facilities.rentMonthly = 2600;
  await s.updateVersion(tl.userId, base.id, { inputs: moved });
  const before = await count();
  await rejects(s.saveChange(tl, base.id, { ...body, digest }), /changed since you tested it/, 409);
  await rejects(s.saveChange(tl, base.id, body), /changed since you tested it/, 409);
  assert.equal(await count(), before);
  const fresh: any = await s.previewChange(tl.userId, base.id, body);
  assert.notEqual(fresh.digest, digest);
  const d: any = await s.saveChange(tl, base.id, { ...body, digest: fresh.digest });
  assert.equal(d.inputs.facilities.rentMonthly, 2600);
});

await check("someone from another school can neither test nor save", async () => {
  await rejects(s.previewChange(other.userId, base.id, body), /No such budget/, 404);
  await rejects(s.saveChange(other, base.id, { ...body, digest }), /No such budget/, 404);
});

await asSystem((q) => q("DELETE FROM plan_versions WHERE school_key = 'sup-a'"));
console.log(`\n${n} checks passed`);
process.exit(0);
