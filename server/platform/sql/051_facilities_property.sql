-- Project-local comparison identity includes the generation of a reused slot.
-- Existing unlinked records keep NULL. Never infer a document's property from
-- the address selected when the migration happens to run.
ALTER TABLE facilities_deal_terms ADD COLUMN IF NOT EXISTS property_key text;
ALTER TABLE facilities_lois ADD COLUMN IF NOT EXISTS property_key text;
ALTER TABLE facilities_documents ADD COLUMN IF NOT EXISTS property_key text;
ALTER TABLE facilities_documents ADD COLUMN IF NOT EXISTS review_revision integer;
ALTER TABLE facilities_questions ADD COLUMN IF NOT EXISTS property_key text;
ALTER TABLE facilities_upload_links ADD COLUMN IF NOT EXISTS property_key text;
GRANT INSERT (property_key) ON facilities_lois, facilities_documents, facilities_questions TO wf_app;
GRANT UPDATE (review_revision) ON facilities_documents TO wf_app;
