-- Support@ (Dec 14 2026): when asking for help, a school says whether its question and the answer could be
-- shared with the network: yes, no or not sure. Null on requests made before the question was asked. Safe to re-run.
ALTER TABLE support_requests ADD COLUMN IF NOT EXISTS share_with_network text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_requests_share_check') THEN
    ALTER TABLE support_requests ADD CONSTRAINT support_requests_share_check CHECK (share_with_network IN ('yes', 'no', 'not_sure'));
  END IF;
END $$;
GRANT INSERT (share_with_network) ON support_requests TO wf_app;
