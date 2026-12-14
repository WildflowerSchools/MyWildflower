-- Finance connections (Dec 14 2026): a school's own QuickBooks Online, Stripe and Gusto, which it keeps and connects
-- here (integrate, don't replace). The finance pages read the school's real numbers from them.
-- Safe to re-run.
--
-- Three tables:
--   finance_connections  what is connected, to which company or account, and when it was last read. The school's own
--                        people can see their rows (RLS); nothing secret is in it.
--   finance_tokens       the sign-in each connection holds, encrypted with FINANCE_TOKEN_KEY (finance/secrets.ts).
--                        Server only: wf_app has no grant on it, so no person's query can ever read it.
--   finance_oauth_states one row per "Connect" press, so the provider's redirect back can be checked. Server only.
--   finance_snapshots    the numbers last read from each provider, as the finance pages show them. School people
--                        can read their own (RLS); the server writes them after each read.

CREATE TABLE IF NOT EXISTS finance_connections (
  school_key    text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  provider      text        NOT NULL CHECK (provider IN ('quickbooks', 'stripe', 'gusto')),
  -- QuickBooks realm id, Stripe account id, Gusto company uuid
  external_id   text        NOT NULL CHECK (length(external_id) BETWEEN 1 AND 200),
  external_name text        CHECK (length(external_name) <= 300),
  -- sandbox / test / demo, or production / live
  environment   text        NOT NULL CHECK (length(environment) <= 20),
  status        text        NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'needs_reconnect')),
  connected_by  uuid,
  connected_at  timestamptz NOT NULL DEFAULT now(),
  last_read_at  timestamptz,
  last_error    text        CHECK (length(last_error) <= 1000),
  PRIMARY KEY (school_key, provider)
);

CREATE TABLE IF NOT EXISTS finance_tokens (
  school_key        text        NOT NULL,
  provider          text        NOT NULL,
  -- AES-256-GCM of the JSON { access_token, refresh_token }, as iv.tag.ciphertext in base64url
  sealed            text        NOT NULL CHECK (length(sealed) < 20000),
  access_expires_at timestamptz,
  refresh_expires_at timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_key, provider),
  FOREIGN KEY (school_key, provider) REFERENCES finance_connections(school_key, provider) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS finance_oauth_states (
  state       text        PRIMARY KEY CHECK (length(state) BETWEEN 32 AND 100),
  school_key  text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  provider    text        NOT NULL CHECK (provider IN ('quickbooks', 'stripe', 'gusto')),
  user_id     uuid        NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS finance_oauth_states_expiry ON finance_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS finance_snapshots (
  school_key  text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  provider    text        NOT NULL CHECK (provider IN ('quickbooks', 'stripe', 'gusto')),
  data        jsonb       NOT NULL CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) < 500000),
  read_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_key, provider)
);

ALTER TABLE finance_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fc_school ON finance_connections;
DROP POLICY IF EXISTS fs_school ON finance_snapshots;
CREATE POLICY fc_school ON finance_connections FOR SELECT TO wf_app USING (school_key IN (SELECT wf_my_school_keys()));
CREATE POLICY fs_school ON finance_snapshots FOR SELECT TO wf_app USING (school_key IN (SELECT wf_my_school_keys()));
GRANT SELECT ON finance_connections, finance_snapshots TO wf_app;
REVOKE ALL ON finance_tokens, finance_oauth_states FROM wf_app;
