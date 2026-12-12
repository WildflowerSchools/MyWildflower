// The Open School Checklist's school year: which year is current, the yearly roll-over that makes
// a new year's items, items still open from earlier months, and items meant for one kind of school.
// Builds the few tables it needs in its own schema, so any empty Postgres database will do.
// Run: DATABASE_URL=... npx tsx server/mywildflower/tests/checklist-year.test.ts

import assert from "node:assert/strict";
import { createPool } from "../api/db";
import { newCtx } from "../api/jsonapi";
import type { MwOptions } from "../api/types";
import { createSchoolYearItems, dueDate, schoolYear, schoolYearStartOn } from "../api/workflow/create";
import * as data from "../api/workflow/data";

let n = 0;
const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });
const at = (day: string) => () => new Date(`${day}T12:00:00Z`);

// ---------- pure parts ----------
await check("the school year changes on July 1", () => {
  assert.equal(schoolYearStartOn("2026-06-30"), 2025);
  assert.equal(schoolYearStartOn("2026-07-01"), 2026);
  assert.equal(schoolYearStartOn("2026-12-12"), 2026);
  assert.equal(schoolYearStartOn("2027-01-15"), 2026);
});
await check("the checklist follows the date unless the host pins a year", () => {
  assert.deepEqual(schoolYear({ now: at("2026-12-12") } as MwOptions), { start: 2026, end: 2027 });
  assert.deepEqual(schoolYear({ now: at("2026-12-12"), schoolYear: { start: 2025, end: 2026 } } as MwOptions), { start: 2025, end: 2026 });
  const opts = { now: at("2026-12-12") } as MwOptions;
  assert.equal(dueDate(opts, 9), "2026-09-30");
  assert.equal(dueDate(opts, 2), "2027-02-28");
  assert.equal(dueDate(opts, 8), "2027-08-31");
});
await check("kind of school from its governance", () => {
  assert.equal(data.schoolKindOf({ governance_type: "Charter" }), "charter");
  assert.equal(data.schoolKindOf({ governance_type: null, charter_id: 4 }), "charter");
  assert.equal(data.schoolKindOf({ governance_type: "Non-Profit" }), "independent");
  assert.equal(data.schoolKindOf({ governance_type: "LLC" }), "independent");
  assert.equal(data.schoolKindOf({ governance_type: "Public District" }), null);
  assert.equal(data.schoolKindOf(null), null);
});
await check("charter items are hidden from independent schools, and the other way round", () => {
  const charterItem = "Hold monthly board meeting (charter specific)";
  const charterFirst = "(charter specific) Review authorizer-required finance performance requirements";
  const independentItem = "(independent school specific) Meet with your board once per quarter";
  const everyone = "File your Form 990";
  assert.equal(data.fitsSchool(charterItem, "independent"), false);
  assert.equal(data.fitsSchool(charterFirst, "independent"), false);
  assert.equal(data.fitsSchool(independentItem, "independent"), true);
  assert.equal(data.fitsSchool(independentItem, "charter"), false);
  assert.equal(data.fitsSchool(charterItem, "charter"), true);
  assert.equal(data.fitsSchool(everyone, "charter"), true);
  assert.equal(data.fitsSchool(charterItem, null), true);
  assert.equal(data.fitsSchool(independentItem, null), true);
});

// ---------- against a database ----------
const url = process.env.DATABASE_URL;
if (!url) {
  console.log(`${n} passed (database checks skipped: no DATABASE_URL)`);
  process.exit(0);
}
const SCHEMA = "mw_checklist_year_test";
const setup = createPool(url, "public");
await setup.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
await setup.query(`SET search_path = ${SCHEMA};
  CREATE TABLE schools (id bigserial PRIMARY KEY, governance_type text, charter_id bigint, deleted_at timestamp);
  CREATE TABLE workflow_definition_workflows (id bigserial PRIMARY KEY, recurring boolean);
  CREATE TABLE workflow_definition_processes (id bigserial PRIMARY KEY, title text, title_es text, description text, description_es text,
    recurring boolean, duration int, due_months int[], previous_version_id bigint, deleted_at timestamp);
  CREATE TABLE workflow_definition_selected_processes (id bigserial PRIMARY KEY, workflow_id bigint, process_id bigint, position int, deleted_at timestamp);
  CREATE TABLE workflow_definition_steps (id bigserial PRIMARY KEY, process_id bigint, title text, title_es text, description text, description_es text,
    kind text, completion_type text, min_worktime int, max_worktime int, decision_question text, decision_question_es text, position int, deleted_at timestamp);
  CREATE TABLE workflow_definition_dependencies (id bigserial PRIMARY KEY, workflow_id bigint, workable_id bigint, prerequisite_workable_id bigint, deleted_at timestamp);
  CREATE TABLE workflow_instance_workflows (id bigserial PRIMARY KEY, definition_id bigint, school_id bigint, external_identifier text,
    created_at timestamp, updated_at timestamp, deleted_at timestamp);
  CREATE TABLE workflow_instance_processes (id bigserial PRIMARY KEY, definition_id bigint, workflow_id bigint, position int, title text, title_es text,
    description text, description_es text, external_identifier text, steps_count int, completed_steps_count int, due_date date, suggested_start_date date,
    recurring_type text, completion_status int DEFAULT 0, dependency_cache int, created_at timestamp, updated_at timestamp, deleted_at timestamp);
  CREATE TABLE workflow_instance_steps (id bigserial PRIMARY KEY, process_id bigint, definition_id bigint, external_identifier text, created_at timestamp,
    updated_at timestamp, title text, title_es text, description text, description_es text, kind text, completion_type text, min_worktime int,
    max_worktime int, decision_question text, decision_question_es text, position int);
  CREATE TABLE workflow_instance_dependencies (id bigserial PRIMARY KEY, definition_id bigint, workflow_id bigint, workable_type text, workable_id bigint,
    prerequisite_workable_type text, prerequisite_workable_id bigint, created_at timestamp, updated_at timestamp, deleted_at timestamp);
  CREATE TABLE tags (id bigserial PRIMARY KEY, name text, taggings_count int);
  CREATE TABLE taggings (id bigserial PRIMARY KEY, tag_id bigint, taggable_type text, taggable_id bigint, context text, created_at timestamp);
  INSERT INTO schools (governance_type) VALUES ('Non-Profit'), ('Charter');
  INSERT INTO workflow_definition_workflows (recurring) VALUES (true);
  INSERT INTO workflow_definition_processes (title, recurring, duration, due_months) VALUES
    ('Reconcile the bank account', true, 1, '{9,10,11,12,1,2,3,4,5,6,7,8}'),
    ('Hold monthly board meeting (charter specific)', true, 1, '{10}'),
    ('File your Form 990', true, 12, '{11}');
  INSERT INTO workflow_definition_selected_processes (workflow_id, process_id, position) VALUES (1, 1, 1), (1, 2, 2), (1, 3, 3);
  INSERT INTO workflow_definition_steps (process_id, title, position) VALUES (1, 'Match statements', 1), (3, 'Send to the board', 1);
  INSERT INTO workflow_instance_workflows (definition_id, school_id, external_identifier) VALUES (1, 1, 'wf-independent'), (1, 2, 'wf-charter');`);
await setup.end();

const pool = createPool(url, SCHEMA);
const optsOn = (day: string) => ({ pool, now: at(day) }) as MwOptions;
const itemsOf = async (wf: number) =>
  (await pool.query("SELECT title, to_char(due_date, 'YYYY-MM-DD') AS due FROM workflow_instance_processes WHERE workflow_id = $1 ORDER BY due_date, title", [wf])).rows;

await check("the roll-over makes the year's items once, and only for checklists without them", async () => {
  const first = await createSchoolYearItems(optsOn("2025-08-01"), { onlyMissing: true });
  assert.equal(first.schoolYear, "2025-26");
  assert.equal(first.workflows, 2);
  assert.equal(first.created, 2 * 14); // 12 monthly, 1 board meeting, 1 Form 990 each
  const again = await createSchoolYearItems(optsOn("2025-12-01"), { onlyMissing: true });
  assert.equal(again.workflows, 0);
  const forced = await createSchoolYearItems(optsOn("2025-12-01"));
  assert.equal(forced.created, 0, "running it again makes nothing twice");
});
await check("on July 1 the next school year's items appear, and last year's stay", async () => {
  const before = await createSchoolYearItems(optsOn("2026-06-30"), { onlyMissing: true });
  assert.equal(before.workflows, 0);
  const next = await createSchoolYearItems(optsOn("2026-07-01"), { onlyMissing: true });
  assert.equal(next.schoolYear, "2026-27");
  assert.equal(next.created, 28);
  const items = await itemsOf(1);
  assert.equal(items.length, 28);
  assert.ok(items.some((i) => i.title === "File your Form 990" && i.due === "2026-11-30"));
  assert.ok(items.some((i) => i.title === "Reconcile the bank account" && i.due === "2027-08-31"));
  const steps = (await pool.query("SELECT count(*)::int AS n FROM workflow_instance_steps")).rows[0].n;
  assert.equal(steps, 2 * 2 * 13, "each item copies its steps");
});
await check("items still open from earlier months of the same school year", async () => {
  // In the independent school's 2026-27 year, September's reconciliation is done and October's is not.
  await pool.query(
    "UPDATE workflow_instance_processes SET completion_status = $1 WHERE workflow_id = 1 AND due_date = '2026-09-30' AND title = 'Reconcile the bank account'",
    [data.FINISHED],
  );
  const ctx = newCtx(optsOn("2026-12-12"));
  const overdue = await data.overdueProcesses(ctx, 1, "2026-12-01");
  const titles = overdue.map((p) => `${p.title} ${String(p.due_date).slice(0, 10)}`);
  assert.ok(titles.includes("Reconcile the bank account 2026-10-31"));
  assert.ok(titles.includes("Reconcile the bank account 2026-11-30"));
  assert.ok(!titles.some((t) => t.endsWith("2026-09-30")), "done items are not carried over");
  assert.ok(!titles.some((t) => t.endsWith("2026-12-31")), "this month's items are not overdue");
  assert.ok(!titles.some((t) => t.startsWith("Reconcile the bank account 2026-0")), "last school year's items stay behind");
  assert.equal(overdue.length, 4); // October and November reconciliations, the October board meeting, the Form 990
});
await check("each checklist knows its school's kind", async () => {
  const ctx = newCtx(optsOn("2026-12-12"));
  const wfs = (await pool.query("SELECT * FROM workflow_instance_workflows ORDER BY id")).rows;
  assert.equal(await data.schoolKindOfWorkflow(ctx, wfs[0]), "independent");
  assert.equal(await data.schoolKindOfWorkflow(ctx, wfs[1]), "charter");
  const overdue = await data.overdueProcesses(ctx, wfs[0].id, "2026-12-01");
  const kind = await data.schoolKindOfWorkflow(ctx, wfs[0]);
  assert.equal(overdue.filter((p) => data.fitsSchool(p.title, kind)).length, 3, "the charter board meeting is hidden");
});

await pool.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
await pool.end();
console.log(`${n} passed`);
