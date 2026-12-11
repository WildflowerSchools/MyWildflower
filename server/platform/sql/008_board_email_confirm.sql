-- Board tool: confirming a board member's email address (Matt, Dec 11 2026: "we can send the person a verification
-- email to confirm that its a working address"). Adding someone emails them a confirmation link; following it, or
-- following an invitation or sign-in link, confirms the address, and the confirmation is sent on to Field Guide.
-- Additive only.

ALTER TABLE board_members ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz;
ALTER TABLE board_members ADD COLUMN IF NOT EXISTS confirm_sent_at timestamptz;

ALTER TABLE board_sign_in_tokens DROP CONSTRAINT IF EXISTS board_sign_in_tokens_purpose_check;
ALTER TABLE board_sign_in_tokens ADD CONSTRAINT board_sign_in_tokens_purpose_check CHECK (purpose IN ('invite', 'sign_in', 'confirm'));

ALTER TABLE board_fg_outbox DROP CONSTRAINT IF EXISTS board_fg_outbox_kind_check;
ALTER TABLE board_fg_outbox ADD CONSTRAINT board_fg_outbox_kind_check CHECK (kind IN ('member', 'person', 'document', 'email'));
