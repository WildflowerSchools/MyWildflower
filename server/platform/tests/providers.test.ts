// Provider cards from Field Guide (a stand-in Field Guide here; nothing leaves the machine): reading every page, keeping
// the last copy when Field Guide is down, and what Wisdom's search and sub-jobs are shown.
// Run: DATABASE_URL=... npx tsx server/platform/tests/providers.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform();
const s = await import("../providers/service");

const id = (k: number) => `0000000${k}-0000-4000-8000-000000000000`;
const svc = (service: string, label: string, current = true) => ({ id: `${service}-${current}`, service, label, detail: null, startedOn: null, endedOn: current ? null : "2023-01-01", note: null, current });
const provider = (k: number, name: string, services: any[], extra: object = {}) => ({
  id: id(k), kind: "person", personId: null, name, organizationName: null, personName: name, pronouns: null, headline: `${name} helps schools`,
  about: null, livedExperience: null, howToEngage: null, website: null, contactEmail: null, contactPhone: null, basedIn: null, servesStates: [],
  delivery: null, languages: [], rates: null, wildflowerDiscount: null, networkPartner: false, links: [], infoAsOf: "2022-04-01", lastCheckedOn: null,
  source: null, archived: false, changedAt: "2026-12-14T00:00:00Z", services, ...extra,
});
const all = [
  provider(1, "Casey Coachman", [svc("coaching_individual", "Individual coaching")], { servesStates: ["MA"] }),
  provider(2, "Dana Mediator", [svc("conflict_facilitation", "Conflict facilitation"), svc("coaching_team", "Team coaching", false)], { servesStates: ["MN"] }),
  provider(3, "Example Payroll Co", [svc("payroll", "Payroll")], { kind: "organization", organizationName: "Example Payroll Co", personName: null }),
];

let down = false; let empty = false; let reads = 0;
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
setFieldGuideFetch((async (url: string) => {
  reads++;
  if (down) return new Response("busy", { status: 503 });
  if (empty) return new Response(JSON.stringify({ providers: [], next: null }), { status: 200, headers: { "content-type": "application/json" } });
  const u = new URL(url);
  const after = u.searchParams.get("after");
  // two pages, to check every page is read
  const page = after ? all.slice(2) : all.slice(0, 2);
  return new Response(JSON.stringify({ providers: page, next: after ? null : page[page.length - 1]!.id }), { status: 200, headers: { "content-type": "application/json" } });
}) as any);

await check("reads every page from Field Guide and keeps a copy", async () => {
  await asSystem((q) => q("DELETE FROM provider_cache"));
  s.resetProviders();
  const got = await s.loadProviders();
  assert.equal(got.providers.length, 3);
  assert.equal(reads, 2);
  const kept = await asSystem((q) => q<{ n: number }>("SELECT count(*)::int AS n FROM provider_cache"));
  assert.equal(kept[0]!.n, 3);
});

await check("shows the last copy when Field Guide is down", async () => {
  s.resetProviders(); down = true;
  const got = await s.loadProviders({ refresh: true });
  assert.equal(got.providers.length, 3);
  assert.equal(got.stale, true);
  down = false;
});

await check("an empty list from Field Guide is asked for again after a few minutes, not kept for an hour", async () => {
  await asSystem((q) => q("DELETE FROM provider_cache"));
  s.resetProviders(); empty = true;
  assert.equal((await s.loadProviders()).providers.length, 0);
  empty = false;
  const realNow = Date.now;
  Date.now = () => realNow() + 6 * 60 * 1000;
  try {
    assert.equal((await s.loadProviders()).providers.length, 3);
  } finally { Date.now = realNow; }
});

await check("groups by service and says when the facts were last checked", () => {
  assert.deepEqual(s.providerGroups(all[1] as any), ["consultants"]);
  assert.deepEqual(s.providerGroups(all[2] as any), ["vendors"]);
  assert.equal(s.lastCheckedYear(all[0] as any, new Date("2026-12-14")), "2022");
  assert.equal(s.lastCheckedYear({ infoAsOf: "2022-04-01", lastCheckedOn: "2026-10-01" }, new Date("2026-12-14")), null);
});

await check("search finds a provider by name and the list by service words", async () => {
  s.resetProviders();
  const byName = await s.providerCards.search("Has anyone worked with Coachman?", { regions: [], state: null });
  assert.equal(byName[0]!.href, `/library/provider/${id(1)}`);
  assert.match(byName[0]!.description, /Last checked 2022/);
  const byWords = await s.providerCards.search("we need a coach for our team", { regions: [], state: null });
  assert.deepEqual(byWords.map((h) => h.href), ["/library/providers/coaches"]);
  assert.equal((await s.providerCards.search("how do we set up payroll", { regions: [], state: null }))[0]!.href, "/library/providers/vendors");
  assert.deepEqual(await s.providerCards.search("lease negotiation", { regions: [], state: null }), []);
});

await check("sub-jobs show their list, and other sub-jobs the providers that fit", async () => {
  assert.deepEqual((await s.providerCards.forSubjob("help.coaches", { regions: [], state: null })).map((h) => h.title), ["Coaches (1)"]);
  assert.deepEqual((await s.providerCards.forSubjob("culture.conflict", { regions: [], state: "MN" })).map((h) => h.title), ["Dana Mediator"]);
  assert.deepEqual(await s.providerCards.forSubjob("space.lease", { regions: [], state: null }), []);
});

console.log(`${n} checks passed`);
process.exit(0);
