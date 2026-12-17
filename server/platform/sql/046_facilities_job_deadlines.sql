-- Facilities toolkit: a city guide build or a document review can't sit on "running" for ever (Dec 2026).
--
-- Each start of a build or a review gets its own attempt id. Only the attempt that is current may save its result,
-- so an old run that finishes late (or a run that was given up on) never overwrites a newer one. The server gives a
-- run 6 minutes; a row still "running" after 10 minutes is marked failed when it is read and when the server starts
-- (facilities/jobs.ts).
--
-- Runs after the earlier files in the same transaction (search_path = platform, public). Safe to re-run. Adds only.

ALTER TABLE facilities_city_guides ADD COLUMN IF NOT EXISTS build_attempt uuid;
ALTER TABLE facilities_documents ADD COLUMN IF NOT EXISTS review_attempt uuid;
-- Reviews are saved as the person who asked (deal.ts), so the restricted role may set the attempt too.
GRANT UPDATE (review_attempt) ON facilities_documents TO wf_app;
