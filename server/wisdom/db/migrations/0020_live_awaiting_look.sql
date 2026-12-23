-- A resource that is already published but that staff still need to look over (a document a school's board shared with
-- the network). It sits in the staff queue of newly shared materials while it is up. Additive.
ALTER TABLE "wisdom"."items" ADD COLUMN IF NOT EXISTS "awaiting_look" boolean DEFAULT false NOT NULL;
