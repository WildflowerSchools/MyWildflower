-- Native items take their source_id from native_item_seq. A database filled by copying rows in (rather than by
-- creating them here) can hold native items whose ids are ahead of the sequence, and the next new item then
-- collides with one of them. Move the sequence past the highest id in use. Safe to run on any database.
SELECT setval('"wisdom"."native_item_seq"', GREATEST(
  (SELECT COALESCE(MAX("source_id"), 999999999) FROM "wisdom"."items" WHERE "source_kind" = 'native'),
  (SELECT "last_value" FROM "wisdom"."native_item_seq")
));
