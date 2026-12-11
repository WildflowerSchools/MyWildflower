// Add whatever the seed is missing to the "wisdom" schema and stop: npx tsx server/wisdom/db/seed-cli.ts
// (The app runs the seed itself at startup. This lives in its own file because the server is bundled
// into one file, where a "run directly" check inside seed.ts would also fire when the app starts.)
import { closeDb } from "./index.js";
import { seed } from "./seed.js";
try { console.log("Seed result", await seed()); } finally { await closeDb(); }
