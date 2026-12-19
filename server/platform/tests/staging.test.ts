// The staging switch (server/staging.ts): who may sign in, which writes may leave, which mail is sent.
// No database needed: npx tsx server/platform/tests/staging.test.ts
import assert from "node:assert/strict";
import { MailService } from "@sendgrid/mail";
import { applyStagingEnv, backgroundJobsAllowed, filterMail, installStagingGuards, mayUseStaging, writeAllowed } from "../../staging";

const live = {} as NodeJS.ProcessEnv;
const stg = { MW_STAGING: "1", STAGING_ALLOWED_EMAILS: "Tester@Example.org, other@x.org", STAGING_ALLOW_HOSTS: "api.example.com" } as NodeJS.ProcessEnv;

// Live app: nothing changes.
assert.equal(mayUseStaging({ email: "tl@school.org" }, live), true);
assert.equal(backgroundJobsAllowed(live), true);

// Sign-in: admins, staff addresses and the allowlist only.
assert.equal(mayUseStaging({ email: "tl@school.org" }, stg), false);
assert.equal(mayUseStaging({ email: "tl@school.org", isAdmin: true }, stg), true);
assert.equal(mayUseStaging({ email: "Staff.Member@wildflowerschools.org" }, stg), true);
assert.equal(mayUseStaging({ email: "someone@notwildflowerschools.org" }, stg), false);
assert.equal(mayUseStaging({ email: "tester@example.org" }, stg), true);
assert.equal(mayUseStaging({ email: null }, stg), false);

// Staging cannot read live Field Guide, even with a broad extra-host setting.
assert.equal(writeAllowed("https://wftls.replit.app/api/v1/boards", "GET", stg), false);
assert.equal(writeAllowed("https://wftls.replit.app/api/v1/boards", "POST", stg), false);
assert.equal(writeAllowed("https://www.googleapis.com/drive/v3/files", "POST", stg), false);
assert.equal(writeAllowed("https://api.resend.com/emails", "POST", stg), false);
assert.equal(writeAllowed("https://api.openai.com/v1/embeddings", "POST", stg), true);
assert.equal(writeAllowed("https://oauth2.googleapis.com/token", "POST", stg), true);
assert.equal(writeAllowed("http://127.0.0.1:1106/token", "POST", stg), true);
assert.equal(writeAllowed("https://ep-x.us-east-2.aws.neon.tech/sql", "POST", stg), true);
assert.equal(writeAllowed("https://api.example.com/v1", "PATCH", stg), true);
assert.equal(writeAllowed("https://evil-api.example.com.attacker.net/", "POST", stg), false);
assert.equal(backgroundJobsAllowed(stg), false);
assert.equal(backgroundJobsAllowed({ ...stg, STAGING_JOBS: "1" }), true);

// Address and bucket: the live ones from .replit are replaced in staging, untouched on the live app.
const liveCfg = { APP_BASE_URL: "https://mywildflower.replit.app", MW_STORAGE_BUCKET_ID: "live-bucket" };
let e: NodeJS.ProcessEnv = { ...liveCfg, REPLIT_DEPLOYMENT: "1", REPLIT_DOMAINS: "mywildflower.replit.app" };
applyStagingEnv(e); assert.equal(e.APP_BASE_URL, liveCfg.APP_BASE_URL); assert.equal(e.MW_STORAGE_BUCKET_ID, "live-bucket");
e = { ...liveCfg, MW_STAGING: "1", REPLIT_DEPLOYMENT: "1", REPLIT_DOMAINS: "mywildflower-staging.replit.app", STAGING_APP_BASE_URL: "https://stage.example/" };
applyStagingEnv(e); assert.equal(e.APP_BASE_URL, "https://stage.example"); assert.equal(e.MW_STORAGE_BUCKET_ID, undefined);
e = { ...liveCfg, MW_STAGING: "1", REPLIT_DEPLOYMENT: "1", REPLIT_DOMAINS: "mywildflower-staging.replit.app", STAGING_STORAGE_BUCKET_ID: "stage-bucket" };
applyStagingEnv(e); assert.equal(e.APP_BASE_URL, "https://mywildflower-staging.replit.app"); assert.equal(e.MW_STORAGE_BUCKET_ID, "stage-bucket");
e = { ...liveCfg, MW_STAGING: "1", REPLIT_DEV_DOMAIN: "abc.janeway.replit.dev", STAGING_APP_BASE_URL: "https://stage.example" };
applyStagingEnv(e); assert.equal(e.APP_BASE_URL, "https://abc.janeway.replit.dev");

// Mail: only allowed recipients, subject marked.
const allowed = new Set(["tester@example.org"]);
assert.equal(filterMail({ to: "tl@school.org", subject: "Hi" }, allowed), null);
assert.deepEqual(filterMail({ to: ["TL <tl@school.org>", "Tester <tester@example.org>"], cc: "x@y.org", subject: "Hi" }, allowed),
  { to: ["Tester <tester@example.org>"], cc: undefined, subject: "[STAGING] Hi" });
assert.deepEqual(filterMail({ to: { email: "tester@example.org", name: "T" }, subject: "S" }, allowed)?.to, [{ email: "tester@example.org", name: "T" }]);
assert.equal(filterMail({ personalizations: [{ to: [{ email: "tl@school.org" }] }], subject: "S" }, allowed), null);

// Installed: fetch refuses outside writes, SendGrid drops other recipients.
const sent: any[] = [];
(MailService.prototype as any).send = async function (d: any) { sent.push(d); return [{ statusCode: 202 }, {}]; };
const realFetch = globalThis.fetch;
const calls: string[] = [];
globalThis.fetch = (async (u: any, i?: any) => { calls.push(`${i?.method ?? "GET"} ${u}`); return new Response("ok"); }) as any;
installStagingGuards(stg);
await assert.rejects(fetch("https://wftls.replit.app/api/v1/x", { method: "POST" }), /staging copy/);
await assert.rejects(fetch("https://wftls.replit.app/api/v1/x"), /staging copy/);
await fetch("https://api.openai.com/v1/embeddings", { method: "POST" });
assert.deepEqual(calls, ["POST https://api.openai.com/v1/embeddings"]);
const svc = new MailService();
await svc.send({ to: "tl@school.org", from: "a@b.org", subject: "Nope", text: "x" });
await svc.send({ to: "tester@example.org", from: "a@b.org", subject: "Yes", text: "x" });
assert.deepEqual(sent.map((m) => [m.to, m.subject]), [[["tester@example.org"], "[STAGING] Yes"]]);
globalThis.fetch = realFetch;
console.log("staging: all checks passed");
