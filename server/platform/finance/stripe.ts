// Stripe, read with the school's own read-only key (Dec 14 2026). Many schools already take tuition through Stripe
// (their own account, or one Transparent Classroom set up). The school makes a restricted key in its Stripe dashboard
// with read access only and pastes it in Finance > Tuition > Set-up; MyWildflower then reads what tuition came in
// month by month, failed payments, open invoices, payouts on their way to the bank, and how many families are on
// autopay. Nothing is written to Stripe, and a key that can write is refused where Stripe lets us tell.

export const API = "https://api.stripe.com/v1";

// "Sign in with Stripe" (Connect OAuth, read_only scope). Stripe only lets a Connect application registered as an
// Extension use read_only and connect to accounts that already belong to another platform (as many schools' accounts
// do, through Transparent Classroom). Settings: STRIPE_SECRET_KEY (Wildflower's platform account) and
// STRIPE_CONNECT_CLIENT_ID (ca_...). The redirect URI registered in Connect settings is
// <APP_BASE_URL>/api/finance/stripe/callback. Without them, schools paste a read-only key instead.
export const AUTHORIZE_URL = "https://connect.stripe.com/oauth/authorize";
export const TOKEN_URL = "https://connect.stripe.com/oauth/token";
export const DEAUTHORIZE_URL = "https://connect.stripe.com/oauth/deauthorize";
export const CALLBACK_PATH = "/api/finance/stripe/callback";

export interface StripeOAuth { clientId: string; platformKey: string }
export function oauthConfig(env: NodeJS.ProcessEnv = process.env): StripeOAuth | null {
  const clientId = env.STRIPE_CONNECT_CLIENT_ID?.trim(), platformKey = env.STRIPE_SECRET_KEY?.trim();
  return clientId && platformKey ? { clientId, platformKey } : null;
}
export function authorizeUrl(c: StripeOAuth, redirectUri: string, state: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", c.clientId);
  u.searchParams.set("scope", "read_only");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  return u.toString();
}
/** Swap the code for the connected account's id. Reads then use the platform key with that account named. */
export async function exchangeCode(c: StripeOAuth, code: string, f: typeof fetch = fetch): Promise<{ accountId: string; livemode: boolean }> {
  const res = await f(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.platformKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code }).toString(),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || !body.stripe_user_id) throw new StripeError(res.status || 502, `Stripe sign-in failed (${body.error || res.status})`);
  return { accountId: String(body.stripe_user_id), livemode: !!body.livemode };
}
export async function deauthorize(c: StripeOAuth, accountId: string, f: typeof fetch = fetch): Promise<void> {
  await f(DEAUTHORIZE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.platformKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId, stripe_user_id: accountId }).toString(),
  }).catch(() => undefined);
}

export class StripeError extends Error {
  constructor(public status: number, message: string, public reconnect = false) { super(message); }
}

type Fetch = typeof fetch;

/** A restricted key (rk_live_ / rk_test_). Secret keys (sk_) can do anything and are refused. */
export function checkKey(raw: unknown): { key: string; mode: "live" | "test" } {
  const key = String(raw ?? "").trim();
  if (/^sk_(live|test)_/.test(key)) throw new StripeError(400, "That is the account's secret key, which can move money. Make a restricted key with read access instead (the steps are on the page).");
  const m = /^rk_(live|test)_[A-Za-z0-9]{10,200}$/.exec(key);
  if (!m) throw new StripeError(400, "That doesn't look like a Stripe restricted key. It starts with rk_live_ (or rk_test_ for a test account).");
  return { key, mode: m[1] as "live" | "test" };
}

/** A reader: with the school's own key, or with the platform key and the connected account (account set). */
export function stripeClient(key: string, f: Fetch = fetch, account?: string) {
  const get = async (path: string, params: Record<string, string | string[]> = {}): Promise<any> => {
    const u = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) for (const x of Array.isArray(v) ? v : [v]) u.searchParams.append(k, x);
    const res = await f(u.toString(), { headers: { Authorization: `Bearer ${key}`, "Stripe-Version": "2024-06-20", ...(account ? { "Stripe-Account": account } : {}) } });
    const body: any = await res.json().catch(() => null);
    if (res.status === 401) throw new StripeError(401, account ? "Stripe says the school's account is no longer connected." : "Stripe no longer accepts this key (it was deleted or rolled).", true);
    if (res.status === 403) throw new StripeError(403, `The key can't read ${path.split("/")[0]}. Give it read access to Balance, Charges, Customers, Invoices, Payouts and Subscriptions.`);
    if (!res.ok) throw new StripeError(res.status, `Stripe refused the request: ${body?.error?.message ?? `HTTP ${res.status}`}`);
    return body;
  };
  /** Every item of a list, following has_more, up to max items. */
  const all = async (path: string, params: Record<string, string | string[]>, max = 3000): Promise<any[]> => {
    const out: any[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await get(path, { ...params, limit: "100", ...(after ? { starting_after: after } : {}) });
      out.push(...(page?.data ?? []));
      if (!page?.has_more || out.length >= max || !page.data?.length) break;
      after = page.data[page.data.length - 1].id;
    }
    return out.slice(0, max);
  };
  return { get, all };
}
export type StripeClient = ReturnType<typeof stripeClient>;

/** Check a key works for reading, and name the account if the key may see it. */
export async function inspectKey(c: StripeClient): Promise<{ accountId: string | null; name: string | null }> {
  await c.get("balance"); // must work: without Balance read nothing else will either
  try {
    const a = await c.get("account");
    return { accountId: a?.id ?? null, name: a?.settings?.dashboard?.display_name || a?.business_profile?.name || null };
  } catch { return { accountId: null, name: null }; }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dollars = (cents: number) => Math.round(cents) / 100;
const TZ = "America/Chicago";
const dayOf = (unix: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(unix * 1000));
const monthIndex = (iso: string) => { const [y, m] = iso.split("-").map(Number); return y * 12 + (m - 1); };
const who = (ch: any) => ch?.billing_details?.name || (typeof ch?.customer === "object" ? ch.customer?.name || ch.customer?.email : null) || ch?.description || "A payment";

export interface StripeSnapshot {
  account: { name: string | null; mode: string };
  asOf: string;
  balance: { available: number; pending: number };
  months: Array<{ key: number; label: string; year: number; collected: number; failed: number; refunded: number }>;
  month: { label: string; collected: number; failed: number; payments: number };
  failed: Array<{ date: string; who: string; amount: number; reason: string | null }>;
  openInvoices: Array<{ id: string; who: string; amount: number; due: string | null; daysLate: number }>;
  payouts: Array<{ id: string; arrives: string; amount: number; status: string }>;
  autopay: { subscriptions: number };
}

/** Read what the tuition pages need, from the start of the fiscal year (YYYY-MM-DD) to today. */
export async function readSnapshot(c: StripeClient, opts: { since: string; today: string; mode: string; name: string | null }): Promise<StripeSnapshot> {
  const sinceUnix = Math.floor(Date.parse(`${opts.since}T06:00:00Z`) / 1000); // midnight Central, near enough
  const [balance, charges, invoices, payouts, subs] = await Promise.all([
    c.get("balance"),
    c.all("charges", { "created[gte]": String(sinceUnix), "expand[]": "data.customer" }),
    c.all("invoices", { status: "open" }, 500),
    c.get("payouts", { limit: "6" }),
    c.all("subscriptions", { status: "active" }, 1000),
  ]);
  const usd = (list: any[]) => (list ?? []).filter((b) => b.currency === "usd").reduce((n, b) => n + b.amount, 0);

  const startKey = monthIndex(opts.since), nowKey = monthIndex(opts.today);
  const months = Array.from({ length: Math.max(0, nowKey - startKey + 1) }, (_, i) => {
    const key = startKey + i;
    return { key, label: MONTHS[key % 12], year: Math.floor(key / 12), collected: 0, failed: 0, refunded: 0 };
  });
  const byKey = new Map(months.map((m) => [m.key, m]));
  let paymentsThisMonth = 0;
  const failed: StripeSnapshot["failed"] = [];
  for (const ch of charges) {
    if (ch.currency !== "usd") continue;
    const day = dayOf(ch.created);
    const m = byKey.get(monthIndex(day));
    if (!m) continue;
    if (ch.status === "succeeded" && ch.paid) {
      m.collected += ch.amount - (ch.amount_refunded ?? 0);
      m.refunded += ch.amount_refunded ?? 0;
      if (m.key === nowKey) paymentsThisMonth++;
    } else if (ch.status === "failed") {
      m.failed += ch.amount;
      if (Date.parse(opts.today) - Date.parse(day) <= 45 * 86_400_000) failed.push({ date: day, who: who(ch), amount: dollars(ch.amount), reason: ch.outcome?.seller_message ?? ch.failure_message ?? null });
    }
  }
  for (const m of months) { m.collected = dollars(m.collected); m.failed = dollars(m.failed); m.refunded = dollars(m.refunded); }
  const cur = byKey.get(nowKey);
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  return {
    account: { name: opts.name, mode: opts.mode },
    asOf: opts.today,
    balance: { available: dollars(usd(balance?.available)), pending: dollars(usd(balance?.pending)) },
    months,
    month: { label: `${MONTHS[nowKey % 12]} so far`, collected: cur?.collected ?? 0, failed: cur?.failed ?? 0, payments: paymentsThisMonth },
    failed: failed.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50),
    openInvoices: invoices
      .filter((i: any) => i.currency === "usd" && i.amount_remaining > 0)
      .map((i: any) => {
        const due = i.due_date ? dayOf(i.due_date) : null;
        return { id: String(i.id), who: i.customer_name || i.customer_email || "A family", amount: dollars(i.amount_remaining), due, daysLate: due && due < opts.today ? days(due, opts.today) : 0 };
      })
      .sort((a: any, b: any) => b.daysLate - a.daysLate),
    payouts: (payouts?.data ?? []).filter((p: any) => p.currency === "usd").map((p: any) => ({ id: String(p.id), arrives: dayOf(p.arrival_date), amount: dollars(p.amount), status: String(p.status) })),
    autopay: { subscriptions: subs.length },
  };
}
