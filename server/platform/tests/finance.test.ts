// Finance connections (server/platform/finance/service.ts): only the school's own people connect, read and disconnect;
// the provider's redirect back must carry a state that person started; the sign-ins are sealed and no person's query can
// read them; Intuit's rotating refresh token is kept; a dead sign-in asks to connect again. A stand-in QuickBooks, no
// network. Reuses support.test.ts's stub users and schools (tl1@school.org is at sup-a).
// Run: DATABASE_URL=... npx tsx server/platform/tests/finance.test.ts

import assert from "node:assert/strict";
import { asSystem, asUser, migratePlatform } from "../db";

process.env.FINANCE_TOKEN_KEY = "k".repeat(40);
delete process.env.QBO_CLIENT_ID;
delete process.env.QBO_CLIENT_SECRET;
delete process.env.FIELD_GUIDE_API_URL;

const s = await import("../finance/service");
let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const rejects = async (p: Promise<unknown>, re: RegExp, status?: number) => { try { await p; } catch (e: any) { assert.match(e.message, re); if (status) assert.equal(e.status, status); return; } assert.fail("expected rejection " + re); };

await migratePlatform();
await asSystem(async (q) => { await q("DELETE FROM finance_connections"); await q("DELETE FROM finance_snapshots"); await q("DELETE FROM finance_oauth_states"); });
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const P = (email: string): s.Person => ({ userId: U.find((u) => u.email === email)!.id, email });
const tl = P("tl1@school.org"), other = P("other@example.org");

// A stand-in Intuit: token endpoint, revoke, and an empty company.
const log: string[] = [];
let tokenAnswer: () => Response;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let issued = 0;
const fresh = () => { issued++; return json(200, { access_token: `AT${issued}`, refresh_token: `RT${issued}`, expires_in: 3600, x_refresh_token_expires_in: 8_726_400 }); };
tokenAnswer = fresh;
const intuit = (async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  if (u.hostname === "oauth.platform.intuit.com") { log.push(`token ${init?.body}`); return tokenAnswer(); }
  if (u.hostname === "developer.api.intuit.com") { log.push(`revoke ${init?.body}`); return json(200, {}); }
  log.push(`get ${u.pathname.split("/").slice(4).join("/")} ${(init?.headers as any)?.Authorization}`);
  if (u.pathname.endsWith("/query")) return json(200, { QueryResponse: {} });
  if (u.pathname.includes("/companyinfo/")) return json(200, { CompanyInfo: { CompanyName: "Acorn Sandbox Co" } });
  return json(200, { Columns: { Column: [{ ColTitle: "" }, { ColTitle: "Total" }] }, Rows: { Row: [] } });
}) as unknown as typeof fetch;

await check("connecting: only the school's people, and only when the server is set up", async () => {
  await rejects(s.startConnect(other, "sup-a", "quickbooks"), /people at this school/, 403);
  await rejects(s.startConnect(tl, "sup-a", "quickbooks"), /isn't set up/, 503);
  await rejects(s.startConnect(tl, "sup-a", "paypal"), /Unknown/, 404);
  const c = await s.connections(tl, "sup-a");
  assert.equal(c.quickbooks.ready, false);
  assert.equal(c.quickbooks.connection, null);
  await rejects(s.connections(other, "sup-a"), /people at this school/, 403);
});

process.env.QBO_CLIENT_ID = "cid";
process.env.QBO_CLIENT_SECRET = "secret";

let state = "";
await check("the redirect back must be the same person's, once, and fresh", async () => {
  const { url } = await s.startConnect(tl, "sup-a", "quickbooks");
  state = new URL(url).searchParams.get("state")!;
  assert.ok(state.length >= 32);
  // someone else signed in when Intuit sends the browser back
  assert.match(await s.quickbooksCallback(other.userId, { state, code: "c", realmId: "9130" }, { fetch: intuit }), /connect_error=signed_in_as_someone_else/);
  // the state was used up
  assert.equal(await s.quickbooksCallback(tl.userId, { state, code: "c", realmId: "9130" }, { fetch: intuit }), "/?finance=expired");
  // an old state
  const old = (await s.startConnect(tl, "sup-a", "quickbooks")).url;
  const st = new URL(old).searchParams.get("state")!;
  await asSystem((q) => q("UPDATE finance_oauth_states SET expires_at = now() - interval '1 minute' WHERE state = $1", [st]));
  assert.equal(await s.quickbooksCallback(tl.userId, { state: st, code: "c", realmId: "9130" }, { fetch: intuit }), "/?finance=expired");
  // the person said no at Intuit
  const no = new URL((await s.startConnect(tl, "sup-a", "quickbooks")).url).searchParams.get("state")!;
  assert.match(await s.quickbooksCallback(tl.userId, { state: no, error: "access_denied" }, { fetch: intuit }), /connect_error=cancelled/);
  assert.equal(log.length, 0); // nothing was sent to Intuit for any of these
});

await check("connect: tokens sealed, company named, first read done; people can't read the sign-in", async () => {
  const { url } = await s.startConnect(tl, "sup-a", "quickbooks");
  const st = new URL(url).searchParams.get("state")!;
  assert.equal(await s.quickbooksCallback(tl.userId, { state: st, code: "the-code", realmId: "9130" }, { fetch: intuit }), "/school/sup-a/finance?connected=quickbooks");
  assert.match(log[0], /^token grant_type=authorization_code&code=the-code&redirect_uri=http/);
  assert.ok(log.some((l) => l.startsWith("get query Bearer AT1")));
  const [t] = await asSystem((q) => q("SELECT sealed FROM finance_tokens WHERE school_key = 'sup-a'"));
  assert.ok(!t.sealed.includes("AT1") && !t.sealed.includes("RT1"));
  await assert.rejects(asUser(tl.userId, (q) => q("SELECT * FROM finance_tokens")), /permission denied/);
  await assert.rejects(asUser(tl.userId, (q) => q("SELECT * FROM finance_oauth_states")), /permission denied/);
  await assert.rejects(asUser(tl.userId, (q) => q("UPDATE finance_connections SET external_id = 'x'")), /permission denied/);
  const sum = await s.summary(tl, "sup-a");
  assert.equal(sum.connections.quickbooks.connection.name, "Acorn Sandbox Co");
  assert.equal(sum.connections.quickbooks.connection.environment, "sandbox");
  assert.equal(sum.quickbooks.company.name, "Acorn Sandbox Co");
  assert.equal(sum.quickbooks.fiscal.planYear >= 2025, true);
  assert.equal(sum.stale, false);
  assert.equal(sum.budget, null);
  // another school's person sees none of it, even straight from the tables
  await rejects(s.summary(other, "sup-a"), /people at this school/, 403);
  assert.equal((await asUser(other.userId, (q) => q("SELECT * FROM finance_snapshots"))).length, 0);
  assert.equal((await asUser(other.userId, (q) => q("SELECT * FROM finance_connections"))).length, 0);
  assert.equal((await asUser(tl.userId, (q) => q("SELECT * FROM finance_connections"))).length, 1);
});

await check("an old access token is refreshed, and Intuit's new refresh token kept", async () => {
  log.length = 0;
  await asSystem((q) => q("UPDATE finance_tokens SET access_expires_at = now() - interval '1 minute'"));
  await s.readQuickBooks(tl.userId, "sup-a", { fetch: intuit });
  assert.equal(log[0], "token grant_type=refresh_token&refresh_token=RT1");
  assert.ok(log.slice(1).every((l) => l.endsWith("Bearer AT2")));
  // two reads at once share one refresh, so the rotating token is never spent twice
  log.length = 0;
  await asSystem((q) => q("UPDATE finance_tokens SET access_expires_at = now() - interval '1 minute'"));
  await Promise.all([s.readQuickBooks(tl.userId, "sup-a", { fetch: intuit }), s.readQuickBooks(tl.userId, "sup-a", { fetch: intuit })]);
  assert.deepEqual(log.filter((l) => l.startsWith("token")), ["token grant_type=refresh_token&refresh_token=RT2"]);
});

await check("a sign-in Intuit no longer accepts asks to connect again", async () => {
  tokenAnswer = () => json(400, { error: "invalid_grant" });
  await asSystem((q) => q("UPDATE finance_tokens SET access_expires_at = now() - interval '1 minute'"));
  await rejects(s.readQuickBooks(tl.userId, "sup-a", { fetch: intuit }), /connected again/, 409);
  await new Promise((r) => setTimeout(r, 200));
  const c = await s.connections(tl, "sup-a");
  assert.equal(c.quickbooks.connection.status, "needs_reconnect");
  assert.equal((await s.summary(tl, "sup-a")).stale, false); // no point asking for a read that can't work
  // connecting again clears it
  tokenAnswer = fresh;
  const st = new URL((await s.startConnect(tl, "sup-a", "quickbooks")).url).searchParams.get("state")!;
  await s.quickbooksCallback(tl.userId, { state: st, code: "again", realmId: "9130" }, { fetch: intuit });
  assert.equal((await s.connections(tl, "sup-a")).quickbooks.connection.status, "connected");
});

await check("disconnect: only the school's people; Intuit told to forget it; nothing left behind", async () => {
  await rejects(s.disconnect(other, "sup-a", "quickbooks", { fetch: intuit }), /people at this school/, 403);
  log.length = 0;
  const c = await s.disconnect(tl, "sup-a", "quickbooks", { fetch: intuit });
  assert.equal(c.quickbooks.connection, null);
  assert.match(log[0], /^revoke \{"token":"RT\d+"\}$/);
  const left = await asSystem((q) => q("SELECT (SELECT count(*) FROM finance_tokens)::int AS t, (SELECT count(*) FROM finance_snapshots)::int AS s"));
  assert.deepEqual(left[0], { t: 0, s: 0 });
  await rejects(s.refresh(tl, "sup-a"), /isn't connected/, 409);
});

console.log(`\n${n} checks passed`);
process.exit(0);
