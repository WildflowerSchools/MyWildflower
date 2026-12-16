#!/usr/bin/env -S npx tsx
// Made-up tuition data in a Stripe TEST-MODE account, so Finance > Tuition has something to read on staging.
// It refuses any key that is not a test key (sk_test_...). Nothing here touches MyWildflower's database.
//
//   STRIPE_TEST_SEED_KEY=sk_test_... npx tsx scripts/stripe-test-data.ts            make the families and tuition
//   STRIPE_TEST_SEED_KEY=sk_test_... npx tsx scripts/stripe-test-data.ts --remove   take them away again
//   STRIPE_TEST_SEED_KEY=sk_test_... npx tsx scripts/stripe-test-data.ts --fees-only add only the two open fee invoices
//
// What it makes: 10 made-up families on monthly tuition subscriptions that started Aug 1 2026, moved forward month
// by month with Stripe test clocks so each month's payment carries that month's date. One family's card starts failing in
// November, so there are failed payments and a past-due invoice. Two families also get an open (unpaid) supplies-fee invoice.
// Everything carries metadata mw_seed=cloudflower so --remove finds it.

const KEY = (process.env.STRIPE_TEST_SEED_KEY ?? "").trim();
const fail = (m: string): never => { console.error(`Error: ${m}`); process.exit(1); };
if (!KEY.startsWith("sk_test_")) fail("STRIPE_TEST_SEED_KEY must be a Stripe TEST secret key (sk_test_...). Live keys are refused.");

const TAG = "cloudflower";
const API = "https://api.stripe.com/v1";

function form(body: Record<string, unknown>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === "object" ? form(item as any, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(item))));
    else if (typeof v === "object") form(v as any, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(method: "GET" | "POST" | "DELETE", path: string, body: Record<string, unknown> = {}): Promise<any> {
  const url = new URL(`${API}/${path}`);
  const init: RequestInit = { method, headers: { Authorization: `Bearer ${KEY}` } };
  if (method === "POST") { (init.headers as any)["Content-Type"] = "application/x-www-form-urlencoded"; init.body = form(body).toString(); }
  else for (const [k, v] of form(body)) url.searchParams.append(k, v);
  const res = await fetch(url, init);
  const out: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${out?.error?.message ?? res.status}`);
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const unix = (d: string) => Math.floor(new Date(`${d}T12:00:00Z`).getTime() / 1000);

async function waitReady(clock: string) {
  for (let i = 0; i < 120; i++) {
    const c = await stripe("GET", `test_helpers/test_clocks/${clock}`);
    if (c.status === "ready") return;
    if (c.status === "internal_failure") throw new Error(`test clock ${clock} failed`);
    await sleep(2000);
  }
  throw new Error(`test clock ${clock} took too long`);
}

async function remove() {
  const clocks = await stripe("GET", "test_helpers/test_clocks", { limit: 100 });
  let n = 0;
  for (const c of clocks.data) if (String(c.name ?? "").startsWith(`mw-seed-${TAG}`)) { await stripe("DELETE", `test_helpers/test_clocks/${c.id}`); n++; }
  const prods = await stripe("GET", "products", { limit: 100 });
  for (const p of prods.data) if (p.metadata?.mw_seed === TAG && p.active) await stripe("POST", `products/${p.id}`, { active: false });
  console.log(`Removed ${n} test clock(s) (their families, subscriptions and invoices go with them) and retired the tuition products.`);
}

/** Two open materials-fee invoices, sent and not yet paid. */
async function feeInvoices(ids: string[]) {
  for (const id of ids) {
    // pending_invoice_items_behavior: exclude lets an invoice start empty on accounts pinned to older API versions.
    const inv = await stripe("POST", "invoices", { customer: id, collection_method: "send_invoice", days_until_due: 30, pending_invoice_items_behavior: "exclude", description: "Materials fee, spring term", metadata: { mw_seed: TAG } });
    await stripe("POST", "invoiceitems", { customer: id, invoice: inv.id, amount: 15000, currency: "usd", description: "Materials fee" });
    await stripe("POST", `invoices/${inv.id}/finalize`, {});
  }
}

/** --fees-only: add just the fee invoices to two families an earlier run made. */
async function feesOnly() {
  const found = await stripe("GET", "customers/search", { query: `metadata['mw_seed']:'${TAG}'`, limit: 10 });
  const pick = found.data.filter((c: any) => ["Bennett family", "Chen family"].includes(c.name)).map((c: any) => c.id);
  if (pick.length < 2) fail("Couldn't find the Bennett and Chen test families. Run the full script first.");
  await feeInvoices(pick);
  console.log("Added 2 open materials-fee invoices.");
}

const FAMILIES = [
  { name: "Alvarez family", child: "Mateo Alvarez", tuition: 1150 },
  { name: "Bennett family", child: "June Bennett", tuition: 1150 },
  { name: "Chen family", child: "Lily Chen", tuition: 1325 },
  { name: "Diallo family", child: "Amadou Diallo", tuition: 1150 },
  { name: "Erikson family", child: "Freya Erikson", tuition: 1325 },
  { name: "Fischer family", child: "Noah Fischer", tuition: 975, card: "pm_card_chargeCustomerFail" },
  { name: "Gupta family", child: "Asha Gupta", tuition: 1150 },
  { name: "Hughes family", child: "Theo Hughes", tuition: 1325 },
  { name: "Ibarra family", child: "Sofia Ibarra", tuition: 1150 },
  { name: "Jensen family", child: "Ivy Jensen", tuition: 975 },
];
const START = "2026-08-01";

async function make() {
  const existing = await stripe("GET", "test_helpers/test_clocks", { limit: 100 });
  if (existing.data.some((c: any) => String(c.name ?? "").startsWith(`mw-seed-${TAG}`))) fail("The test data is already there. Run with --remove first to make it again.");

  const product = await stripe("POST", "products", { name: "Monthly tuition (test)", metadata: { mw_seed: TAG } });
  const prices = new Map<number, string>();
  for (const amt of [...new Set(FAMILIES.map((f) => f.tuition))]) {
    const p = await stripe("POST", "prices", { product: product.id, currency: "usd", unit_amount: amt * 100, recurring: { interval: "month" }, nickname: `Tuition $${amt}`, metadata: { mw_seed: TAG } });
    prices.set(amt, p.id);
  }

  // Stripe allows 3 customers per test clock.
  const clocks: string[] = [];
  for (let i = 0; i < FAMILIES.length; i += 3) {
    const c = await stripe("POST", "test_helpers/test_clocks", { frozen_time: unix(START), name: `mw-seed-${TAG}-${i / 3 + 1}` });
    clocks.push(c.id);
  }
  const customers: { id: string; clock: string; f: (typeof FAMILIES)[number] }[] = [];
  for (const [i, f] of FAMILIES.entries()) {
    const clock = clocks[Math.floor(i / 3)];
    const cust = await stripe("POST", "customers", {
      name: f.name, email: `${f.name.split(" ")[0].toLowerCase()}@example.org`, test_clock: clock,
      description: `Parent of ${f.child}`, metadata: { mw_seed: TAG, child: f.child },
    });
    const pm = await stripe("POST", "payment_methods/pm_card_visa/attach", { customer: cust.id });
    await stripe("POST", `customers/${cust.id}`, { invoice_settings: { default_payment_method: pm.id } });
    await stripe("POST", "subscriptions", { customer: cust.id, items: [{ price: prices.get(f.tuition) }], metadata: { mw_seed: TAG, child: f.child } });
    customers.push({ id: cust.id, clock, f });
  }
  console.log(`Made ${customers.length} families on tuition, starting ${START}.`);

  // Move each clock forward a month at a time to today, so every month bills and pays on its own date.
  const today = new Date();
  const months: string[] = [];
  for (let d = new Date(`${START}T12:00:00Z`); ; ) {
    d.setUTCMonth(d.getUTCMonth() + 1);
    if (d > today) break;
    months.push(d.toISOString().slice(0, 10));
  }
  const end = Math.floor(today.getTime() / 1000) - 3600;
  // A family whose card starts failing in November: paid Aug-Oct, then a failed payment and a past-due invoice.
  let switched = false;
  for (const t of [...months.map(unix), end]) {
    if (!switched && t >= unix("2026-11-01")) {
      for (const c of customers.filter((c) => c.f.card)) {
        const bad = await stripe("POST", `payment_methods/${c.f.card}/attach`, { customer: c.id });
        await stripe("POST", `customers/${c.id}`, { invoice_settings: { default_payment_method: bad.id } });
        const subs = await stripe("GET", "subscriptions", { customer: c.id, limit: 1 });
        if (subs.data[0]) await stripe("POST", `subscriptions/${subs.data[0].id}`, { default_payment_method: bad.id });
      }
      switched = true;
    }
    for (const c of clocks) await stripe("POST", `test_helpers/test_clocks/${c}/advance`, { frozen_time: t });
    for (const c of clocks) await waitReady(c);
    console.log(`  billed through ${new Date(t * 1000).toISOString().slice(0, 10)}`);
  }

  await feeInvoices(customers.slice(1, 3).map((c) => c.id));
  console.log("Added 2 open materials-fee invoices.");
  console.log("\nDone. Make a READ-ONLY restricted key (rk_test_...) in the same Stripe test account and paste it in Finance > Tuition > Set-up.");
}

try { process.argv.includes("--remove") ? await remove() : process.argv.includes("--fees-only") ? await feesOnly() : await make(); }
catch (e: any) { fail(e?.message ?? String(e)); }
