-- Email log (Dec 18 2026): every email the app sends (invitations, welcome, sign-in links, board and facilities mail),
-- one row per "to" address, with SendGrid's message id and what SendGrid later reported about it through its signed
-- Event Webhook (POST /api/sendgrid/events): processed, deferred, delivered, opened, bounced, dropped, spam report.
-- Administrators and a school's ops guide see the latest status on the person's page, instead of support@ being
-- copied on every invitation. Only the server reads or writes this table.
-- Runs after the earlier files (search_path = platform, public). Additive and safe to re-run.

CREATE TABLE IF NOT EXISTS email_log (
  id            bigserial   PRIMARY KEY,
  send_id       uuid        NOT NULL,          -- one send; also sent to SendGrid as the custom arg mw_send_id
  email         text        NOT NULL,          -- the recipient, lower case
  kind          text,                          -- network_invite, startup_invite, school_partner_invite, sign_in_link ...
  subject       text        NOT NULL,
  school_id     bigint,                        -- mywildflower.schools.id the invitation was for, if any
  sg_message_id text,                          -- SendGrid's X-Message-Id
  status        text        NOT NULL DEFAULT 'sending',
  status_at     timestamptz NOT NULL DEFAULT now(),
  status_detail text,                          -- SendGrid's reason (bounce, drop, deferral) or the send error
  opened_at     timestamptz,
  events        jsonb       NOT NULL DEFAULT '[]'::jsonb,
  sent_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_log_email_idx ON email_log (email, sent_at DESC);
CREATE INDEX IF NOT EXISTS email_log_send_idx ON email_log (send_id);
ALTER TABLE email_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON email_log FROM wf_app;
