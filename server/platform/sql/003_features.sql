-- Beta switches: a new part of the app ships to the live site turned off, is turned on for named
-- MyWildflower people (testers) by an administrator, and then for everyone. Turning it off again is a
-- setting, not a code change or a republish.
-- Runs after 002_feedback.sql in the same transaction (search_path = platform, public). Safe to re-run.
-- Adds tables only.
--
-- Only the server reads and writes these tables (the MyWildflower API, as the database owner, behind
-- its administrator check), so the restricted role wf_app gets no access to them.
-- People are MyWildflower user ids (mywildflower.users.id). There is no foreign key, because this file
-- also runs in databases that have no mywildflower schema.

CREATE TABLE IF NOT EXISTS feature_flags (
  key                  text        PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name                 text        NOT NULL,
  description          text,
  enabled_for_everyone boolean     NOT NULL DEFAULT false,
  updated_by           integer,
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feature_flag_members (
  flag_key   text        NOT NULL REFERENCES feature_flags(key) ON DELETE CASCADE,
  mw_user_id integer     NOT NULL,
  added_by   integer,
  added_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (flag_key, mw_user_id)
);
CREATE INDEX IF NOT EXISTS feature_flag_members_user ON feature_flag_members(mw_user_id);

-- The switches the code knows about. New ones start off; re-running never turns one back off.
INSERT INTO feature_flags (key, name, description) VALUES
  ('library', 'Library (Wildflower Wisdom)', 'The Wisdom library inside MyWildflower: browse, read and search resources.')
ON CONFLICT (key) DO NOTHING;

REVOKE ALL ON feature_flags FROM wf_app;
REVOKE ALL ON feature_flag_members FROM wf_app;
