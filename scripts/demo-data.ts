#!/usr/bin/env -S npx tsx
// Demo data for the STAGING copy, from the Shell (the same as Admin > Demo data in the app). See
// server/platform/demo/service.ts for what it makes. Run it with the database the app you want to fill uses:
//
//   npx tsx scripts/demo-data.ts --email you@wildflowerschools.org            make (or remake) the demo schools
//   npx tsx scripts/demo-data.ts --email you@wildflowerschools.org --remove   take them away again

import { isStaging, installStagingGuards } from "../server/staging";

const args = process.argv.slice(2);
const i = args.indexOf("--email");
const email = (i >= 0 ? args[i + 1] ?? "" : "").trim().toLowerCase();
const fail = (m: string): never => { console.error(`Error: ${m}`); process.exit(1); };
if (!isStaging()) fail("MW_STAGING is not set to 1. Run this in the staging Repl only.");
if (!email.includes("@")) fail("Give your sign-in email: --email you@wildflowerschools.org");
if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set.");
installStagingGuards();

const { migratePlatform } = await import("../server/platform/db");
const { makeDemo } = await import("../server/platform/demo/service");
await migratePlatform();
try {
  const r = await makeDemo(email, { remove: args.includes("--remove") });
  console.log("\nDemo data");
  for (const d of r.done) console.log(`  done   ${d}`);
  for (const p of r.problems) console.log(`  failed ${p}`);
  for (const s of r.schools) console.log(`  /school/${s.id}  ${s.name}`);
  process.exit(r.problems.length ? 1 : 0);
} catch (e: any) { fail(e?.message ?? String(e)); }
