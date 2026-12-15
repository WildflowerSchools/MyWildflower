-- Two-step changes through the Claude connector (Dec 15 2026): anything that emails other people (invitations and
-- the like) is first previewed, and the preview hands back a short-lived confirmation key. The change itself needs
-- that key. A key belongs to one app user, one action on one record, the record's version when it was previewed
-- and a hash of exactly what the preview showed; it works once and for a few minutes (server/platform/confirm.ts).
-- The web app's own buttons don't use keys. Only the server reads or writes this table.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.

CREATE TABLE IF NOT EXISTS connector_confirmations (
  key_hash     text        PRIMARY KEY,
  user_id      uuid        NOT NULL,
  action       text        NOT NULL CHECK (length(action) <= 100),
  record       text        NOT NULL CHECK (length(record) <= 300),
  version      text        NOT NULL CHECK (length(version) <= 200),
  preview_hash text        NOT NULL CHECK (length(preview_hash) = 64),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_confirmations_expires ON connector_confirmations(expires_at);
ALTER TABLE connector_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON connector_confirmations FROM wf_app;
