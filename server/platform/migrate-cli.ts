// Bring a database up to date with the platform's SQL files, on purpose, before publishing code that carries new SQL.
//
//   npm run db:platform -- --check      list the files the database has not run yet; changes nothing
//   npm run db:platform                 run them, one file per transaction, and say which ran
//
// It works on the database in DATABASE_URL. To prepare the live database from the workspace shell before a publish:
//   DATABASE_URL="$PROD_DATABASE_URL" npm run db:platform -- --check
//   DATABASE_URL="$PROD_DATABASE_URL" npm run db:platform
// Every file is safe to run again, and a file that already ran with the same text is skipped.

import { closePlatformPool, migratePlatform, pendingPlatformSql } from "./db";

const check = process.argv.includes("--check");
void (async () => {
try {
  const waiting = await pendingPlatformSql();
  if (!waiting.length) console.log("Up to date: the database has run every SQL file.");
  else if (check) console.log(`Waiting to run (${waiting.length}):\n${waiting.map((f) => `  ${f}`).join("\n")}`);
  else {
    console.log(`Running ${waiting.length} file${waiting.length === 1 ? "" : "s"}…`);
    // a person is watching, so wait longer for a lock than a server start does
    const { applied } = await migratePlatform({ apply: true, lockTimeout: "60s", log: (line) => console.log(`  ${line}`) });
    console.log(`Done: ${applied.length} file${applied.length === 1 ? "" : "s"} ran.`);
  }
  if (check && waiting.length) process.exitCode = 2;
} catch (err: any) {
  console.error(`Stopped: ${err?.message ?? err}\nFiles that ran before this point are kept; run it again to carry on.`);
  process.exitCode = 1;
} finally {
  await closePlatformPool().catch(() => {});
}
})();
