// Your Wildflower calendar: the feed address, what is on it (your schools' checklist due dates, your boards'
// meetings), that nobody else's shows up, and that a reset address retires the old one. Run after
// support.test.ts (it reuses that test's stub MyWildflower users and schools), like board.test.ts.
// Run: DATABASE_URL=... npx tsx server/platform/tests/calendar.test.ts

import assert from "node:assert/strict";
import { asSystem, migratePlatform } from "../db";
import * as c from "../calendar/service";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

await migratePlatform();
const soon = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

await asSystem(async (q) => {
  await q("CREATE TABLE IF NOT EXISTS mywildflower.workflow_definition_workflows (id integer PRIMARY KEY, recurring boolean)");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.workflow_instance_workflows (id integer PRIMARY KEY, external_identifier text, definition_id integer, school_id integer, deleted_at timestamptz)");
  await q("CREATE TABLE IF NOT EXISTS mywildflower.workflow_instance_processes (id integer PRIMARY KEY, workflow_id integer, title text, due_date date, completion_status integer, deleted_at timestamptz)");
  await q("ALTER TABLE mywildflower.schools ADD COLUMN IF NOT EXISTS workflow_id integer");
  await q("INSERT INTO mywildflower.workflow_definition_workflows VALUES (1, true) ON CONFLICT DO NOTHING");
  await q("INSERT INTO mywildflower.workflow_instance_workflows VALUES (5001, 'osc-a', 1, 8001, NULL), (5002, 'osc-b', 1, 8002, NULL) ON CONFLICT DO NOTHING");
  await q("DELETE FROM mywildflower.workflow_instance_processes WHERE workflow_id IN (5001, 5002)");
  await q(`INSERT INTO mywildflower.workflow_instance_processes VALUES
      (6001, 5001, 'File the annual report', $1, 1, NULL),
      (6002, 5001, 'Renew insurance; check limits, too', $2, 3, NULL),
      (6003, 5001, 'Long ago', '2001-01-01', 1, NULL),
      (6004, 5002, 'Birch only', $1, 1, NULL)`, [soon(20), soon(40)]);
  await q("DELETE FROM calendar_feeds");
});
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM users"));
const id = (email: string) => U.find((u) => u.email === email)!.id;
const tl = id("tl1@school.org"), other = id("other@example.org");

let first = "";
await check("a person gets one feed address, with webcal and Google Calendar links", async () => {
  const f = await c.myFeed(tl);
  assert.match(f.url, /\/api\/calendar\/feed\/[A-Za-z0-9_-]{32}\.ics$/);
  assert.ok(f.webcal.startsWith("webcal://"));
  assert.ok(f.google.startsWith("https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2F"));
  assert.equal((await c.myFeed(tl)).url, f.url, "the same address next time");
  assert.ok(f.upcoming >= 2, "counts what is coming up");
  first = f.url.split("/").pop()!.replace(".ics", "");
});

await check("the feed holds your schools' due dates only, done ones marked, old ones left out", async () => {
  const events = (await c.eventsForToken(first))!.filter((e) => e.kind === "checklist");
  assert.deepEqual(events.map((e) => e.uid).sort(), ["checklist-6001", "checklist-6002"]);
  const ics = c.buildFeed(events);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /SUMMARY:Due: File the annual report \(Acorn\)/);
  assert.match(ics, /SUMMARY:Done: Renew insurance\; check limits\\, too \(Acorn\)/);
  assert.match(ics, new RegExp(`DTSTART;VALUE=DATE:${soon(20).replace(/-/g, "")}`));
  assert.match(ics, /URL:.*\/school\/sup-a\/open-school\/osc-a\/checklist\/\d{4}\/\d{1,2}/);
  assert.ok(!ics.includes("Birch only"));
  assert.ok(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "lines are folded");
});

await check("someone at another school sees their own school's dates", async () => {
  const f = await c.myFeed(other);
  const events = (await c.eventsForToken(f.url.split("/").pop()!.replace(".ics", "")))!;
  assert.deepEqual(events.map((e) => e.title), ["Birch only"]);
});

await check("a new address retires the old one; unknown addresses get nothing", async () => {
  const f = await c.resetFeed(tl);
  assert.notEqual(f.url.split("/").pop(), `${first}.ics`);
  assert.equal(await c.eventsForToken(first), null);
  assert.equal(await c.eventsForToken("not a token"), null);
});

await check("board meetings of your boards are on it, at their time", async () => {
  const b = await asSystem(async (q) => {
    const [board] = await q<{ id: string }>("INSERT INTO board_boards (name, school_name, creator_email, fg_school_id) VALUES ('Calendar test board', 'Acorn', 'tl1@school.org', gen_random_uuid()) RETURNING id");
    await q("INSERT INTO board_members (board_id, email, access, status) VALUES ($1, 'tl1@school.org', 'manage', 'active') ON CONFLICT DO NOTHING", [board.id]);
    await q("INSERT INTO board_meetings (board_id, title, meets_on, start_time, duration_minutes) VALUES ($1, 'Fall board meeting', $2, '18:30', 60)", [board.id, soon(10)]);
    await q("INSERT INTO board_meetings (board_id, title, meets_on, status) VALUES ($1, 'Called off', $2, 'cancelled')", [board.id, soon(12)]);
    return board.id;
  });
  try {
    const f = await c.myFeed(tl);
    const ics = c.buildFeed((await c.eventsForToken(f.url.split("/").pop()!.replace(".ics", "")))!);
    assert.match(ics, /SUMMARY:Fall board meeting/);
    assert.match(ics, new RegExp(`DTSTART;TZID=America/Chicago:${soon(10).replace(/-/g, "")}T183000`));
    assert.match(ics, new RegExp(`DTEND;TZID=America/Chicago:${soon(10).replace(/-/g, "")}T193000`));
    assert.ok(!ics.includes("Called off"));
    const o = await c.myFeed(other);
    const theirs = (await c.eventsForToken(o.url.split("/").pop()!.replace(".ics", "")))!;
    assert.ok(!theirs.some((e) => e.kind === "board_meeting"));
  } finally {
    await asSystem((q) => q("DELETE FROM board_boards WHERE id = $1", [b]));
  }
});

console.log(`\n${n} checks passed`);
process.exit(0);
