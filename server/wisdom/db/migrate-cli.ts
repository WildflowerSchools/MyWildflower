// Set up the "wisdom" schema in $WISDOM_DATABASE_URL (or $DATABASE_URL) and stop: npx tsx server/wisdom/db/migrate-cli.ts
import { closeDb } from "./index.js";
import { migrateWisdom } from "./migrate.js";
try { await migrateWisdom(); console.log('Schema "wisdom" is up to date.'); } finally { await closeDb(); }
