-- School facts to Field Guide (Dec 14 2026): what a board adopts, and what Startup Journey milestones establish.
--
-- Adopted plans to Field Guide (Dec 14 2026). When a school's board adopts an annual plan or a tuition schedule, the
-- facts it settles (programs and students, tuition, budget totals, staffing) are written to Field Guide as ratified
-- school facts. Field Guide takes them for one of the school's current teacher leaders or board members, so each
-- adoption waits here until someone who can is using the plan, and is retried until Field Guide has it. Only the
-- server reads and writes this table. Safe to re-run.
CREATE TABLE IF NOT EXISTS plan_fact_writes (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id     uuid        NOT NULL REFERENCES plan_versions(id) ON DELETE CASCADE,
  school_key     text        NOT NULL CHECK (length(school_key) BETWEEN 1 AND 100),
  -- budget: the whole plan; tuition: its tuition schedule
  scope          text        NOT NULL CHECK (scope IN ('budget', 'tuition')),
  facts          jsonb       NOT NULL CHECK (jsonb_typeof(facts) = 'object'),
  effective_from date        NOT NULL,
  source         text        NOT NULL CHECK (length(source) BETWEEN 1 AND 200),
  attempts       integer     NOT NULL DEFAULT 0,
  last_error     text        CHECK (length(last_error) <= 1000),
  result         jsonb,
  written_at     timestamptz,
  -- Field Guide refused the facts themselves (not who sent them): no point trying again
  failed_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS plan_fact_writes_one ON plan_fact_writes(version_id, scope, effective_from);
CREATE INDEX IF NOT EXISTS plan_fact_writes_waiting ON plan_fact_writes(school_key) WHERE written_at IS NULL AND failed_at IS NULL;
ALTER TABLE plan_fact_writes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON plan_fact_writes FROM wf_app;

-- Startup Journey milestones (Dec 14 2026). A milestone that gates a stage moves the school there in Field Guide
-- (completing the Visioning Advice Process: planning; signing the membership agreement: startup), and the advice
-- processes record the day they were completed (the Planning Advice Process also marks the school's working facts
-- decided). Each completion waits here, with who completed it, until Field Guide has it. Only the server uses it.
CREATE TABLE IF NOT EXISTS journey_fact_writes (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_key   text        NOT NULL CHECK (length(workflow_key) BETWEEN 1 AND 100),
  milestone      text        NOT NULL CHECK (length(milestone) BETWEEN 1 AND 300),
  fg_school_id   uuid        NOT NULL,
  acting_for     text        NOT NULL CHECK (length(acting_for) BETWEEN 3 AND 320),
  -- { stage?: "planning" | "startup", facts?: { key: value }, settleWorking?: true }
  payload        jsonb       NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  completed_on   date        NOT NULL,
  attempts       integer     NOT NULL DEFAULT 0,
  last_error     text        CHECK (length(last_error) <= 1000),
  result         jsonb,
  written_at     timestamptz,
  failed_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS journey_fact_writes_one ON journey_fact_writes(workflow_key, milestone);
CREATE INDEX IF NOT EXISTS journey_fact_writes_waiting ON journey_fact_writes(created_at) WHERE written_at IS NULL AND failed_at IS NULL;
ALTER TABLE journey_fact_writes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON journey_fact_writes FROM wf_app;
