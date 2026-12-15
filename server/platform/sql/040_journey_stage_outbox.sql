-- Startup Journey milestones that move a school to its next stage in Field Guide (Dec 15 2026). When a milestone that
-- gates a stage is finished (the Visioning Advice Process opens Planning; signing the membership agreement opens
-- Startup), MyWildflower asks Field Guide to record it (POST /schools/:id/stage). The request waits here, written in the
-- same transaction as the finished milestone, so a Field Guide outage never stops or undoes the milestone: the server
-- sends it at once and tries again later (server/platform/journey/stage.ts), as board changes do (board_fg_outbox).
-- request_key is unique, so each milestone is sent once. Field Guide's answer is kept: moved or not, and for Startup
-- the facts it still needs (missing). Only the server reads or writes this table.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.

CREATE TABLE IF NOT EXISTS journey_stage_outbox (
  id              bigserial   PRIMARY KEY,
  request_key     text        NOT NULL UNIQUE CHECK (length(request_key) <= 200),
  mw_workflow_id  bigint      NOT NULL,
  fg_school_id    uuid,
  stage           text        NOT NULL CHECK (stage IN ('planning', 'startup')),
  milestone       text        NOT NULL CHECK (length(milestone) <= 300),
  effective_on    date        NOT NULL,
  acting_for      text        NOT NULL CHECK (length(acting_for) BETWEEN 3 AND 320),
  status          text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts        integer     NOT NULL DEFAULT 0,
  last_error      text        CHECK (last_error IS NULL OR length(last_error) <= 1000),
  result          jsonb,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);
CREATE INDEX IF NOT EXISTS journey_stage_outbox_due ON journey_stage_outbox(next_attempt_at) WHERE status = 'pending';
ALTER TABLE journey_stage_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON journey_stage_outbox FROM wf_app;
