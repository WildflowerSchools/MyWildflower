// The staging copy of the app: a second deployment, on a copy of production's data, where large changes are
// tried before they reach the live app. It runs the same code with MW_STAGING=1, which:
//   - lets only staff sign in (MyWildflower administrators, @wildflowerschools.org addresses, and the addresses
//     in STAGING_ALLOWED_EMAILS);
//   - sends email only to the addresses in STAGING_ALLOWED_EMAILS, with "[STAGING]" before the subject;
//   - refuses outside writes: any request other than GET or HEAD to a host outside its own short list
//     (its database, its file storage, Google sign-in tokens, OpenAI) fails instead of being sent, so nothing
//     is written to Field Guide, Google Drive or any other outside system;
//   - leaves the background jobs (nightly Library refresh, Field Guide sync) switched off.
// Outside staging (MW_STAGING unset) none of this does anything.

import { MailService } from "@sendgrid/mail";

export const STAFF_DOMAIN = "wildflowerschools.org";

export function isStaging(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MW_STAGING === "1" || env.MW_STAGING === "true";
}

const list = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Addresses that may get email from staging (and may sign in even if they are not staff). */
export function allowedEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set(list(env.STAGING_ALLOWED_EMAILS));
}

/** Whether this person may sign in. Always true outside staging. */
export function mayUseStaging(p: { email?: string | null; isAdmin?: boolean | null }, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isStaging(env)) return true;
  if (p.isAdmin) return true;
  const email = (p.email ?? "").trim().toLowerCase();
  if (!email) return false;
  return email.endsWith(`@${STAFF_DOMAIN}`) || allowedEmails(env).has(email);
}

export const STAGING_SIGN_IN_REFUSED = "This is the staging copy of MyWildflower. Only Wildflower staff can sign in here.";

/** Hosts staging may send writes to. Everything else gets GET and HEAD only. */
// Sign-in token endpoints count as reads: they write nothing to the outside system (QuickBooks and Stripe sign-in and
// sign-out).
const WRITE_HOSTS = ["localhost", "127.0.0.1", "::1", "storage.googleapis.com", "oauth2.googleapis.com", "api.openai.com",
  "oauth.platform.intuit.com", "developer.api.intuit.com", "connect.stripe.com",
  // Gusto's demo (test) host: its sign-in shares the API host, and a demo company holds no real payroll
  "api.gusto-demo.com"];
const WRITE_HOST_SUFFIXES = [".neon.tech", ".replit.dev", ".repl.co"];
// Field Guide lookups that send their question in a POST body (so emails stay out of URLs and logs) and change nothing.
const READ_ONLY_POSTS = ["/api/integrations/mywildflower/v1/directory/match", "/api/integrations/mywildflower/v1/people/lookup"];

export function writeAllowed(url: string, method: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return true;
  let host: string;
  try { host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, ""); } catch { return true; } // a relative URL is our own
  if (WRITE_HOSTS.includes(host) || WRITE_HOST_SUFFIXES.some((s) => host.endsWith(s))) return true;
  if (m === "POST" && READ_ONLY_POSTS.includes(new URL(url).pathname)) return true;
  const extra = list(env.STAGING_ALLOW_HOSTS);
  return extra.some((h) => host === h || host.endsWith(`.${h}`));
}

export class StagingBlocked extends Error {
  status = 503;
  constructor(what: string) { super(`Not sent: this is the staging copy, which does not write to outside systems (${what}).`); }
}

type Addr = string | { email: string; name?: string };
const addrOf = (a: Addr) => (typeof a === "string" ? (/<([^>]+)>/.exec(a)?.[1] ?? a) : a.email).trim().toLowerCase();

/** Keeps only allowed recipients in a SendGrid message; null when nobody is left. Exported for tests. */
export function filterMail<T extends Record<string, any>>(msg: T, allowed: Set<string>): T | null {
  const keep = (v: Addr | Addr[] | undefined) => {
    if (v == null) return v;
    const arr = (Array.isArray(v) ? v : [v]).filter((a) => allowed.has(addrOf(a)));
    return arr.length ? arr : undefined;
  };
  const out: Record<string, any> = { ...msg, subject: msg.subject ? `[STAGING] ${msg.subject}` : msg.subject };
  for (const k of ["to", "cc", "bcc"]) if (k in out) out[k] = keep(out[k]);
  if (Array.isArray(out.personalizations)) {
    out.personalizations = out.personalizations
      .map((p: Record<string, any>) => ({ ...p, to: keep(p.to), cc: keep(p.cc), bcc: keep(p.bcc), ...(p.subject ? { subject: `[STAGING] ${p.subject}` } : {}) }))
      .filter((p: Record<string, any>) => p.to);
    if (!out.personalizations.length) return null;
  } else if (!out.to) {
    return null;
  }
  return out as T;
}

let installed = false;
/** Call once at start-up, before anything sends mail or calls out. Does nothing outside staging. */
export function installStagingGuards(env: NodeJS.ProcessEnv = process.env): void {
  if (installed || !isStaging(env)) return;
  installed = true;
  console.warn("[staging] MW_STAGING is on: staff-only sign-in, email to the allowlist only, outside writes off, background jobs off.");

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
    const method = init?.method ?? (typeof input === "object" && input && "method" in input ? input.method : "GET");
    if (url && !writeAllowed(url, method ?? "GET", env)) {
      let host = url; try { host = new URL(url).hostname; } catch { /* keep */ }
      console.warn(`[staging] blocked ${method} ${host}`);
      throw new StagingBlocked(`${method} ${host}`);
    }
    return realFetch(input, init);
  }) as typeof fetch;

  const realSend = MailService.prototype.send;
  MailService.prototype.send = function (this: MailService, data: any, isMultiple?: boolean, cb?: any) {
    const allowed = allowedEmails(env);
    const msgs = Array.isArray(data) ? data : [data];
    const kept = msgs.map((m) => filterMail(m, allowed)).filter(Boolean);
    const dropped = msgs.length - kept.length;
    if (dropped) console.warn(`[staging] email not sent (recipient not on STAGING_ALLOWED_EMAILS): ${msgs.filter((m) => !filterMail(m, allowed)).map((m) => m.subject).join("; ")}`);
    if (!kept.length) return Promise.resolve([{ statusCode: 202, body: {}, headers: {} }, {}]) as any;
    return realSend.call(this, Array.isArray(data) ? kept : kept[0], isMultiple, cb);
  } as typeof MailService.prototype.send;
}

/**
 * The repository's .replit file carries the LIVE app's settings (its address, its storage bucket), and a staging Repl
 * that pulls the repository gets them too. So in staging those two come from staging's own Secrets instead:
 *   STAGING_APP_BASE_URL       the staging app's address (in the workspace, the workspace's own address is used);
 *   STAGING_STORAGE_BUCKET_ID  staging's own App Storage bucket (without it, uploads are off in staging).
 * Runs first thing at start-up (server/staging-env.ts). Does nothing outside staging.
 */
export function applyStagingEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (!isStaging(env)) return;
  const first = (v?: string) => (v ?? "").split(",")[0].trim();
  const base = env.REPLIT_DEPLOYMENT
    ? env.STAGING_APP_BASE_URL?.trim() || (first(env.REPLIT_DOMAINS) ? `https://${first(env.REPLIT_DOMAINS)}` : "")
    : first(env.REPLIT_DEV_DOMAIN) ? `https://${first(env.REPLIT_DEV_DOMAIN)}` : env.STAGING_APP_BASE_URL?.trim() || "";
  if (base) env.APP_BASE_URL = base.replace(/\/+$/, ""); else delete env.APP_BASE_URL;
  if (env.STAGING_STORAGE_BUCKET_ID?.trim()) env.MW_STORAGE_BUCKET_ID = env.STAGING_STORAGE_BUCKET_ID.trim();
  else delete env.MW_STORAGE_BUCKET_ID;
}

/** Background jobs run outside staging, or in staging only when STAGING_JOBS=1. */
export function backgroundJobsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isStaging(env) || env.STAGING_JOBS === "1";
}
