-- Provider cards in Wisdom (Dec 14 2026: "create provider table, remove static cards"). The coaches, consultants,
-- trainers and vendors schools can turn to are kept in Field Guide (its providers table). This keeps the last copy read
-- from Field Guide, so the cards still show when Field Guide is busy or down. Every signed-in person may read them; only
-- the server writes here. Additive only; safe to re-run.

CREATE TABLE IF NOT EXISTS provider_cache (
  id          uuid        PRIMARY KEY,
  provider    jsonb       NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE provider_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pc_read ON provider_cache;
CREATE POLICY pc_read ON provider_cache FOR SELECT TO wf_app USING (true);
REVOKE ALL ON provider_cache FROM wf_app;
GRANT SELECT ON provider_cache TO wf_app;
