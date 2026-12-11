-- WildflowerOS shared platform base + facilities toolkit.
-- Idempotent: safe to run on every start. Adds tables only; never drops or alters existing app tables.
--
-- How access is enforced: the app never queries these tables as the database owner. Each request
-- opens a transaction, switches to the role wf_app (no BYPASSRLS, not an owner) with SET LOCAL ROLE,
-- and sets app.user_id. Row-level security policies below then decide what that person can see or change,
-- so a bug in route code cannot leak another school's data.

-- ---------- the restricted role every request runs as ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wf_app') THEN
    CREATE ROLE wf_app NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
END $$;
DO $$
BEGIN
  EXECUTE format('GRANT wf_app TO %I', current_user);
EXCEPTION WHEN others THEN NULL; -- already granted
END $$;
GRANT USAGE ON SCHEMA public TO wf_app;

-- ---------- everything lives in its own schema, "platform" ----------
-- Replit's publish step diffs only the public schema between development and production, and it cannot
-- carry a custom role or functions. Keeping these tables out of public means publishing never touches
-- them; this file (run at startup) creates and updates them in each database instead.
CREATE SCHEMA IF NOT EXISTS platform;
GRANT USAGE ON SCHEMA platform TO wf_app;
SET LOCAL search_path = platform, public;

-- Earlier development builds put these objects in public: move them (with their data, policies and triggers).
DO $$
DECLARE t text; f regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_identities','platform_mcp_clients','platform_mcp_grants','platform_mcp_tokens',
                           'facilities_projects','facilities_members','facilities_events'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND to_regclass('platform.' || t) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA platform', t);
    END IF;
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'wf\_%' LOOP
    EXECUTE format('ALTER FUNCTION %s SET SCHEMA platform', f);
  END LOOP;
END $$;

-- ---------- identities: how a person signs in (email sign-in, Google optional) ----------
CREATE TABLE IF NOT EXISTS platform_identities (
  provider       text        NOT NULL CHECK (provider IN ('google')),
  subject        text        NOT NULL,
  user_id        uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email          text        NOT NULL CHECK (email = lower(email) AND position('@' in email) > 1),
  email_verified boolean     NOT NULL DEFAULT false,
  hosted_domain  text,
  name           text,
  last_login_at  timestamptz NOT NULL DEFAULT now(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS platform_identities_user ON platform_identities(user_id);
-- 'email': the app's own email sign-in (MyWildflower's password or emailed link), which proves the address.
ALTER TABLE platform_identities DROP CONSTRAINT IF EXISTS platform_identities_provider_check;
ALTER TABLE platform_identities ADD CONSTRAINT platform_identities_provider_check CHECK (provider IN ('google', 'email', 'dev'));

-- ---------- Claude connector (OAuth for the MCP server) ----------
CREATE TABLE IF NOT EXISTS platform_mcp_clients (
  client_id  text PRIMARY KEY,
  info       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_mcp_grants (
  id             text PRIMARY KEY,
  client_id      text NOT NULL REFERENCES platform_mcp_clients(client_id) ON DELETE CASCADE,
  user_id        uuid REFERENCES public.users(id) ON DELETE CASCADE,
  redirect_uri   text NOT NULL,
  code_challenge text NOT NULL,
  state          text,
  scopes         text[] NOT NULL,
  resource       text,
  code_hash      text UNIQUE,
  approve_hash   text,
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz
);
ALTER TABLE platform_mcp_grants ADD COLUMN IF NOT EXISTS approve_hash text;
CREATE TABLE IF NOT EXISTS platform_mcp_tokens (
  hash       text PRIMARY KEY,
  kind       text NOT NULL CHECK (kind IN ('access', 'refresh')),
  client_id  text NOT NULL REFERENCES platform_mcp_clients(client_id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  scopes     text[] NOT NULL,
  resource   text,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_mcp_tokens_user ON platform_mcp_tokens(user_id);
-- Connector tables are reached only by the server's own sign-in code, never per person: no grants to wf_app.

-- ---------- helpers the policies use ----------
-- Who is asking. Unset means nobody, and every policy then returns no rows.
CREATE OR REPLACE FUNCTION wf_me() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;
-- The signed-in person's verified email addresses (members can be invited by email before they first sign in).
CREATE OR REPLACE FUNCTION wf_my_emails() RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT email FROM platform_identities WHERE user_id = wf_me() AND email_verified
  UNION SELECT lower(u.email) FROM users u WHERE u.id = wf_me() AND u.email IS NOT NULL
$$;
-- Wildflower Foundation staff: a verified Google account whose hosted domain is wildflowerschools.org.
-- The domain comes from Google's signed ID token, checked by the server; a person cannot set it.
CREATE OR REPLACE FUNCTION wf_is_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT EXISTS (SELECT 1 FROM platform_identities WHERE user_id = wf_me() AND email_verified AND hosted_domain = 'wildflowerschools.org')
$$;

-- ---------- facilities toolkit ----------
CREATE TABLE IF NOT EXISTS facilities_projects (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  state                 jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object' AND state->>'version' = '1' AND pg_column_size(state) < 1000000),
  share_with_wildflower boolean NOT NULL DEFAULT false,
  version               integer NOT NULL DEFAULT 1,
  created_by            uuid NOT NULL REFERENCES public.users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            uuid REFERENCES public.users(id),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  archived_at           timestamptz
);

CREATE TABLE IF NOT EXISTS facilities_members (
  project_id uuid NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  email      text NOT NULL CHECK (email = lower(email) AND position('@' in email) > 1),
  role       text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  added_by   uuid REFERENCES public.users(id),
  added_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, email)
);

-- Append-only history: every change, from the web app or from Claude.
CREATE TABLE IF NOT EXISTS facilities_events (
  id         bigserial PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.users(id),
  source     text NOT NULL CHECK (source IN ('web', 'claude')),
  action     text NOT NULL CHECK (length(action) BETWEEN 1 AND 100),
  detail     jsonb NOT NULL DEFAULT '{}'::jsonb,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facilities_events_project ON facilities_events(project_id, at DESC);

-- My role on a project ('owner' | 'editor' | 'viewer' | 'staff' | null). SECURITY DEFINER so policies on
-- one table can consult the other without recursing through each other's policies.
CREATE OR REPLACE FUNCTION wf_facilities_role(p uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT coalesce(
    (SELECT CASE max(CASE m.role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END) WHEN 3 THEN 'owner' WHEN 2 THEN 'editor' WHEN 1 THEN 'viewer' END
       FROM facilities_members m WHERE m.project_id = p AND m.email IN (SELECT wf_my_emails())),
    (SELECT 'staff' FROM facilities_projects fp WHERE fp.id = p AND fp.share_with_wildflower AND wf_is_staff())
  )
$$;

-- The creator becomes the owner; version and timestamps are kept by the database, not by app code.
CREATE OR REPLACE FUNCTION wf_facilities_after_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE my_email text;
BEGIN
  SELECT e INTO my_email FROM wf_my_emails() e LIMIT 1;
  IF my_email IS NULL THEN RAISE EXCEPTION 'creator has no verified email'; END IF;
  INSERT INTO facilities_members(project_id, email, role, added_by) VALUES (NEW.id, my_email, 'owner', NEW.created_by)
    ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS facilities_projects_owner ON facilities_projects;
CREATE TRIGGER facilities_projects_owner AFTER INSERT ON facilities_projects FOR EACH ROW EXECUTE FUNCTION wf_facilities_after_insert();

CREATE OR REPLACE FUNCTION wf_facilities_before_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'created_by and created_at cannot change';
  END IF;
  -- Only an owner may turn sharing with Wildflower on or off.
  IF NEW.share_with_wildflower IS DISTINCT FROM OLD.share_with_wildflower AND wf_facilities_role(OLD.id) IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'only an owner can change sharing with Wildflower';
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  NEW.updated_by := wf_me();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS facilities_projects_touch ON facilities_projects;
CREATE TRIGGER facilities_projects_touch BEFORE UPDATE ON facilities_projects FOR EACH ROW EXECUTE FUNCTION wf_facilities_before_update();

-- A project always keeps at least one owner.
CREATE OR REPLACE FUNCTION wf_facilities_keep_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = platform, public AS $$
DECLARE pid uuid := coalesce(OLD.project_id, NEW.project_id);
BEGIN
  IF EXISTS (SELECT 1 FROM facilities_projects WHERE id = pid)
     AND NOT EXISTS (SELECT 1 FROM facilities_members WHERE project_id = pid AND role = 'owner') THEN
    RAISE EXCEPTION 'a project must keep at least one owner';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS facilities_members_keep_owner ON facilities_members;
CREATE CONSTRAINT TRIGGER facilities_members_keep_owner AFTER UPDATE OR DELETE ON facilities_members
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wf_facilities_keep_owner();

-- A project's history with who made each change, for people who can see the project. SECURITY DEFINER
-- because wf_app has no access to users; it returns nothing for a project the caller has no role on.
CREATE OR REPLACE FUNCTION wf_facilities_history(p uuid, max_rows integer DEFAULT 50)
RETURNS TABLE (id bigint, at timestamptz, who text, source text, action text, detail jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = platform, public AS $$
  SELECT e.id, e.at, coalesce(u.email, 'unknown'), e.source, e.action, e.detail
    FROM facilities_events e LEFT JOIN users u ON u.id = e.user_id
   WHERE e.project_id = p AND wf_facilities_role(p) IS NOT NULL
   ORDER BY e.at DESC, e.id DESC
   LIMIT least(greatest(max_rows, 1), 500)
$$;
REVOKE ALL ON FUNCTION wf_facilities_history(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wf_facilities_history(uuid, integer) TO wf_app;

-- ---------- row-level security ----------
ALTER TABLE facilities_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities_members  ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities_events   ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_identities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fp_select ON facilities_projects;
DROP POLICY IF EXISTS fp_insert ON facilities_projects;
DROP POLICY IF EXISTS fp_update ON facilities_projects;
DROP POLICY IF EXISTS fp_delete ON facilities_projects;
CREATE POLICY fp_select ON facilities_projects FOR SELECT TO wf_app USING (created_by = wf_me() OR wf_facilities_role(id) IS NOT NULL);
CREATE POLICY fp_insert ON facilities_projects FOR INSERT TO wf_app WITH CHECK (created_by = wf_me());
CREATE POLICY fp_update ON facilities_projects FOR UPDATE TO wf_app USING (wf_facilities_role(id) IN ('owner', 'editor')) WITH CHECK (wf_facilities_role(id) IN ('owner', 'editor'));
CREATE POLICY fp_delete ON facilities_projects FOR DELETE TO wf_app USING (wf_facilities_role(id) = 'owner');

DROP POLICY IF EXISTS fm_select ON facilities_members;
DROP POLICY IF EXISTS fm_write ON facilities_members;
CREATE POLICY fm_select ON facilities_members FOR SELECT TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL);
CREATE POLICY fm_write  ON facilities_members FOR ALL    TO wf_app USING (wf_facilities_role(project_id) = 'owner') WITH CHECK (wf_facilities_role(project_id) = 'owner');

DROP POLICY IF EXISTS fe_select ON facilities_events;
DROP POLICY IF EXISTS fe_insert ON facilities_events;
CREATE POLICY fe_select ON facilities_events FOR SELECT TO wf_app USING (wf_facilities_role(project_id) IS NOT NULL);
CREATE POLICY fe_insert ON facilities_events FOR INSERT TO wf_app WITH CHECK (user_id = wf_me() AND wf_facilities_role(project_id) IN ('owner', 'editor', 'staff'));
-- No UPDATE or DELETE policy on events: history cannot be rewritten through the app.

DROP POLICY IF EXISTS pi_select ON platform_identities;
CREATE POLICY pi_select ON platform_identities FOR SELECT TO wf_app USING (user_id = wf_me());

GRANT SELECT, INSERT, UPDATE, DELETE ON facilities_projects TO wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON facilities_members  TO wf_app;
GRANT SELECT, INSERT ON facilities_events TO wf_app;
GRANT USAGE ON SEQUENCE facilities_events_id_seq TO wf_app;
GRANT SELECT ON platform_identities TO wf_app;
-- wf_app needs to read users to resolve its own email inside SECURITY DEFINER helpers only; no direct grant.
