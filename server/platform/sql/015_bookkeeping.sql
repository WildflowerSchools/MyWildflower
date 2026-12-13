-- "Ask a bookkeeper": a Support@ topic of its own, so a school's bookkeeping questions go to Wildflower's central
-- bookkeeper (its owner, set at /admin/support) and schools need no bookkeeper of their own. Widens the topic lists
-- in 010_support.sql; safe to run again.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conrelid::regclass AS tbl, conname FROM pg_constraint
            WHERE contype = 'c' AND conrelid IN ('support_requests'::regclass, 'support_owners'::regclass)
              AND pg_get_constraintdef(oid) LIKE '%topic%' AND pg_get_constraintdef(oid) NOT LIKE '%bookkeeping%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_requests_topic_ok') THEN
    ALTER TABLE support_requests ADD CONSTRAINT support_requests_topic_ok CHECK (topic IN
      ('finance', 'bookkeeping', 'enrollment', 'facilities', 'compliance', 'people', 'board', 'technology', 'startup', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_owners_topic_ok') THEN
    ALTER TABLE support_owners ADD CONSTRAINT support_owners_topic_ok CHECK (topic IN
      ('default', 'finance', 'bookkeeping', 'enrollment', 'facilities', 'compliance', 'people', 'board', 'technology', 'startup', 'other'));
  END IF;
END $$;
