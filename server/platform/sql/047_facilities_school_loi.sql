-- Facilities toolkit: "Already have an LOI? Upload it for feedback" (Dec 2026).
--
-- A school's own letter of intent, often drafted by a broker, can be uploaded on Making an offer and reviewed
-- against the 16% guideline, the school's must-haves and the lease checklist's deal-breakers. It is kept like the
-- other uploads, as a new kind of document: 'school_loi'. A review of one may suggest a playbook lesson, as the
-- other reviews do.
--
-- Adds one allowed value to three existing checks; nothing else changes and no row is touched. Safe to re-run.

ALTER TABLE facilities_documents DROP CONSTRAINT IF EXISTS facilities_documents_kind_check;
ALTER TABLE facilities_documents ADD CONSTRAINT facilities_documents_kind_check
  CHECK (kind IN ('landlord_loi', 'draft_lease', 'signed_lease', 'school_loi'));

ALTER TABLE facilities_upload_links DROP CONSTRAINT IF EXISTS facilities_upload_links_kind_check;
ALTER TABLE facilities_upload_links ADD CONSTRAINT facilities_upload_links_kind_check
  CHECK (kind IN ('landlord_loi', 'draft_lease', 'signed_lease', 'school_loi'));

ALTER TABLE facilities_lessons DROP CONSTRAINT IF EXISTS facilities_lessons_source_check;
ALTER TABLE facilities_lessons ADD CONSTRAINT facilities_lessons_source_check
  CHECK (source IN ('landlord_loi', 'draft_lease', 'signed_lease', 'flagged_answer', 'school_loi'));
