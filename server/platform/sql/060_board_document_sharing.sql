-- Board documents shared with the network: the Library resource made from the link, and when it was shared.
-- Additive and safe to re-run. The Library's tables are in the "wisdom" schema, so the id is kept without a foreign key.
ALTER TABLE board_documents ADD COLUMN IF NOT EXISTS library_item_id uuid;
ALTER TABLE board_documents ADD COLUMN IF NOT EXISTS shared_at timestamptz;
