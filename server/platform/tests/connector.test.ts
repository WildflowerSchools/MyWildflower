// Disposable Postgres with support, calendar and menu fixtures. Field Guide is in memory.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import express from "express";
import { setupAuth } from "../auth";
import { setupPlatform } from "../index";
import { pool } from "../../db";
import { asSystem, closePlatformPool } from "../db";
import { cleanupFacilities, fixtureSchool } from "./facilities-fixture";

process.env.SESSION_SECRET = "test-secret"; process.env.DEV_LOGIN_ENABLED = "1"; process.env.APP_BASE_URL = "http://127.0.0.1:5055";
const app = express();
process.env.EMAIL_LOGIN_PATH = "/login";
await setupAuth(app);
await setupPlatform(app);
const srv = app.listen(5055, "127.0.0.1");
const B = "http://127.0.0.1:5055";
let cookie = "";
const go = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(B + path, { redirect: "manual", ...init, headers: { "x-forwarded-proto": "https", ...(cookie ? { cookie } : {}), ...(init.headers as any) } });
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  return r;
};
try {
  // 1. Claude registers itself.
  const reg = await (await go("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" }) })).json();
  assert.ok(reg.client_id, JSON.stringify(reg)); console.log("ok register");
  const meta = await (await go("/.well-known/oauth-authorization-server")).json(); assert.equal(meta.token_endpoint, B + "/oauth/token"); const t405 = await go("/token"); assert.notEqual(t405.status, 405); console.log("ok metadata");
  const pr = await (await go("/.well-known/oauth-protected-resource/mcp")).json(); assert.equal(pr.resource, B + "/mcp"); console.log("ok protected resource");
  const unauth = await go("/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); assert.equal(unauth.status, 401); assert.match(unauth.headers.get("www-authenticate") ?? "", /resource_metadata/); console.log("ok 401 with resource metadata");
  // 2. Authorize with PKCE.
  const verifier = randomBytes(32).toString("base64url"); const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: challenge, code_challenge_method: "S256", state: "xyz", scope: "wildfloweros", resource: B + "/mcp" });
  const a = await go("/oauth/authorize?" + q); assert.equal(a.status, 302); const consentUrl = a.headers.get("location")!; assert.match(consentUrl, /^\/oauth\/consent\?g=/); console.log("ok authorize -> consent");
  // 3. Not signed in: consent sends to Google sign-in.
  const c0 = await go(consentUrl); assert.equal(c0.status, 302); assert.match(c0.headers.get("location")!, /^\/api\/login\?next=/); console.log("ok consent -> sign in");
  // 4. Sign in (dev) and come back.
  const d = await go("/api/auth/dev?email=tl1@school.org&next=" + encodeURIComponent(consentUrl)); assert.equal(d.status, 302, await d.text()); assert.equal(d.headers.get("location"), consentUrl); console.log("ok dev sign in");
  const page = await (await go(consentUrl)).text(); assert.match(page, /tl1@school.org/);
  const approve = page.match(/href="(\/oauth\/approve[^"]+)"/)![1].replace(/&amp;/g, "&"); console.log("ok consent page");
  const bad = await go(approve.replace(/t=[^&]+/, "t=wrong")); assert.equal(bad.status, 400); console.log("ok wrong approval token refused");
  const ap = await go(approve); assert.equal(ap.status, 302); const back = new URL(ap.headers.get("location")!); assert.equal(back.searchParams.get("state"), "xyz"); const code = back.searchParams.get("code")!; console.log("ok approve -> code");
  const again = await go(approve); assert.equal(again.status, 400); console.log("ok approval single use");
  // 5. Exchange the code.
  const tokRes = await go("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: "https://claude.ai/api/mcp/auth_callback" }).toString() });
  const tok = await tokRes.json(); assert.ok(tok.access_token, JSON.stringify(tok)); console.log("ok token");
  const reuse = await (await go("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id }).toString() })).json(); assert.ok(reuse.error); console.log("ok code single use");
  // 6. Call tools.
  cookie = "";
  const rpc = async (method: string, params: any, token = tok.access_token) => {
    const r = await go("/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return { status: r.status, body: await r.json() };
  };
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }); assert.equal(init.status, 200, JSON.stringify(init.body)); assert.match(init.body.result.instructions, /Facilities Toolkit/); console.log("ok initialize");
  const list = await rpc("tools/list", {}); const names = list.body.result.tools.map((t: any) => t.name); assert.ok(names.includes("facilities_update")); console.log("ok tools/list", names.length, "tools");
  assert.ok(names.includes("facilities_start_search"));
  assert.ok(!names.includes("facilities_create_project"));
  assert.ok(!names.includes("facilities_link_school"));
  const [leader] = await asSystem(q => q("SELECT id FROM public.users WHERE email='tl1@school.org'"));
  const school = await fixtureSchool(leader.id, { name: "Connector school" });
  school.window = null;
  const start = async (confirmation_key?: string) => {
    const call = await rpc("tools/call", { name: "facilities_start_search", arguments: { school_key: school.schoolKey, confirmation_key } });
    assert.equal(call.status, 200);
    assert.ok(!call.body.result.isError, call.body.result.content[0].text);
    return JSON.parse(call.body.result.content[0].text);
  };
  const preview = await start();
  assert.equal(preview.step, "preview");
  assert.equal(school.window, null);
  const data = await start(preview.confirmation_key);
  assert.ok(school.window);
  assert.equal(data.project.school_key, school.schoolKey);
  assert.equal(data.project.your_role, "owner");
  console.log("ok preview then open the school's Field Guide search via connector");
  const h = await rpc("tools/call", { name: "facilities_history", arguments: { project_id: data.project.id } }); assert.equal(JSON.parse(h.body.result.content[0].text)[0].source, "claude"); console.log("ok history shows claude");
  // 7. Refresh and revoke.
  const ref = await (await go("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: reg.client_id }).toString() })).json(); assert.ok(ref.access_token, JSON.stringify(ref)); console.log("ok refresh");
  const bogus = await rpc("tools/list", {}, "nope"); assert.equal(bogus.status, 401); console.log("ok bad token 401");
  // 8. Web routes as the signed-in person.
  cookie = ""; await go("/api/auth/dev?email=tl2@other.org");
  const mine = await (await go("/api/facilities/projects")).json(); assert.ok(!mine.some((p: any) => p.id === data.project.id)); console.log("ok web: other school does not see it");
  const forbidden = await go(`/api/facilities/projects/${data.project.id}`); assert.equal(forbidden.status, 404); console.log("ok web: 404 for others");
  cookie = ""; const anon = await go("/api/facilities/projects"); assert.equal(anon.status, 401); console.log("ok web: signed out 401");
  console.log("CONNECTOR FLOW PASSES");
} finally { srv.close(); await cleanupFacilities(); await closePlatformPool(); await pool.end(); }
