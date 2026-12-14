// Stripe reading (server/platform/finance/stripe.ts) against a stand-in Stripe: keys, sign-in, the tuition numbers.
// No network, no database. npx tsx server/platform/tests/finance-stripe.test.ts
import assert from "node:assert/strict";
import * as st from "../finance/stripe";
import { writeAllowed } from "../../staging";

// keys: restricted only
assert.throws(() => st.checkKey("sk_live_abcdefghijklmnop"), /secret key/);
assert.throws(() => st.checkKey("pk_live_abcdefghijklmnop"), /restricted key/);
assert.throws(() => st.checkKey(""), /restricted key/);
assert.deepEqual(st.checkKey("  rk_test_abcdefghijklmnop "), { key: "rk_test_abcdefghijklmnop", mode: "test" });
assert.equal(st.checkKey("rk_live_ABCdef0123456789").mode, "live");

// sign-in
assert.equal(st.oauthConfig({} as NodeJS.ProcessEnv), null);
const oc = st.oauthConfig({ STRIPE_CONNECT_CLIENT_ID: "ca_1", STRIPE_SECRET_KEY: "sk_test_plat" } as NodeJS.ProcessEnv)!;
const au = new URL(st.authorizeUrl(oc, "https://app.example.org/api/finance/stripe/callback", "s"));
assert.equal(au.searchParams.get("scope"), "read_only");
assert.equal(au.searchParams.get("client_id"), "ca_1");
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
{
  const seen: any[] = [];
  const f = (async (url: string, init: any) => { seen.push([url, init.body, init.headers.Authorization]); return json(200, { stripe_user_id: "acct_9", livemode: false }); }) as unknown as typeof fetch;
  assert.deepEqual(await st.exchangeCode(oc, "c0de", f), { accountId: "acct_9", livemode: false });
  assert.deepEqual(seen[0], [st.TOKEN_URL, "grant_type=authorization_code&code=c0de", "Bearer sk_test_plat"]);
  await st.deauthorize(oc, "acct_9", f);
  assert.deepEqual(seen[1], [st.DEAUTHORIZE_URL, "client_id=ca_1&stripe_user_id=acct_9", "Bearer sk_test_plat"]);
}

// a stand-in account: Nov and Dec 2026 in a year starting Jul 1
const t = (iso: string) => Math.floor(Date.parse(`${iso}T18:00:00Z`) / 1000);
const CHARGES = [
  { id: "ch_1", currency: "usd", status: "succeeded", paid: true, amount: 145000, amount_refunded: 0, created: t("2026-11-01"), billing_details: { name: "Rivera" } },
  { id: "ch_2", currency: "usd", status: "succeeded", paid: true, amount: 72500, amount_refunded: 2500, created: t("2026-12-01"), customer: { name: "Chen" } },
  { id: "ch_3", currency: "usd", status: "failed", paid: false, amount: 130500, created: t("2026-12-03"), billing_details: { name: "Okafor" }, outcome: { seller_message: "The bank declined the payment." } },
  { id: "ch_4", currency: "eur", status: "succeeded", paid: true, amount: 999, created: t("2026-12-04") },
];
const pages: Record<string, any> = {
  balance: { available: [{ currency: "usd", amount: 1702000 }], pending: [{ currency: "usd", amount: 50000 }] },
  account: { id: "acct_9", settings: { dashboard: { display_name: "Acorn Montessori" } } },
  invoices: { data: [{ id: "in_1", currency: "usd", amount_remaining: 145000, customer_name: "Rivera", due_date: t("2026-12-05") }, { id: "in_2", currency: "usd", amount_remaining: 0, customer_name: "Paid" }], has_more: false },
  payouts: { data: [{ id: "po_1", currency: "usd", amount: 1702000, arrival_date: t("2026-12-11"), status: "paid" }] },
  subscriptions: { data: Array.from({ length: 19 }, (_, i) => ({ id: `sub_${i}` })), has_more: false },
};
const calls: string[] = [];
const stripeFake = (async (url: string, init: any) => {
  const u = new URL(url);
  calls.push(`${u.pathname} ${init.headers["Stripe-Account"] ?? "-"}`);
  assert.equal(init.method ?? "GET", "GET");
  const p = u.pathname.replace("/v1/", "");
  if (p === "charges") {
    assert.equal(u.searchParams.get("created[gte]"), String(Math.floor(Date.parse("2026-07-01T06:00:00Z") / 1000)));
    // two pages, to follow has_more
    const after = u.searchParams.get("starting_after");
    return json(200, after ? { data: CHARGES.slice(2), has_more: false } : { data: CHARGES.slice(0, 2), has_more: true });
  }
  return json(200, pages[p]);
}) as unknown as typeof fetch;

const c = st.stripeClient("rk_test_x", stripeFake);
assert.deepEqual(await st.inspectKey(c), { accountId: "acct_9", name: "Acorn Montessori" });
const s = await st.readSnapshot(c, { since: "2026-07-01", today: "2026-12-14", mode: "test", name: "Acorn Montessori" });
assert.deepEqual(s.balance, { available: 17020, pending: 500 });
assert.equal(s.months.length, 6);
assert.deepEqual(s.months.find((m) => m.label === "Nov"), { key: 2026 * 12 + 10, label: "Nov", year: 2026, collected: 1450, failed: 0, refunded: 0 });
assert.deepEqual(s.month, { label: "Dec so far", collected: 700, failed: 1305, payments: 1 });
assert.deepEqual(s.failed, [{ date: "2026-12-03", who: "Okafor", amount: 1305, reason: "The bank declined the payment." }]);
assert.deepEqual(s.openInvoices, [{ id: "in_1", who: "Rivera", amount: 1450, due: "2026-12-05", daysLate: 9 }]);
assert.deepEqual(s.payouts, [{ id: "po_1", arrives: "2026-12-11", amount: 17020, status: "paid" }]);
assert.equal(s.autopay.subscriptions, 19);

// with the platform key, every call names the school's account
calls.length = 0;
await st.readSnapshot(st.stripeClient("sk_test_plat", stripeFake, "acct_9"), { since: "2026-07-01", today: "2026-12-14", mode: "test", name: null });
assert.ok(calls.every((x) => x.endsWith(" acct_9")));

// a deleted key asks for a new one; a key without a permission says which
await assert.rejects(st.stripeClient("rk_test_x", (async () => json(401, {})) as unknown as typeof fetch).get("balance"), (e: any) => e.reconnect === true);
await assert.rejects(st.stripeClient("rk_test_x", (async () => json(403, {})) as unknown as typeof fetch).get("payouts"), /can't read payouts/);

// staging: the Stripe sign-in passes, nothing else may write to Stripe
const stg = { MW_STAGING: "1" } as NodeJS.ProcessEnv;
assert.equal(writeAllowed(st.TOKEN_URL, "POST", stg), true);
assert.equal(writeAllowed("https://api.stripe.com/v1/charges", "POST", stg), false);

console.log("finance-stripe: ok");
