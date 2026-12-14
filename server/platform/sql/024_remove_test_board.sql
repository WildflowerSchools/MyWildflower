-- Take away the made-up "Cloudflower" test board from before the demo data (Matt, Dec 14 2026: only the Cloudflower
-- Montessori demo should be in the school list). It has no school and no Field Guide link, so it showed as a board
-- of its own. Only that exact board; safe to re-run (nothing left to remove the second time).
UPDATE board_meetings SET minutes_status = 'draft'
 WHERE minutes_status = 'approved'
   AND board_id IN (SELECT id FROM board_boards WHERE name = 'Cloudflower' AND school_name = 'Cloudflower' AND fg_school_id IS NULL);
DELETE FROM board_boards WHERE name = 'Cloudflower' AND school_name = 'Cloudflower' AND fg_school_id IS NULL;
