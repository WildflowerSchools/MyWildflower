// Fundraising in the annual plan: asks weighted by how likely they are, campaigns against their goals, the budget lines
// it adds, and gifts received set against the year's plan (by source, campaign and ask). Only the school's people see them.
// Reuses support.test.ts's stub MyWildflower users and schools (run it first).
// Run: DATABASE_URL=... npx tsx server/platform/tests/plan-fundraising.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { blankInputs, cleanInputs, compute, fundraisingPlan } from "../plan/model";

const s = await import("../plan/service");
const g = await import("../plan/gifts");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string) => ({ userId: U.find((u) => u.email === email)!.id, email, name: "Test person" });
const tl = P("tl1@school.org"), other = P("other@example.org");
await asSystem(async (q) => { await q("DELETE FROM plan_gifts WHERE school_key = 'sup-a'"); await q("DELETE FROM plan_versions WHERE school_key = 'sup-a'"); });

const fundraising = {
  campaigns: [{ name: "Spring appeal", kind: "appeal", month: "2027-04", goal: 10000, otherGifts: 2000, cost: 300 }, { name: "Bad", kind: "nope", month: "April", goal: 0 }],
  people: [
    { name: "Ana Rivera", ask: 5000, likelihood: 50, campaign: "Spring appeal" },
    { name: "Ben Ode", ask: 1000, likelihood: 100, campaign: "Gala" },
  ],
  institutions: [
    { name: "Acorn Foundation", kind: "foundation", ask: 20000, likelihood: 25, status: "awarded", restricted: "yes" },
    { name: "City grant", kind: "government", ask: 8000, likelihood: 50, status: "declined" },
    { name: "Bank", kind: "corporate", ask: 4000, likelihood: 50, status: "applied", deadline: "2027-02-01", campaign: "Spring appeal" },
  ],
};

await check("weights asks by how likely they are, counts awarded grants in full and declined ones not at all", () => {
  const i = cleanInputs({ ...blankInputs(), fundraising });
  assert.equal(i.fundraising.campaigns[1].kind, "appeal");
  assert.equal(i.fundraising.campaigns[1].month, "");
  const f = fundraisingPlan(i);
  assert.equal(f.people, 3500);
  assert.equal(f.institutions, 22000);
  assert.equal(f.total, 3500 + 22000 + 2000);
  assert.equal(f.restricted, 20000);
  assert.deepEqual(f.campaigns[0], { name: "Spring appeal", kind: "appeal", month: "2027-04", goal: 10000, expected: 2000 + 2500 + 2000, cost: 300 });
  assert.ok(f.warnings.some((w) => /Spring appeal is expected to bring \$6,500, short of its \$10,000 goal/.test(w)));
  assert.ok(f.warnings.some((w) => /Gala/.test(w)));
  const c = compute(i);
  assert.equal(c.income.find((l) => l.name === "Gifts from individuals")?.amount, 3500);
  assert.equal(c.expenses.find((l) => l.name === "Fundraising costs")?.amount, 300);
});

await check("sets gifts received against the year's plan, ask by ask, and lists gifts the plan didn't name", async () => {
  const v: any = await s.createVersion(tl, { schoolKey: "sup-a", schoolName: "Acorn", fiscalYear: 2026, name: "Plan", from: "blank" });
  await s.updateVersion(tl.userId, v.id, { inputs: { ...v.inputs, fundraising } });
  await g.addGift(tl, "sup-a", { receivedOn: "2026-10-03", fromName: "ana rivera", amount: 3000, campaign: "Spring appeal" });
  const acorn = await g.addGift(tl, "sup-a", { receivedOn: "2026-11-15", fromName: "Acorn Foundation", source: "institution", amount: 20000, restricted: true, restriction: "Classroom materials" });
  assert.deepEqual([acorn.restricted, acorn.restriction], [true, "Classroom materials"]);
  const loose = await g.addGift(tl, "sup-a", { receivedOn: "2026-11-16", fromName: "Someone", amount: 5, restricted: false, restriction: "ignored" });
  assert.equal(loose.restriction, "");
  await g.deleteGift(tl.userId, loose.id);
  const late = await g.addGift(tl, "sup-a", { receivedOn: "2027-03-01", fromName: "A grandparent", amount: "$250" });
  await g.addGift(tl, "sup-a", { receivedOn: "2027-08-01", fromName: "Next year", amount: 10 });
  const r: any = await g.fundraising(tl.userId, "sup-a", 2026);
  assert.equal(r.plan.versionId, v.id);
  assert.equal(r.gifts.length, 3, "a gift dated after June belongs to the next fiscal year");
  assert.deepEqual(r.received, { total: 23250, restricted: 20000, individuals: 3250, institutions: 20000 });
  assert.equal(r.people.find((a: any) => a.name === "Ana Rivera").received, 3000);
  assert.equal(r.institutions.find((a: any) => a.name === "Acorn Foundation").received, 20000);
  assert.equal(r.campaigns[0].received, 3000);
  assert.deepEqual(r.unplanned.map((x: any) => x.fromName), ["A grandparent"]);
  const changed = await g.updateGift(tl.userId, late.id, { receivedOn: "2027-03-01", fromName: "A grandparent", amount: 300 });
  assert.equal(changed.amount, 300);
  assert.deepEqual(await g.deleteGift(tl.userId, late.id), { deleted: true });
});

await check("checks what a gift needs, and keeps other people out", async () => {
  await rejects(g.addGift(tl, "sup-a", { receivedOn: "", fromName: "X", amount: 5 }), /When/, 400);
  await rejects(g.addGift(tl, "sup-a", { receivedOn: "2026-10-01", fromName: "X", amount: 0 }), /How much/, 400);
  await rejects(g.addGift(other, "sup-a", { receivedOn: "2026-10-01", fromName: "X", amount: 5 }), /your own school/, 403);
  await rejects(g.fundraising(other.userId, "sup-a", 2026), /your own school/, 403);
  const [gift] = await asSystem((q) => q<{ id: string }>("SELECT id FROM plan_gifts WHERE school_key = 'sup-a' LIMIT 1"));
  await rejects(g.deleteGift(other.userId, gift.id), /No such gift/, 404);
});

await asSystem(async (q) => { await q("DELETE FROM plan_gifts WHERE school_key = 'sup-a'"); await q("DELETE FROM plan_versions WHERE school_key = 'sup-a'"); });
console.log(`${n} fundraising checks passed`);
process.exit(0);
