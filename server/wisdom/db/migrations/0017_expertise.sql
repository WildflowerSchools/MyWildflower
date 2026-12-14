-- Experts: people saying they know a topic. A topic is a job or a sub-job of the map, by key.
-- level: "done" (I have done this and can share how it went) or "teach" (I can walk someone through it).
-- The rest of what the Experts page shows (resources written, questions answered, resources looked
-- after) is read from the tables already here. One row per person and topic.
CREATE TABLE IF NOT EXISTS "wisdom"."expertise_claims" (
  "user_id" uuid NOT NULL REFERENCES "wisdom"."users"("id") ON DELETE CASCADE,
  "topic_key" text NOT NULL,
  "level" text NOT NULL DEFAULT 'done',
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "topic_key"),
  CONSTRAINT "expertise_claims_level" CHECK ("level" in ('done', 'teach'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expertise_claims_topic_idx" ON "wisdom"."expertise_claims" ("topic_key");
