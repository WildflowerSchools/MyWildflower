// Finance connections (Dec 14 2026). A school keeps its own QuickBooks Online (and, next, Stripe and Gusto) and
// connects it here; the finance pages then show its real numbers instead of the sample ones.
//
// Who does what: the school's own people connect, disconnect, refresh and read (checked as themselves, RLS). The
// sign-ins themselves (finance_tokens) are only ever touched as the server, sealed with FINANCE_TOKEN_KEY, and never
// sent to a browser. Reading QuickBooks happens when someone at the school opens finance and the last read is stale,
// or presses Refresh; nothing runs in the background.

import { appBaseUrl } from "../mcp";
import { asSystem, asUser, type Q } from "../db";
import { compute, cleanInputs } from "../plan/model";
import { fiscalYearEnd } from "../plan/staff";
import { remainingCash } from "./remainingCash";
import * as qbo from "./quickbooks";
import * as stripe from "./stripe";
import * as gusto from "./gusto";
import { newState, seal, tokenKeyConfigured, unseal } from "./secrets";

export type Person = { userId: string; email: string };
export type Provider = "quickbooks" | "stripe" | "gusto";
export const PROVIDERS: Provider[] = ["quickbooks", "stripe", "gusto"];
export class FinanceError extends Error { constructor(public status: number, message: string) { super(message); } }

/** A snapshot older than this is read again when someone opens finance. */
export const STALE_AFTER_MS = 30 * 60 * 1000;
const STATE_TTL_MS = 15 * 60 * 1000;
const TIME_ZONE = "America/Chicago";

/** Today as YYYY-MM-DD in Central time (Field Guide's dates are Central too). */
export const today = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

const schoolKey = (v: unknown): string => {
  const s = String(v ?? "").trim();
  if (!s || s.length > 100) throw new FinanceError(400, "Which school?");
  return s;
};
const provider = (v: unknown): Provider => {
  if (!PROVIDERS.includes(v as Provider)) throw new FinanceError(404, "Unknown connection.");
  return v as Provider;
};

async function mustBeAtSchool(q: Q, key: string, reading = false) {
  const [db] = await q<{ combined: boolean }>("SELECT to_regnamespace('school_access') IS NOT NULL AS combined");
  if (db.combined) {
    const [permission] = await q<{ mode: string | null }>("SELECT wf_finance_access($1) AS mode", [key]);
    if (permission.mode === "manage") return true;
    if (reading && permission.mode === "review") return false;
    throw new FinanceError(403, "You don't have permission for this financial action at this school.");
  }
  const ok = await q<{ ok: boolean }>("SELECT $1 IN (SELECT wf_my_school_keys()) AS ok", [key]);
  if (!ok[0]?.ok) throw new FinanceError(403, "Only people at this school can see its finances.");
  return true;
}
const atSchool = (p: Person, key: string) => asUser(p.userId, (q) => mustBeAtSchool(q, key));

/** Whether each provider can be connected on this server (its keys and the token key are set). */
export function available(env: NodeJS.ProcessEnv = process.env) {
  const sealing = tokenKeyConfigured(env);
  const q = qbo.qboConfig(env);
  return {
    quickbooks: { ready: sealing && !!q, environment: q?.environment ?? null },
    // A school's own read-only key needs nothing set up on the server but the token key.
    stripe: { ready: sealing, environment: null, signIn: sealing && !!stripe.oauthConfig(env) },
    gusto: { ready: sealing && !!gusto.gustoConfig(env), environment: gusto.gustoConfig(env)?.environment ?? null },
  };
}

const connectionOut = (r: any) => r && ({
  provider: r.provider, name: r.external_name, environment: r.environment, status: r.status,
  connectedAt: r.connected_at, lastReadAt: r.last_read_at, lastError: r.last_error,
});

/** What is connected for the school, and what could be. */
export async function connections(p: Person, rawKey: unknown) {
  const key = schoolKey(rawKey);
  const rows = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, key);
    return q("SELECT * FROM finance_connections WHERE school_key = $1", [key]);
  });
  const avail = available();
  return Object.fromEntries(PROVIDERS.map((pr) => [pr, { ...avail[pr], connection: connectionOut(rows.find((r) => r.provider === pr)) ?? null }]));
}

/* ---------- connecting ---------- */

const redirectUri = () => `${appBaseUrl()}${qbo.CALLBACK_PATH}`;
const gustoRedirect = () => `${appBaseUrl()}${gusto.CALLBACK_PATH}`;

/** Start connecting: remember who asked, for which school, and send them to the provider's sign-in. */
export async function startConnect(p: Person, rawKey: unknown, rawProvider: unknown): Promise<{ url: string }> {
  const key = schoolKey(rawKey);
  const pr = provider(rawProvider);
  await atSchool(p, key);
  const c = qbo.qboConfig();
  const gc = gusto.gustoConfig();
  if (pr === "gusto" && (!gc || !tokenKeyConfigured())) throw new FinanceError(503, "Gusto isn't set up on this server yet. Ask the MyWildflower team.");
  const sc = stripe.oauthConfig();
  if (pr === "quickbooks" && (!c || !tokenKeyConfigured())) throw new FinanceError(503, "QuickBooks isn't set up on this server yet. Ask the MyWildflower team.");
  if (pr === "stripe" && (!sc || !tokenKeyConfigured())) throw new FinanceError(503, "Signing in with Stripe isn't set up yet. Paste a read-only key instead.");
  const state = newState();
  await asSystem(async (q) => {
    await q("DELETE FROM finance_oauth_states WHERE expires_at < now()");
    await q("INSERT INTO finance_oauth_states(state, school_key, provider, user_id, expires_at) VALUES ($1, $2, $3, $4, $5)",
      [state, key, pr, p.userId, new Date(Date.now() + STATE_TTL_MS)]);
  });
  if (pr === "gusto") return { url: gusto.authorizeUrl(gc!, gustoRedirect(), state) };
  return { url: pr === "stripe" ? stripe.authorizeUrl(sc!, `${appBaseUrl()}${stripe.CALLBACK_PATH}`, state) : qbo.authorizeUrl(c!, redirectUri(), state) };
}

/**
 * Stripe sends the person back here with ?code&state (or ?error). Same checks as QuickBooks: a fresh state this person
 * started, still at the school. Reads then use Wildflower's platform key with the school's account named.
 */
export async function stripeCallback(userId: string | null, query: Record<string, unknown>, deps: { fetch?: typeof fetch } = {}): Promise<string> {
  const state = String(query.state ?? "");
  const row = state ? (await asSystem((q) => q("DELETE FROM finance_oauth_states WHERE state = $1 RETURNING *", [state])))[0] : null;
  if (!row || row.provider !== "stripe" || new Date(row.expires_at).getTime() < Date.now()) return "/?finance=expired";
  const key = row.school_key as string;
  const back = (params: Record<string, string>) => backTo(key, { tab: "stripe", ...params });
  if (!userId || userId !== row.user_id) return back({ connect_error: "signed_in_as_someone_else" });
  if (query.error) return back({ connect_error: String(query.error) === "access_denied" ? "cancelled" : "refused" });
  const sc = stripe.oauthConfig();
  if (!sc) return back({ connect_error: "not_set_up" });
  try { await asUser(userId, (q) => mustBeAtSchool(q, key)); } catch { return back({ connect_error: "not_at_school" }); }
  let acct: { accountId: string; livemode: boolean };
  try { acct = await stripe.exchangeCode(sc, String(query.code ?? ""), deps.fetch); } catch (e: any) {
    console.error("[finance] Stripe code exchange failed:", e?.message ?? e);
    return back({ connect_error: "refused" });
  }
  let name: string | null = null;
  try { name = (await stripe.inspectKey(stripe.stripeClient(sc.platformKey, deps.fetch, acct.accountId))).name; } catch { /* named later, or never */ }
  await asSystem(async (q) => {
    await q(`INSERT INTO finance_connections(school_key, provider, external_id, external_name, environment, status, connected_by, connected_at, last_read_at, last_error)
             VALUES ($1, 'stripe', $2, $3, $4, 'connected', $5, now(), NULL, NULL)
             ON CONFLICT (school_key, provider) DO UPDATE SET external_id = EXCLUDED.external_id, external_name = EXCLUDED.external_name,
               environment = EXCLUDED.environment, status = 'connected', connected_by = EXCLUDED.connected_by, connected_at = now(),
               last_read_at = NULL, last_error = NULL`,
      [key, acct.accountId, name, acct.livemode ? "live" : "test", userId]);
    await q(`INSERT INTO finance_tokens(school_key, provider, sealed, access_expires_at, refresh_expires_at, updated_at)
             VALUES ($1, 'stripe', $2, NULL, NULL, now())
             ON CONFLICT (school_key, provider) DO UPDATE SET sealed = EXCLUDED.sealed, access_expires_at = NULL, refresh_expires_at = NULL, updated_at = now()`,
      [key, seal({ connected_account: acct.accountId })]);
    await q("DELETE FROM finance_snapshots WHERE school_key = $1 AND provider = 'stripe'", [key]);
  });
  try { await readStripe(userId, key, deps); } catch (e: any) { console.error("[finance] first Stripe read failed:", e?.message ?? e); }
  return back({ connected: "stripe" });
}

const backTo = (key: string, params: Record<string, string>) => {
  const { tab, ...rest } = params;
  // Stripe is connected from Finance > Settings and Gusto from Staff > Settings (both also in School settings), so they
  // land back there.
  const page = tab === "stripe" ? "/finance/settings" : tab === "gusto" ? "/staff" : "/finance";
  const first: Record<string, string> = tab === "gusto" ? { tab: "settings" } : {};
  return `/school/${encodeURIComponent(key)}${page}?${new URLSearchParams({ ...first, ...rest })}`;
};

/**
 * Intuit sends the person back here with ?code&state&realmId (or ?error). Returns where to send them next: the
 * school's finance page, saying whether it worked. The state must be one this person started in the last 15 minutes.
 */
export async function quickbooksCallback(userId: string | null, query: Record<string, unknown>, deps: { fetch?: typeof fetch } = {}): Promise<string> {
  const state = String(query.state ?? "");
  const row = state ? (await asSystem((q) => q("DELETE FROM finance_oauth_states WHERE state = $1 RETURNING *", [state])))[0] : null;
  if (!row || row.provider !== "quickbooks" || new Date(row.expires_at).getTime() < Date.now()) return "/?finance=expired";
  const key = row.school_key as string;
  if (!userId || userId !== row.user_id) return backTo(key, { connect_error: "signed_in_as_someone_else" });
  if (query.error) return backTo(key, { connect_error: String(query.error) === "access_denied" ? "cancelled" : "refused" });
  const code = String(query.code ?? ""), realmId = String(query.realmId ?? "");
  if (!code || !/^\d{1,40}$/.test(realmId)) return backTo(key, { connect_error: "refused" });
  const c = qbo.qboConfig();
  if (!c) return backTo(key, { connect_error: "not_set_up" });
  // The person must still be at the school.
  try { await asUser(userId, (q) => mustBeAtSchool(q, key)); } catch { return backTo(key, { connect_error: "not_at_school" }); }

  let tokens: qbo.Tokens;
  try { tokens = await qbo.exchangeCode(c, code, redirectUri(), deps.fetch); } catch (e: any) {
    console.error("[finance] QuickBooks code exchange failed:", e?.message ?? e);
    return backTo(key, { connect_error: "refused" });
  }
  const name = await qbo.companyName(qbo.qboClient(c, realmId, tokens.access_token, deps.fetch), realmId);
  await asSystem(async (q) => {
    await q(`INSERT INTO finance_connections(school_key, provider, external_id, external_name, environment, status, connected_by, connected_at, last_read_at, last_error)
             VALUES ($1, 'quickbooks', $2, $3, $4, 'connected', $5, now(), NULL, NULL)
             ON CONFLICT (school_key, provider) DO UPDATE SET external_id = EXCLUDED.external_id, external_name = EXCLUDED.external_name,
               environment = EXCLUDED.environment, status = 'connected', connected_by = EXCLUDED.connected_by, connected_at = now(),
               last_read_at = NULL, last_error = NULL`,
      [key, realmId, name, c.environment, userId]);
    await saveTokens(q, key, "quickbooks", tokens);
    // A different company than before: the old numbers must not show.
    await q("DELETE FROM finance_snapshots WHERE school_key = $1 AND provider = 'quickbooks'", [key]);
  });
  try { await readQuickBooks(userId, key, deps); } catch (e: any) {
    console.error("[finance] first QuickBooks read failed:", e?.message ?? e);
  }
  return backTo(key, { connected: "quickbooks" });
}

/** Gusto sends the person back here with ?code&state. Same checks as QuickBooks. Lands on Staff (payroll lives there). */
export async function gustoCallback(userId: string | null, query: Record<string, unknown>, deps: { fetch?: typeof fetch } = {}): Promise<string> {
  const state = String(query.state ?? "");
  const row = state ? (await asSystem((q) => q("DELETE FROM finance_oauth_states WHERE state = $1 RETURNING *", [state])))[0] : null;
  if (!row || row.provider !== "gusto" || new Date(row.expires_at).getTime() < Date.now()) return "/?finance=expired";
  const key = row.school_key as string;
  const back = (params: Record<string, string>) => backTo(key, { tab: "gusto", ...params });
  if (!userId || userId !== row.user_id) return back({ connect_error: "signed_in_as_someone_else" });
  if (query.error) return back({ connect_error: String(query.error) === "access_denied" ? "cancelled" : "refused" });
  const gc = gusto.gustoConfig();
  if (!gc) return back({ connect_error: "not_set_up" });
  try { await asUser(userId, (q) => mustBeAtSchool(q, key)); } catch { return back({ connect_error: "not_at_school" }); }
  let tokens: gusto.Tokens, co: { uuid: string; name: string | null };
  try {
    tokens = await gusto.exchangeCode(gc, String(query.code ?? ""), gustoRedirect(), deps.fetch);
    co = await gusto.companyOf(gusto.gustoClient(gc, tokens.access_token, deps.fetch));
  } catch (e: any) {
    console.error("[finance] Gusto connect failed:", e?.message ?? e);
    return back({ connect_error: "refused" });
  }
  await asSystem(async (q) => {
    await q(`INSERT INTO finance_connections(school_key, provider, external_id, external_name, environment, status, connected_by, connected_at, last_read_at, last_error)
             VALUES ($1, 'gusto', $2, $3, $4, 'connected', $5, now(), NULL, NULL)
             ON CONFLICT (school_key, provider) DO UPDATE SET external_id = EXCLUDED.external_id, external_name = EXCLUDED.external_name,
               environment = EXCLUDED.environment, status = 'connected', connected_by = EXCLUDED.connected_by, connected_at = now(),
               last_read_at = NULL, last_error = NULL`,
      [key, co.uuid, co.name, gc.environment, userId]);
    await saveTokens(q, key, "gusto", { ...tokens, refreshExpiresAt: null });
    await q("DELETE FROM finance_snapshots WHERE school_key = $1 AND provider = 'gusto'", [key]);
  });
  try { await readGusto(userId, key, deps); } catch (e: any) { console.error("[finance] first Gusto read failed:", e?.message ?? e); }
  return back({ connected: "gusto" });
}

async function saveTokens(q: Q, key: string, pr: Provider, t: qbo.Tokens) {
  await q(`INSERT INTO finance_tokens(school_key, provider, sealed, access_expires_at, refresh_expires_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, now())
           ON CONFLICT (school_key, provider) DO UPDATE SET sealed = EXCLUDED.sealed, access_expires_at = EXCLUDED.access_expires_at,
             refresh_expires_at = EXCLUDED.refresh_expires_at, updated_at = now()`,
    [key, pr, seal({ access_token: t.access_token, refresh_token: t.refresh_token }), t.accessExpiresAt, t.refreshExpiresAt]);
}

/**
 * Connect Stripe with the school's own restricted, read-only key. The key is checked against Stripe first (it must be
 * able to read the balance), then sealed; the first read follows.
 */
export async function connectStripeKey(p: Person, rawKey: unknown, apiKey: unknown, deps: { fetch?: typeof fetch; today?: string } = {}) {
  const key = schoolKey(rawKey);
  await atSchool(p, key);
  if (!tokenKeyConfigured()) throw new FinanceError(503, "Connecting Stripe isn't set up on this server yet. Ask the MyWildflower team.");
  let checked: { key: string; mode: "live" | "test" };
  try { checked = stripe.checkKey(apiKey); } catch (e: any) { throw new FinanceError(400, e.message); }
  let who: { accountId: string | null; name: string | null };
  try { who = await stripe.inspectKey(stripe.stripeClient(checked.key, deps.fetch)); } catch (e: any) {
    throw new FinanceError(400, e instanceof stripe.StripeError ? e.message : "Stripe didn't answer just now. Try again in a minute.");
  }
  const externalId = who.accountId ?? `key ending ${checked.key.slice(-4)}`;
  await asSystem(async (q) => {
    await q(`INSERT INTO finance_connections(school_key, provider, external_id, external_name, environment, status, connected_by, connected_at, last_read_at, last_error)
             VALUES ($1, 'stripe', $2, $3, $4, 'connected', $5, now(), NULL, NULL)
             ON CONFLICT (school_key, provider) DO UPDATE SET external_id = EXCLUDED.external_id, external_name = EXCLUDED.external_name,
               environment = EXCLUDED.environment, status = 'connected', connected_by = EXCLUDED.connected_by, connected_at = now(),
               last_read_at = NULL, last_error = NULL`,
      [key, externalId, who.name, checked.mode, p.userId]);
    await q(`INSERT INTO finance_tokens(school_key, provider, sealed, access_expires_at, refresh_expires_at, updated_at)
             VALUES ($1, 'stripe', $2, NULL, NULL, now())
             ON CONFLICT (school_key, provider) DO UPDATE SET sealed = EXCLUDED.sealed, access_expires_at = NULL, refresh_expires_at = NULL, updated_at = now()`,
      [key, seal({ api_key: checked.key })]);
    await q("DELETE FROM finance_snapshots WHERE school_key = $1 AND provider = 'stripe'", [key]);
  });
  try { await readStripe(p.userId, key, deps); } catch (e: any) {
    console.error("[finance] first Stripe read failed:", e?.message ?? e);
  }
  return connections(p, key);
}

/** Disconnect: tell the provider to forget the sign-in (best effort), then remove it and the numbers read with it. */
export async function disconnect(p: Person, rawKey: unknown, rawProvider: unknown, deps: { fetch?: typeof fetch } = {}) {
  const key = schoolKey(rawKey);
  const pr = provider(rawProvider);
  await atSchool(p, key);
  const tok = await asSystem((q) => q("SELECT sealed FROM finance_tokens WHERE school_key = $1 AND provider = $2", [key, pr]));
  const c = qbo.qboConfig();
  const sc = stripe.oauthConfig();
  try {
    if (pr === "quickbooks" && c && tok[0]) await qbo.revoke(c, unseal(tok[0].sealed).refresh_token, deps.fetch);
    const acct = tok[0] ? unseal(tok[0].sealed).connected_account : null;
    if (pr === "stripe" && sc && acct) await stripe.deauthorize(sc, acct, deps.fetch);
  } catch { /* the key changed or the token is gone: removing it here is what matters */ }
  await asSystem(async (q) => {
    await q("DELETE FROM finance_connections WHERE school_key = $1 AND provider = $2", [key, pr]);
    await q("DELETE FROM finance_snapshots WHERE school_key = $1 AND provider = $2", [key, pr]);
  });
  return connections(p, key);
}

/* ---------- reading ---------- */

/** A usable QuickBooks access token for the school, refreshed (and the new pair saved) when it has run out. */
async function quickbooksAccess(key: string, c: qbo.QboConfig, force: boolean, f?: typeof fetch): Promise<{ token: string; realmId: string }> {
  // One transaction with the row locked: Intuit rotates the refresh token on every use, so two refreshes at once would
  // leave one holding a dead token.
  return asSystem(async (q) => {
    const [r] = await q(`SELECT t.sealed, t.access_expires_at, c.external_id, c.status
                           FROM finance_tokens t JOIN finance_connections c USING (school_key, provider)
                          WHERE t.school_key = $1 AND t.provider = 'quickbooks' FOR UPDATE OF t`, [key]);
    if (!r) throw new FinanceError(409, "QuickBooks isn't connected.");
    if (r.status === "needs_reconnect") throw new FinanceError(409, "QuickBooks needs to be connected again.");
    const t = unseal<{ access_token: string; refresh_token: string }>(r.sealed);
    if (!force && new Date(r.access_expires_at).getTime() - Date.now() > 120_000) return { token: t.access_token, realmId: r.external_id };
    try {
      const fresh = await qbo.refreshTokens(c, t.refresh_token, f);
      await saveTokens(q, key, "quickbooks", fresh);
      return { token: fresh.access_token, realmId: r.external_id };
    } catch (e: any) {
      if (e instanceof qbo.QboError && e.reconnect) {
        // Commit the mark even though we fail: run it outside this (rolled-back) transaction.
        setImmediate(() => { void markReconnect(key, "quickbooks", "QuickBooks asked to be connected again."); });
        throw new FinanceError(409, "QuickBooks needs to be connected again.");
      }
      throw e;
    }
  });
}

async function markReconnect(key: string, pr: Provider, why: string) {
  await asSystem((q) => q("UPDATE finance_connections SET status = 'needs_reconnect', last_error = $3 WHERE school_key = $1 AND provider = $2", [key, pr, why]))
    .catch((e) => console.error("[finance] could not mark reconnect:", e?.message ?? e));
}

const reading = new Map<string, Promise<void>>();

/** Read the school's QuickBooks now and keep the result. One read per school at a time. */
export async function readQuickBooks(userId: string, key: string, deps: { fetch?: typeof fetch; today?: string } = {}): Promise<void> {
  const busy = reading.get(key);
  if (busy) return busy;
  const run = (async () => {
    const c = qbo.qboConfig();
    if (!c) throw new FinanceError(503, "QuickBooks isn't set up on this server.");
    const fy = await fiscalYearEnd(userId, key);
    const go = async (force: boolean) => {
      const { token, realmId } = await quickbooksAccess(key, c, force, deps.fetch);
      const client = qbo.qboClient(c, realmId, token, deps.fetch);
      const [name, snap] = await Promise.all([
        qbo.companyName(client, realmId),
        qbo.readSnapshot(client, { boardHistory: true, fyEndMonth: fy.month, today: deps.today ?? today(), environment: c.environment }),
      ]);
      snap.company.name = name;
      return { snap, name };
    };
    let out;
    try { out = await go(false); } catch (e) {
      if (e instanceof qbo.QboError && e.status === 401) out = await go(true); else throw e;
    }
    await asSystem(async (q) => {
      await q(`INSERT INTO finance_snapshots(school_key, provider, data, read_at) VALUES ($1, 'quickbooks', $2, now())
               ON CONFLICT (school_key, provider) DO UPDATE SET data = EXCLUDED.data, read_at = now()`, [key, out.snap]);
      await q("UPDATE finance_connections SET last_read_at = now(), last_error = NULL, external_name = COALESCE($2, external_name) WHERE school_key = $1 AND provider = 'quickbooks'", [key, out.name]);
    });
  })();
  reading.set(key, run);
  try { await run; } catch (e: any) {
    if (!(e instanceof FinanceError)) {
      await asSystem((q) => q("UPDATE finance_connections SET last_error = $2 WHERE school_key = $1 AND provider = 'quickbooks'", [key, String(e?.message ?? e).slice(0, 900)])).catch(() => undefined);
    }
    throw e;
  } finally { reading.delete(key); }
}

/** Read the school's Stripe now and keep the result. One read per school at a time. */
export async function readStripe(userId: string, key: string, deps: { fetch?: typeof fetch; today?: string } = {}): Promise<void> {
  const lock = `stripe:${key}`;
  const busy = reading.get(lock);
  if (busy) return busy;
  const run = (async () => {
    const [row] = await asSystem((q) => q(`SELECT t.sealed, c.environment, c.external_name, c.status FROM finance_tokens t JOIN finance_connections c USING (school_key, provider)
                                           WHERE t.school_key = $1 AND t.provider = 'stripe'`, [key]));
    if (!row) throw new FinanceError(409, "Stripe isn't connected.");
    if (row.status === "needs_reconnect") throw new FinanceError(409, "Stripe needs a new key.");
    const fy = await fiscalYearEnd(userId, key);
    const day = deps.today ?? today();
    const since = qbo.fiscalYear(fy.month, day).startDate;
    let snap: stripe.StripeSnapshot;
    try {
      const cred = unseal<{ api_key?: string; connected_account?: string }>(row.sealed);
      const sc = stripe.oauthConfig();
      if (cred.connected_account && !sc) throw new FinanceError(503, "Signing in with Stripe isn't set up on this server any more.");
      const client = cred.connected_account ? stripe.stripeClient(sc!.platformKey, deps.fetch, cred.connected_account) : stripe.stripeClient(cred.api_key!, deps.fetch);
      snap = await stripe.readSnapshot(client, { since, today: day, mode: row.environment, name: row.external_name });
    } catch (e: any) {
      if (e instanceof stripe.StripeError && e.reconnect) {
        await markReconnect(key, "stripe", e.message);
        throw new FinanceError(409, "Stripe needs a new key.");
      }
      throw e;
    }
    await asSystem(async (q) => {
      await q(`INSERT INTO finance_snapshots(school_key, provider, data, read_at) VALUES ($1, 'stripe', $2, now())
               ON CONFLICT (school_key, provider) DO UPDATE SET data = EXCLUDED.data, read_at = now()`, [key, snap]);
      await q("UPDATE finance_connections SET last_read_at = now(), last_error = NULL WHERE school_key = $1 AND provider = 'stripe'", [key]);
    });
  })();
  reading.set(lock, run);
  try { await run; } catch (e: any) {
    if (!(e instanceof FinanceError)) {
      await asSystem((q) => q("UPDATE finance_connections SET last_error = $2 WHERE school_key = $1 AND provider = 'stripe'", [key, String(e?.message ?? e).slice(0, 900)])).catch(() => undefined);
    }
    throw e;
  } finally { reading.delete(lock); }
}

/** A usable Gusto access token, refreshed under a row lock (Gusto's refresh tokens work once). */
async function gustoAccess(key: string, c: gusto.GustoConfig, force: boolean, f?: typeof fetch): Promise<{ token: string; company: string }> {
  return asSystem(async (q) => {
    const [r] = await q(`SELECT t.sealed, t.access_expires_at, c.external_id, c.status
                           FROM finance_tokens t JOIN finance_connections c USING (school_key, provider)
                          WHERE t.school_key = $1 AND t.provider = 'gusto' FOR UPDATE OF t`, [key]);
    if (!r) throw new FinanceError(409, "Gusto isn't connected.");
    if (r.status === "needs_reconnect") throw new FinanceError(409, "Gusto needs to be connected again.");
    const t = unseal<{ access_token: string; refresh_token: string }>(r.sealed);
    if (!force && new Date(r.access_expires_at).getTime() - Date.now() > 120_000) return { token: t.access_token, company: r.external_id };
    try {
      const fresh = await gusto.refreshTokens(c, t.refresh_token, gustoRedirect(), f);
      await saveTokens(q, key, "gusto", { ...fresh, refreshExpiresAt: null });
      return { token: fresh.access_token, company: r.external_id };
    } catch (e: any) {
      if (e instanceof gusto.GustoError && e.reconnect) {
        setImmediate(() => { void markReconnect(key, "gusto", "Gusto asked to be connected again."); });
        throw new FinanceError(409, "Gusto needs to be connected again.");
      }
      throw e;
    }
  });
}

/** Read the school's Gusto now and keep the result. One read per school at a time. */
export async function readGusto(userId: string, key: string, deps: { fetch?: typeof fetch; today?: string } = {}): Promise<void> {
  const lock = `gusto:${key}`;
  const busy = reading.get(lock);
  if (busy) return busy;
  const run = (async () => {
    const c = gusto.gustoConfig();
    if (!c) throw new FinanceError(503, "Gusto isn't set up on this server.");
    const fy = await fiscalYearEnd(userId, key);
    const day = deps.today ?? today();
    const since = qbo.fiscalYear(fy.month, day).startDate;
    const [conn] = await asSystem((q) => q("SELECT external_name FROM finance_connections WHERE school_key = $1 AND provider = 'gusto'", [key]));
    const go = async (force: boolean) => {
      const { token, company } = await gustoAccess(key, c, force, deps.fetch);
      return gusto.readSnapshot(gusto.gustoClient(c, token, deps.fetch), company, { since, today: day, environment: c.environment, name: conn?.external_name ?? null });
    };
    let snap;
    try { snap = await go(false); } catch (e) {
      if (e instanceof gusto.GustoError && e.status === 401) snap = await go(true); else throw e;
    }
    await asSystem(async (q) => {
      await q(`INSERT INTO finance_snapshots(school_key, provider, data, read_at) VALUES ($1, 'gusto', $2, now())
               ON CONFLICT (school_key, provider) DO UPDATE SET data = EXCLUDED.data, read_at = now()`, [key, snap]);
      await q("UPDATE finance_connections SET last_read_at = now(), last_error = NULL WHERE school_key = $1 AND provider = 'gusto'", [key]);
    });
  })();
  reading.set(lock, run);
  try { await run; } catch (e: any) {
    if (!(e instanceof FinanceError)) {
      await asSystem((q) => q("UPDATE finance_connections SET last_error = $2 WHERE school_key = $1 AND provider = 'gusto'", [key, "Gusto refresh failed. Please retry or reconnect."])).catch(() => undefined);
    }
    throw e;
  } finally { reading.delete(lock); }
}

/** The adopted budget for a fiscal year (the plan's year is the calendar year it starts in), as lines and totals. */
async function adoptedBudget(q: Q, key: string, books: qbo.QboSnapshot) {
  const planYear = books.fiscal.planYear;
  const [v] = await q("SELECT name, inputs, approved_on, outlook, ratification IS NOT NULL AS ratified FROM plan_versions WHERE school_key = $1 AND fiscal_year = $2 AND status = 'approved' ORDER BY approved_on DESC NULLS LAST LIMIT 1", [key, planYear]);
  if (!v) return null;
  const c = compute(cleanInputs(v.inputs));
  return { cash: v.ratified ? remainingCash(books, v.outlook) : null, name: v.name, approvedOn: v.approved_on, income: c.totalIncome, expenses: c.totalExpenses, incomeLines: c.income, expenseLines: c.expenses };
}

/**
 * Everything the finance pages show for a school: what is connected, the numbers last read from QuickBooks, and the
 * adopted budget for the same fiscal year. stale says the numbers are old enough that the page should ask for a read.
 */
export async function summary(p: Person, rawKey: unknown) {
  const key = schoolKey(rawKey);
  const { conns, snaps, canManage } = await asUser(p.userId, async (q) => {
    const canManage = await mustBeAtSchool(q, key, true);
    return {
      canManage, conns: await q("SELECT * FROM finance_connections WHERE school_key = $1", [key]),
      snaps: await q("SELECT provider, data, read_at FROM finance_snapshots WHERE school_key = $1", [key]),
    };
  });
  const qb = snaps.find((s) => s.provider === "quickbooks");
  const conn = conns.find((c) => c.provider === "quickbooks");
  const st = snaps.find((s) => s.provider === "stripe");
  const stConn = conns.find((c) => c.provider === "stripe");
  const gu = snaps.find((s) => s.provider === "gusto");
  const guConn = conns.find((c) => c.provider === "gusto");
  const old = (c: any, sn: any) => !!c && c.status === "connected" && (!sn || Date.now() - new Date(sn.read_at).getTime() > STALE_AFTER_MS);
  const budget = qb ? await asUser(p.userId, (q) => adoptedBudget(q, key, qb.data)).catch(() => null) : null;
  const avail = available();
  return {
    connections: Object.fromEntries(PROVIDERS.map((pr) => [pr, { ...avail[pr], connection: connectionOut(conns.find((c) => c.provider === pr)) ?? null }])),
    quickbooks: conn && qb ? { ...qb.data, readAt: qb.read_at } : null,
    stripe: stConn && st ? { ...st.data, readAt: st.read_at } : null,
    gusto: guConn && gu ? { company: gu.data.company, asOf: gu.data.asOf, payrolls: gu.data.payrolls, ytd: gu.data.ytd, next: gu.data.next, readAt: gu.read_at } : null,
    budget,
    canManage,
    stale: canManage && (old(conn, qb) || old(stConn, st) || old(guConn, gu)),
  };
}

/** Read the school's connected systems again now (Refresh, or a stale page), then return the summary. */
export async function refresh(p: Person, rawKey: unknown) {
  const key = schoolKey(rawKey);
  const conns = await asUser(p.userId, async (q) => {
    await mustBeAtSchool(q, key);
    return q("SELECT provider, status FROM finance_connections WHERE school_key = $1", [key]);
  });
  const live = conns.filter((c) => c.status === "connected");
  if (!conns.length) throw new FinanceError(409, "Nothing is connected yet.");
  const readers: Record<string, (u: string, k: string) => Promise<void>> = { quickbooks: readQuickBooks, stripe: readStripe, gusto: readGusto };
  const NAME: Record<string, string> = { quickbooks: "QuickBooks", stripe: "Stripe", gusto: "Gusto" };
  const results = await Promise.allSettled(live.filter((c) => readers[c.provider]).map((c) => readers[c.provider](p.userId, key)));
  const failed = live.filter((c) => readers[c.provider]).filter((_, i) => results[i].status === "rejected");
  results.forEach((r) => { if (r.status === "rejected" && !(r.reason instanceof FinanceError)) console.error("[finance] read failed:", r.reason?.message ?? r.reason); });
  const out = await summary(p, key);
  if (failed.length) {
    const first = (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
    throw new FinanceError(first instanceof FinanceError ? first.status : 502,
      first instanceof FinanceError ? first.message : `${failed.map((c) => NAME[c.provider]).join(" and ")} didn't answer just now. The numbers shown are from the last read.`);
  }
  return out;
}
