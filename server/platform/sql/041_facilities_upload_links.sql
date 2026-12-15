-- One-time links for sending a lease document from a person's own device to a facilities project through Claude
-- (Dec 15 2026), like the Library's request_upload_link. A tool call carries text, not files, so Claude asks for a link,
-- the person opens it and picks the file, and it arrives as if uploaded on the project's page: the upload itself runs as
-- that person (asUser), so the project's own rules decide whether it is allowed. A link is good for one file and half
-- an hour; only a hash of it is kept. Only the server reads or writes this table.
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run.

CREATE TABLE IF NOT EXISTS facilities_upload_links (
  hash        text        PRIMARY KEY,
  user_id     uuid        NOT NULL,
  project_id  uuid        NOT NULL REFERENCES facilities_projects(id) ON DELETE CASCADE,
  kind        text        NOT NULL CHECK (kind IN ('landlord_loi', 'draft_lease', 'signed_lease')),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  document_id uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE facilities_upload_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON facilities_upload_links FROM wf_app;
