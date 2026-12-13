-- The Library's state cards (licensing first) are built from Field Guide's State policy research. This keeps the last
-- copy read from Field Guide, so a card still shows when Field Guide is busy or down. Facts about state rules are not
-- private: every signed-in person may read them. Only the server writes here.

CREATE TABLE IF NOT EXISTS state_facts_cache (
  collection  text        NOT NULL CHECK (collection ~ '^[a-z0-9_]{1,100}$'),
  state_code  text        NOT NULL CHECK (state_code ~ '^[A-Z]{2}$'),
  entries     jsonb       NOT NULL DEFAULT '[]'::jsonb,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection, state_code)
);

ALTER TABLE state_facts_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sfc_read ON state_facts_cache;
CREATE POLICY sfc_read ON state_facts_cache FOR SELECT TO wf_app USING (true);
REVOKE ALL ON state_facts_cache FROM wf_app;
GRANT SELECT ON state_facts_cache TO wf_app;
