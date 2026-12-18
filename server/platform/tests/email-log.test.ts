// The email log (server/platform/emaillog): every email logged with SendGrid's message id, SendGrid's signed events
// moving its status forward, and the person's email status and "Send invite again" in the MyWildflower API, seen only
// by administrators and the ops guide. Needs a scratch database (never the app's): it applies the platform SQL and
// seeds a small copy of the MyWildflower tables in a throwaway schema "mwemail", dropped at the end. Nothing is sent.
//   DATABASE_URL=... npx tsx server/platform/tests/email-log.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "crypto";
import express from "express";
import pg from "pg";
import { asSystem, closePlatformPool, migratePlatform } from "../db";
import { applyEvents, logSend, recentFor, verifySendGridSignature, SEND_ID_ARG } from "../emaillog/service";
import { mountEmailLog, SENDGRID_EVENTS_PATH } from "../emaillog";
import { createPool } from "../../mywildflower/api/db";
import { writeRoutes } from "../../mywildflower/api/routes/writes";
import { networkInviteMail, ssjInviteMail, ssjInvitePartnerMail, tidyRecipients } from "../../mywildflower/api/mail";
import type { Mail, MwOptions, UserRow } from "../../mywildflower/api/types";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("ok", name); };

// The platform SQL expects the app's own users table (and a mywildflower one); add stand-ins when the scratch database has none.
{
  const pre = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await pre.query("CREATE TABLE IF NOT EXISTS public.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE)");
  await pre.query("CREATE SCHEMA IF NOT EXISTS mywildflower; CREATE TABLE IF NOT EXISTS mywildflower.users (id integer PRIMARY KEY, is_admin boolean, deleted_at timestamptz)");
  await pre.end();
}
await migratePlatform();
await asSystem((q) => q("DELETE FROM email_log WHERE email LIKE '%@example.org'"));
const rowsFor = (email: string) => asSystem((q) => q("SELECT * FROM email_log WHERE email = $1 ORDER BY id", [email]));

// ---- logging a send ----
let lastArgs: Record<string, string> = {};
const fakeSend = (id: string | null) => async (args: Record<string, string>) => { lastArgs = args; return [{ statusCode: 202, headers: id ? { "x-message-id": id } : {} }, {}]; };

await check("a sent email is logged per recipient, with SendGrid's id and the custom arg for its events", async () => {
  await logSend({ to: ["Ann@Example.org", "bo@example.org"], subject: "Hello", kind: "network_invite", schoolId: 7 }, fakeSend("msg-1"));
  assert.ok(lastArgs[SEND_ID_ARG]);
  const [ann] = await rowsFor("ann@example.org");
  assert.equal(ann.status, "sent");
  assert.equal(ann.sg_message_id, "msg-1");
  assert.equal(ann.kind, "network_invite");
  assert.equal(Number(ann.school_id), 7);
  assert.equal(ann.send_id, lastArgs[SEND_ID_ARG]);
  assert.equal((await rowsFor("bo@example.org")).length, 1);
});

await check("a failed send is logged as failed and still fails", async () => {
  await assert.rejects(logSend({ to: "cy@example.org", subject: "Hi" }, async () => { throw new Error("Bad Request"); }), /Bad Request/);
  const [cy] = await rowsFor("cy@example.org");
  assert.equal(cy.status, "failed");
  assert.match(cy.status_detail, /Bad Request/);
});

// ---- events ----
const annSend = (await rowsFor("ann@example.org"))[0].send_id as string;
const ev = (event: string, ts: number, extra: Record<string, unknown> = {}) =>
  ({ event, email: "ann@example.org", timestamp: ts, sg_event_id: `${event}-${ts}`, [SEND_ID_ARG]: annSend, ...extra });

await check("events move the status forward, never back, and duplicates and other apps' events are ignored", async () => {
  assert.equal(await applyEvents([ev("processed", 1_800_000_000)]), 1);
  assert.equal((await rowsFor("ann@example.org"))[0].status, "processed");
  await applyEvents([ev("delivered", 1_800_000_010), ev("deferred", 1_800_000_005)]);
  assert.equal((await rowsFor("ann@example.org"))[0].status, "delivered");
  await applyEvents([ev("open", 1_800_000_100), ev("open", 1_800_000_100)]);
  const opened = (await rowsFor("ann@example.org"))[0];
  assert.equal(opened.status, "opened");
  assert.ok(opened.opened_at);
  assert.equal(opened.events.length, 4);
  assert.equal(await applyEvents([{ event: "delivered", email: "ann@example.org", timestamp: 1 }]), 0);
  assert.equal(await applyEvents([{ ...ev("delivered", 2), [SEND_ID_ARG]: "00000000-0000-0000-0000-000000000000" }]), 0);
  // Bo's copy of the same send is untouched by Ann's events.
  assert.equal((await rowsFor("bo@example.org"))[0].status, "sent");
});

await check("a bounce wins over an earlier delivery, with SendGrid's reason", async () => {
  await applyEvents([{ ...ev("bounce", 1_800_000_200, { reason: "550 5.1.1 No such user", type: "bounce" }), email: "BO@example.org" }]);
  const bo = (await rowsFor("bo@example.org"))[0];
  assert.equal(bo.status, "bounced");
  assert.match(bo.status_detail, /No such user/);
  assert.deepEqual((await recentFor(["bo@example.org"])).map((r) => r.status), ["bounced"]);
});

// ---- the signed webhook ----
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "der", type: "spki" }).toString("base64");
const signed = (body: string, ts: string) => sign("sha256", Buffer.from(ts + body), privateKey).toString("base64");

await check("the signature check accepts SendGrid's signature and refuses anything changed", () => {
  const body = JSON.stringify([{ event: "processed" }]);
  assert.equal(verifySendGridSignature(pub, Buffer.from(body), signed(body, "123"), "123"), true);
  assert.equal(verifySendGridSignature(pub, Buffer.from(body + " "), signed(body, "123"), "123"), false);
  assert.equal(verifySendGridSignature(pub, Buffer.from(body), signed(body, "123"), "124"), false);
  assert.equal(verifySendGridSignature("", Buffer.from(body), signed(body, "123"), "123"), false);
});

const hook = express();
hook.use((req, res, next) => (req.path === SENDGRID_EVENTS_PATH ? next() : express.json()(req, res, next)));
mountEmailLog(hook);
const hookSrv = hook.listen(0);
const hookUrl = `http://127.0.0.1:${(hookSrv.address() as { port: number }).port}${SENDGRID_EVENTS_PATH}`;
const post = (body: string, headers: Record<string, string>) => fetch(hookUrl, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });

await check("the webhook refuses everything until its key is set, then only signed batches", async () => {
  delete process.env.SENDGRID_EVENT_WEBHOOK_KEY;
  const body = JSON.stringify([{ event: "spamreport", email: "ann@example.org", timestamp: 1_800_000_300, sg_event_id: "spam-1", [SEND_ID_ARG]: annSend }]);
  assert.equal((await post(body, {})).status, 503);
  process.env.SENDGRID_EVENT_WEBHOOK_KEY = pub;
  assert.equal((await post(body, {})).status, 403);
  assert.equal((await post(body, { "X-Twilio-Email-Event-Webhook-Signature": signed(body, "999"), "X-Twilio-Email-Event-Webhook-Timestamp": "998" })).status, 403);
  const ok = await post(body, { "X-Twilio-Email-Event-Webhook-Signature": signed(body, "999"), "X-Twilio-Email-Event-Webhook-Timestamp": "999" });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { received: 1, used: 1 });
  assert.equal((await rowsFor("ann@example.org"))[0].status, "spam_report");
});
hookSrv.close();

// ---- support@ is no longer copied ----
await check("invitations no longer copy support@; the ops guide and the inviter still are", () => {
  const u = { id: 1, email: "new@example.org", authentication_token: "t" } as unknown as UserRow;
  const all = [
    networkInviteMail(u, null, "https://x", "My Wildflower"),
    ssjInviteMail(u, null, "guide@example.org", "https://x", "My Wildflower"),
    ssjInvitePartnerMail(u, null, { email: "inviter@example.org", name: "Inviter" }, "guide@example.org", "https://x", "My Wildflower"),
  ].map(tidyRecipients);
  for (const m of all) assert.ok(!JSON.stringify([m.to, m.cc, m.bcc]).includes("support@"), m.subject);
  assert.deepEqual(all[2].cc, ["guide@example.org", "inviter@example.org"]);
  assert.equal(all[0].kind, "network_invite");
});

// ---- the person's page: who sees it, and sending again ----
const url = process.env.DATABASE_URL!;
const setup = new pg.Pool({ connectionString: url });
const STAMPS = "created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()";
await setup.query(`DROP SCHEMA IF EXISTS mwemail CASCADE; CREATE SCHEMA mwemail; SET search_path = mwemail;
  CREATE TABLE people (id serial PRIMARY KEY, external_identifier text, email text, first_name text, last_name text, active boolean DEFAULT true, end_date date, is_onboarded boolean, deleted_at timestamp, ${STAMPS});
  CREATE TABLE users (id serial PRIMARY KEY, external_identifier text, email text, person_id int, is_admin boolean, jti text, authentication_token text, authentication_token_created_at timestamp, deleted_at timestamp, ${STAMPS});
  CREATE TABLE schools (id serial PRIMARY KEY, external_identifier text, name text, status text, workflow_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE school_relationships (id serial PRIMARY KEY, external_identifier text, school_id int, person_id int, start_date date, end_date date, deleted_at timestamp, ${STAMPS});
  CREATE TABLE tags (id serial PRIMARY KEY, name text, ${STAMPS});
  CREATE TABLE taggings (id serial PRIMARY KEY, tag_id int, taggable_type text, taggable_id int, context text, ${STAMPS});
  CREATE TABLE ssj_teams (id serial PRIMARY KEY, external_identifier text, workflow_id int, ops_guide_id int, regional_growth_lead_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE ssj_team_members (id serial PRIMARY KEY, ssj_team_id int, person_id int, status text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_workflows (id serial PRIMARY KEY, school_id int, deleted_at timestamp, ${STAMPS});
  INSERT INTO people (external_identifier, email, first_name) VALUES
    ('p-new','bo@example.org','Bo'), ('p-og','og@example.org','Guide'), ('p-admin','admin@example.org','Admin'),
    ('p-tl','tl@example.org','Tl'), ('p-og2','og2@example.org','Other guide'), ('p-og3','og3@example.org','School guide');
  INSERT INTO users (external_identifier, email, person_id, is_admin) SELECT 'u-' || substr(external_identifier, 3), email, id, email = 'admin@example.org' FROM people;
  INSERT INTO workflow_instance_workflows (school_id) VALUES (1);
  INSERT INTO schools (external_identifier, name, status) VALUES ('sch-a', 'School A', 'Emerging');
  INSERT INTO ssj_teams (external_identifier, workflow_id, ops_guide_id) VALUES ('team-a', 1, 2), ('team-b', 99, 5);
  INSERT INTO ssj_team_members (ssj_team_id, person_id, status) VALUES (1, 1, 'active');
  INSERT INTO school_relationships (school_id, person_id) VALUES (1, 4), (1, 6);
  INSERT INTO tags (name) VALUES ('Ops Guide');
  INSERT INTO taggings (tag_id, taggable_type, taggable_id, context) VALUES (1, 'Person', 6, 'roles');`);

const pool = createPool(url, "mwemail");
const sent: Mail[] = [];
const opts = {
  pool, jwtSecret: "x", frontendUrl: "https://example.org", apiUrl: "https://example.org/mw", appName: "My Wildflower",
  sendMail: async (m: Mail) => { sent.push(m); },
  emailLog: { recentFor },
} as unknown as MwOptions;
const userBy = async (email: string) => (await pool.query("SELECT * FROM users WHERE email = $1", [email])).rows[0] as UserRow;
const app = express();
app.use(express.json());
app.use(async (req, _res, next) => { (req as any).mwUser = await userBy(String(req.get("x-user"))); next(); });
app.use("/v1/people", writeRoutes(opts).people);
const srv = app.listen(0);
const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
const call = (method: string, path: string, who: string) => fetch(base + path, { method, headers: { "content-type": "application/json", "x-user": who } });

await check("administrators, the startup team's ops guide and the school's ops guide see the person's emails; others don't", async () => {
  for (const who of ["admin@example.org", "og@example.org", "og3@example.org"]) {
    const r = await call("GET", "/v1/people/p-new/email_status", who);
    assert.equal(r.status, 200, who);
    const body = await r.json();
    assert.equal(body.data[0].status, "bounced");
    assert.equal(body.latest_invite.status, "bounced");
    assert.equal(body.can_resend_invite, true);
  }
  for (const who of ["tl@example.org", "og2@example.org", "bo@example.org"]) {
    assert.equal((await call("GET", "/v1/people/p-new/email_status", who)).status, 403, who);
    assert.equal((await call("POST", "/v1/people/p-new/resend_invite", who)).status, 403, who);
  }
});

await check("Send invite again sends the same invitation with a new sign-in link", async () => {
  const r = await call("POST", "/v1/people/p-new/resend_invite", "og@example.org");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { sent: true, to: "bo@example.org" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].kind, "network_invite");
  assert.equal(sent[0].to, "bo@example.org");
  assert.match(sent[0].text, /token=/);
});

await check("a person with no invitation on record can't be sent one from here", async () => {
  assert.equal((await call("POST", "/v1/people/p-tl/resend_invite", "admin@example.org")).status, 422);
  const body = await (await call("GET", "/v1/people/p-tl/email_status", "admin@example.org")).json();
  assert.deepEqual(body, { data: [], latest_invite: null, can_resend_invite: false });
});

srv.close();
await asSystem((q) => q("DELETE FROM email_log WHERE email LIKE '%@example.org'"));
await setup.query("DROP SCHEMA mwemail CASCADE");
await setup.end();
await pool.end();
await closePlatformPool();
console.log(`${n} checks passed`);
