// npx tsx server/platform/tests/fieldguide-staging.test.ts
// The only transport is this stand-in. No database, real credentials, network or Replit app needed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { FIELD_GUIDE_PATH, installStagingGuards, writeAllowed } from "../../staging";
import { fieldGuide, fieldGuideConfigured, fieldGuideJobReady } from "../fieldguide";
import { runStaffSync } from "../staffList";
import { exchange } from "../facilities/fieldGuideSearch";
import { sendStagePending } from "../journey/stage";
import { buildCard } from "../statecards/service";

delete process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN;
const origin = "https://field-guide-fixture.replit.app";
const dev = "https://fixture.workspace.replit.dev";
const live = "https://wftls.replit.app";
const id = randomUUID(), token = randomUUID();
const pin = { FIELD_GUIDE_STAGING_ID: id, FIELD_GUIDE_API_URL: origin, FG_STAGING_MYWILDFLOWER_API_TOKEN: token };
Object.assign(process.env, pin, {
  MW_STAGING: "1", STAGING_ALLOW_HOSTS: "replit.app", WFTLS_MYWILDFLOWER_API_TOKEN: randomUUID(),
});
const result = { environment: "staging", instanceId: id, ready: true, revision: "abc1234" };
const calls: { url: string; headers: Headers; init: RequestInit }[] = [];
let probe = () => Response.json(result);
let reply = () => Response.json({ window: null, candidates: [] });
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), headers: new Headers(init.headers), init });
  return String(url).endsWith("/staging") ? probe() : reply();
};
installStagingGuards();
const read = () => fieldGuide("GET", "/staff");
const target = { school_id: randomUUID(), acting_email: "teacher@example.org", school_name: null };

for (const base of [live, "https://mywildflower.replit.app", origin + ".invalid", "http://fixture.replit.dev",
  origin + "/admin", origin + ":4040", "https://user@fixture.replit.app", origin + "?query", origin + "#fragment"]) {
  process.env.FIELD_GUIDE_API_URL = base;
  assert.equal(fieldGuideConfigured(), false, base);
  await assert.rejects(read(), { code: "not_configured" });
  await assert.rejects(exchange(target), { status: 503 });
}
Object.assign(process.env, pin);
for (const setting of [ { FIELD_GUIDE_STAGING_ID: "" }, { FIELD_GUIDE_STAGING_ID: "wrong" },
  { FG_STAGING_MYWILDFLOWER_API_TOKEN: "short" }, { FG_STAGING_MYWILDFLOWER_API_TOKEN: process.env.WFTLS_MYWILDFLOWER_API_TOKEN } ]) {
  Object.assign(process.env, setting);
  await assert.rejects(read(), { code: "not_configured" });
  Object.assign(process.env, pin);
}
delete process.env.FG_STAGING_MYWILDFLOWER_API_TOKEN;
await assert.rejects(read(), { code: "not_configured" });
Object.assign(process.env, pin);
for (const method of ["GET", "HEAD", "POST", "PATCH", "PUT"]) {
  for (const base of [live, dev, "https://other.replit.app"]) {
    assert.equal(writeAllowed(base + FIELD_GUIDE_PATH + "/people/lookup", method), false);
  }
}
assert.equal(calls.length, 0);

// No actor, destination record or payload leaves the app when the peer cannot identify its test database.
for (const answer of [
  () => Response.json({ ...result, instanceId: randomUUID() }),
  () => Response.json({ ...result, environment: "production" }),
  () => Response.json({ ...result, revision: "main" }),
  () => Response.json({ ...result, ready: false }),
  () => Response.json(result, { status: 401 }),
  () => Response.redirect(live),
  () => new Response("<html>Login</html>"),
  () => Response.json({}, { status: 403 }),
]) {
  probe = answer;
  calls.length = 0;
  await assert.rejects(fieldGuide("POST", "/people/lookup", { actingFor: target.acting_email, body: { email: target.acting_email } }),
    { code: "staging_unverified", status: 503 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, origin + FIELD_GUIDE_PATH + "/staging");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].headers.has("x-acting-for"), false);
}
// Simulate a cold deployment. Only the unauthored GET can repeat, never the write.
const messages: string[] = [];
const { warn, info } = console;
try {
  console.warn = console.info = (...args) => { messages.push(args.join(" ")); };
  for (const failure of [
    () => { throw new DOMException(token, "TimeoutError"); },
    () => new Response(token, { status: 503 }),
  ]) {
    calls.length = 0;
    probe = () => { probe = () => Response.json(result); return failure(); };
    await fieldGuide("POST", "/people/lookup", { actingFor: target.acting_email, body: { test: true } });
    assert.deepEqual(calls.map(c => c.init.method), ["GET", "GET", "POST"]);
    for (const c of calls.slice(0, 2)) {
      assert.equal(c.headers.has("x-acting-for"), false);
      assert.equal(c.init.body, undefined);
      assert.equal(c.init.redirect, "manual");
    }
  }
  calls.length = 0;
  probe = () => { throw new Error(token); };
  await assert.rejects(read(), { code: "staging_unverified" });
  assert.deepEqual(calls.map(c => c.init.method), ["GET", "GET"]);
  calls.length = 0;
  probe = () => Response.json(result);
  reply = () => { throw new Error(token); };
  await assert.rejects(fieldGuide("POST", "/people/lookup"), { code: "unreachable" });
  assert.deepEqual(calls.map(c => c.init.method), ["GET", "POST"]);
  reply = () => Response.json({ staff: [] });
  await runStaffSync();
  assert.ok(messages.some(m => m.includes("existing staff access preserved")));
  assert.ok(messages.some(m => m.includes("timeout")));
  assert.ok(messages.some(m => m.includes("HTTP 503")));
  assert.ok(!messages.join("").includes(token));
} finally {
  console.warn = warn;
  console.info = info;
}
reply = () => Response.json({ window: null, candidates: [] });
probe = () => Response.json({}, { status: 401 });
assert.equal(await sendStagePending(), 0); // Never touches the outbox on a failed verification.
probe = () => Response.json(result);
assert.equal(await fieldGuideJobReady(), true);

for (const base of [origin, dev]) {
  process.env.FIELD_GUIDE_API_URL = base + "/";
  assert.equal(buildCard("licensing", "MN", []).fieldGuide.link, null);
  calls.length = 0;
  await exchange(target);
  await exchange(target, { body: { action: "open" }, key: "example" });
  await fieldGuide("PUT", "/schools/" + target.school_id + "/facts", { body: {} });
  await fieldGuide("PATCH", "/people/" + randomUUID(), { body: {} });
  assert.deepEqual(calls.map(c => c.init.method), ["GET", "GET", "GET", "POST", "GET", "PUT", "GET", "PATCH"]);
  for (const [i, call] of calls.entries()) {
    if (i % 2 === 0) assert.equal(call.url, base + FIELD_GUIDE_PATH + "/staging");
    assert.equal(call.headers.get("authorization"), "Bearer " + token);
    assert.equal(call.headers.get("x-field-guide-staging-id"), id);
    assert.equal(call.init.redirect, i % 2 === 0 ? "manual" : "error");
    assert.equal(call.init.cache, "no-store");
  }
  assert.equal(calls[3].headers.get("x-acting-for"), target.acting_email);
  assert.equal(calls[3].headers.get("idempotency-key"), "example");
}
// Private Autoscale needs separate platform and application credentials on both calls.
const edge = randomUUID();
process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN = edge;
calls.length = 0;
await assert.rejects(read(), { code: "not_configured" });
assert.equal(calls.length, 0);
process.env.FIELD_GUIDE_API_URL = "https://field-guide-staging.replit.app";
await read();
assert.equal(calls.length, 2);
for (const c of calls) {
  assert.equal(c.headers.get("authorization"), "Bearer " + edge);
  assert.equal(c.headers.get("x-field-guide-staging-authorization"), "Bearer " + token);
  assert.equal(c.init.redirect, c.url.endsWith("/staging") ? "manual" : "error");
  assert.equal(new URL(c.url).search, "");
}
for (const bad of [token, "", "bad token"]) {
  process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN = bad;
  assert.equal(fieldGuideConfigured(), false);
}
delete process.env.FIELD_GUIDE_REPLIT_ACCESS_TOKEN;
Object.assign(process.env, pin);
process.env.FIELD_GUIDE_API_URL = dev;
// Only the explicitly designated, permitted tester becomes the synthetic TL on the two demo schools.
const tester = "tester@example.org", demo = "/schools/d3e30000-0000-4000-8000-0000000000c2";
process.env.FIELD_GUIDE_STAGING_TESTER_EMAIL = tester;
const actorUsed = async (path: string, actingFor = tester) => {
  await fieldGuide("POST", path, { actingFor });
  return calls[calls.length - 1].headers.get("x-acting-for");
};
process.env.STAGING_ALLOWED_EMAILS = "";
assert.equal(await actorUsed(demo + "/facilities"), tester);
process.env.STAGING_ALLOWED_EMAILS = tester;
assert.equal(await actorUsed(demo + "/facilities"), "teacher@example.org");
assert.equal(await actorUsed(demo + "/facts/adopt"), "teacher@example.org");
assert.equal(await actorUsed(demo + "/stage", "other@example.org"), "other@example.org");
assert.equal(await actorUsed(demo + "/board-service"), tester);
assert.equal(await actorUsed("/schools/" + randomUUID() + "/facts"), tester);
assert.equal(await actorUsed("/people/lookup"), tester);
reply = () => Response.json({ code: "staging_instance_mismatch" }, { status: 403 });
await assert.rejects(read(), { code: "staging_unverified", status: 503 });
reply = () => Response.json({ code: "not_at_school" }, { status: 403 });
await assert.rejects(read(), { code: "not_at_school", status: 403 });
for (const bad of [() => new Response("<html>Login</html>"), () => Response.redirect(live),
  () => new Response("invalid", { headers: { "content-type": "application/json" } })]) {
  reply = bad;
  await assert.rejects(read(), { code: "invalid_response" });
}
// An incomplete staging configuration must never silently fall back to the old development token.
delete process.env.FIELD_GUIDE_STAGING_ID;
await assert.rejects(read(), { code: "not_configured" });
delete process.env.FG_STAGING_MYWILDFLOWER_API_TOKEN;
reply = () => Response.json({ staff: [] });
calls.length = 0;
await read();
assert.equal(buildCard("licensing", "MN", []).fieldGuide.link, dev + "/state-policy");
assert.equal(calls.length, 1);
assert.equal(calls[0].headers.has("x-field-guide-staging-id"), false);
assert.equal(calls[0].headers.get("authorization"), "Bearer " + process.env.WFTLS_MYWILDFLOWER_API_TOKEN);
assert.equal(await actorUsed(demo + "/facilities"), tester);
process.env.FIELD_GUIDE_API_URL = origin;
await assert.rejects(read(), { code: "not_configured" });
console.log("Field Guide staging isolation checks passed");
