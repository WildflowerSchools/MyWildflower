-- Gifts a school has received in a year, to set against its fundraising plan (Matt, Dec 13 2026: fundraising planning
-- "has a plan to actuals components"; schools get about 10 to 20 gifts a year, so this is a short list, not a donor
-- database). The plan itself (people, institutions, campaigns) is part of each plan version's inputs.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.
--
-- Who may do what: the same people who see the school's plans (wf_plan_school_ok) see and keep its gifts.

CREATE TABLE IF NOT EXISTS plan_gifts (
  id           uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  school_key   text          NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  fiscal_year  integer       NOT NULL CHECK (fiscal_year BETWEEN 2000 AND 2100),
  received_on  date          NOT NULL,
  from_name    text          NOT NULL CHECK (length(btrim(from_name)) BETWEEN 1 AND 200),
  -- a person, or a foundation, business or government funder
  source       text          NOT NULL DEFAULT 'individual' CHECK (source IN ('individual', 'institution')),
  campaign     text          NOT NULL DEFAULT '' CHECK (length(campaign) <= 200),
  amount       numeric(12,2) NOT NULL CHECK (amount > 0 AND amount < 100000000),
  note         text          NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  -- Matt, Dec 13 2026: a box for whether the gift is restricted and a few words on how, nothing more
  restricted   boolean       NOT NULL DEFAULT false,
  restriction  text          NOT NULL DEFAULT '' CHECK (length(restriction) <= 500),
  created_by   uuid          NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at   timestamptz   NOT NULL DEFAULT now(),
  updated_at   timestamptz   NOT NULL DEFAULT now()
);
ALTER TABLE plan_gifts ADD COLUMN IF NOT EXISTS restricted boolean NOT NULL DEFAULT false;
ALTER TABLE plan_gifts ADD COLUMN IF NOT EXISTS restriction text NOT NULL DEFAULT '' CHECK (length(restriction) <= 500);
CREATE INDEX IF NOT EXISTS plan_gifts_school ON plan_gifts(school_key, fiscal_year, received_on);

ALTER TABLE plan_gifts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pg_all ON plan_gifts;
CREATE POLICY pg_all ON plan_gifts FOR ALL TO wf_app USING (wf_plan_school_ok(school_key)) WITH CHECK (wf_plan_school_ok(school_key));
REVOKE ALL ON plan_gifts FROM wf_app;
GRANT SELECT, DELETE ON plan_gifts TO wf_app;
GRANT INSERT (school_key, fiscal_year, received_on, from_name, source, campaign, amount, note, restricted, restriction, created_by) ON plan_gifts TO wf_app;
GRANT UPDATE (fiscal_year, received_on, from_name, source, campaign, amount, note, restricted, restriction, updated_at) ON plan_gifts TO wf_app;
