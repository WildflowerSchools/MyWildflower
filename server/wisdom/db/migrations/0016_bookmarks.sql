-- Bookmarks: resources a reader saved to come back to (the Library's own, added after Wisdom moved
-- into MyWildflower). One row per person and resource.
CREATE TABLE IF NOT EXISTS "wisdom"."bookmarks" (
  "user_id" uuid NOT NULL REFERENCES "wisdom"."users"("id") ON DELETE CASCADE,
  "item_id" uuid NOT NULL REFERENCES "wisdom"."items"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "item_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bookmarks_user_idx" ON "wisdom"."bookmarks" ("user_id", "created_at");
