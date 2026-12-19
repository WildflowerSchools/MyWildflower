// Gusto reading (server/platform/finance/gusto.ts) against a stand-in Gusto: no network, no database.
// npx tsx server/platform/tests/finance-gusto.test.ts
import assert from "node:assert/strict";
import * as gu from "../finance/gusto";
import { writeAllowed } from "../../staging";

assert.equal(gu.gustoConfig({} as NodeJS.ProcessEnv), null);
const c = gu.gustoConfig({ GUSTO_CLIENT_ID: "gid", GUSTO_CLIENT_SECRET: "gsec" } as NodeJS.ProcessEnv)!;
assert.equal(c.base, "https://api.gusto-demo.com");
assert.equal(gu.gustoConfig({ GUSTO_CLIENT_ID: "a", GUSTO_CLIENT_SECRET: "b", GUSTO_ENVIRONMENT: "production" } as NodeJS.ProcessEnv)!.base, "https://api.gusto.com");
const au = new URL(gu.authorizeUrl(c, "https://app.example.org/api/finance/gusto/callback", "st"));
assert.equal(au.origin + au.pathname, "https://api.gusto-demo.com/oauth/authorize");
assert.equal(au.searchParams.get("state"), "st");

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
{
  const seen: any[] = [];
  const f = (async (url: string, init: any) => { seen.push([url, JSON.parse(init.body)]); return json(200, { access_token: "A2", refresh_token: "R2", expires_in: 7200 }); }) as unknown as typeof fetch;
  const t = await gu.refreshTokens(c, "R1", "https://x/cb", f);
  assert.equal(t.refresh_token, "R2");
  assert.equal(seen[0][0], "https://api.gusto-demo.com/oauth/token");
  assert.deepEqual(seen[0][1], { client_id: "gid", client_secret: "gsec", grant_type: "refresh_token", refresh_token: "R1", redirect_uri: "https://x/cb" });
  await assert.rejects(gu.refreshTokens(c, "dead", "x", (async () => json(401, { error: "invalid_grant" })) as unknown as typeof fetch), (e: any) => e.reconnect === true);
}

const calls: string[] = [];
const g = (async (url: string, init: any) => {
  const u = new URL(url);
  assert.equal(init.headers.Authorization, "Bearer A1");
  assert.equal(init.headers["X-Gusto-API-Version"], undefined); // the app's pinned version
  calls.push(u.pathname + "?" + u.searchParams.toString());
  if (u.pathname === "/v1/token_info") return json(200, { scope: "x", resource: { type: "Company", uuid: "co-1" } });
  if (u.pathname === "/v1/companies/co-1") return json(200, { uuid: "co-1", name: "Acorn LLC", trade_name: "Acorn Montessori" });
  assert.ok(!u.pathname.includes("/employees"));
  if (u.pathname === "/v1/companies/co-1/payrolls" && u.searchParams.get("processing_statuses") === "processed") {
    assert.equal(u.searchParams.get("include"), "totals");
    assert.equal(u.searchParams.get("start_date"), "2026-07-01");
    return json(200, u.searchParams.get("page") === "1" ? [
      { check_date: "2026-11-30", off_cycle: false, pay_period: { start_date: "2026-11-16", end_date: "2026-11-30" }, totals: { gross_pay: "11000.00", employer_taxes: "841.50", benefits: "600.00", company_debit: "12000.00", private_detail: "excluded-fixture" } },
      { check_date: "2026-12-12", off_cycle: true, pay_period: {}, totals: { gross_pay: "500.00", employer_taxes: "38.25", benefits: "0.00" } },
    ] : []);
  }
  if (u.pathname === "/v1/companies/co-1/payrolls") return json(200, u.searchParams.get("page") === "1" ? [
    { check_date: "2026-12-31", payroll_deadline: "2026-12-29T16:00:00-08:00", pay_period: { end_date: "2026-12-31" } },
    { check_date: "2026-12-15", payroll_deadline: "2026-12-13T16:00:00-08:00", pay_period: { end_date: "2026-12-15" } },
    { check_date: "2026-12-01" },
  ] : []);
  return json(404, { errors: [{ message: "nope" }] });
}) as unknown as typeof fetch;

const client = gu.gustoClient(c, "A1", g);
assert.deepEqual(await gu.companyOf(client), { uuid: "co-1", name: "Acorn Montessori" });
const s = await gu.readSnapshot(client, "co-1", { since: "2026-07-01", today: "2026-12-14", environment: "demo", name: "Acorn Montessori" });
assert.ok(!("people" in s));
assert.ok(!JSON.stringify(s).includes("excluded-fixture"));
assert.deepEqual(s.payrolls.map(p => p.companyDebit), [12000, null]);
await assert.rejects(gu.gustoClient(c, "A1", async () => json(400, { message: "excluded-fixture" })).get("v1/token_info"),
  (e: any) => e.status === 400 && !e.message.includes("excluded-fixture"));
assert.deepEqual(s.payrolls.map((p) => [p.checkDate, p.gross, p.cost, p.offCycle]), [["2026-11-30", 11000, 12441.5, false], ["2026-12-12", 500, 538.25, true]]);
assert.deepEqual(s.ytd, { gross: 11500, employerTaxes: 879.75, benefits: 600, cost: 12979.75 });
assert.deepEqual(s.next, { checkDate: "2026-12-15", deadline: "2026-12-13", periodEnd: "2026-12-15" });
assert.ok(calls.every((x) => !x.includes("POST")));

await assert.rejects(gu.gustoClient(c, "A1", (async () => new Response("", { status: 401 })) as unknown as typeof fetch).get("v1/token_info"), (e: any) => e.status === 401);
await assert.rejects(gu.companyOf(gu.gustoClient(c, "A1", (async () => json(200, { resource: { type: "Employee", uuid: "x" } })) as unknown as typeof fetch)), /isn't for a company/);

const stg = { MW_STAGING: "1" } as NodeJS.ProcessEnv;
assert.equal(writeAllowed("https://api.gusto-demo.com/oauth/token", "POST", stg), true);
assert.equal(writeAllowed("https://api.gusto.com/v1/companies/x/payrolls", "PUT", stg), false);

console.log("finance-gusto: ok");
