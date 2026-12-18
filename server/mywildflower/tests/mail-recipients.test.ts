// SendGrid refuses a message that names one address twice across to, cc and bcc (400 Bad Request).
// Invitations copy the ops guide and the inviter, who can be the invitee too, so each is tidied before it is sent.
// support@ is no longer copied at all (each email's delivery is logged instead, server/platform/emaillog).
// Run: npx tsx server/mywildflower/tests/mail-recipients.test.ts
import assert from "node:assert/strict";
import { mailError, ssjInviteMail, tidyRecipients } from "../api/mail";

const user = { id: 1, email: "new.leader@example.org", authentication_token: "t" } as never;
const person = { first_name: "Pat" } as never;

// The school invitation: the ops guide in cc, and support nowhere.
const raw = ssjInviteMail(user, person, "ops.guide@example.org", "https://example.org", "My Wildflower");
assert.equal(raw.bcc, undefined);
assert.ok(!JSON.stringify(raw).includes("support@wildflowerschools.org"), "support is not copied");
assert.equal(raw.kind, "startup_invite");
const m = tidyRecipients(raw);
assert.equal(m.to, "new.leader@example.org");
assert.deepEqual(m.cc, ["ops.guide@example.org"]);
assert.equal(m.bcc, undefined);

// The ops guide is the invitee too (case differs): kept once, in to, and nobody is left in cc.
const self = tidyRecipients(ssjInviteMail(user, person, "New.Leader@example.org", "https://example.org", "My Wildflower"));
assert.equal(self.cc, undefined);

// A list in to is kept as a list; duplicates go.
const many = tidyRecipients({ to: ["a@x.org", "A@x.org", "b@x.org"], cc: ["b@x.org"], bcc: "c@x.org", subject: "s", html: "", text: "" });
assert.deepEqual(many.to, ["a@x.org", "b@x.org"]);
assert.equal(many.cc, undefined);
assert.equal(many.bcc, "c@x.org");

// SendGrid's reason makes it into the log line.
const said = mailError({ code: 400, message: "Bad Request", response: { body: { errors: [{ field: "personalizations.0", message: "Each email address in the personalization block should be unique between to, cc, and bcc." }] } } });
assert.match(said, /400 Bad Request personalizations\.0: Each email address/);

console.log("mail-recipients: all passed");
