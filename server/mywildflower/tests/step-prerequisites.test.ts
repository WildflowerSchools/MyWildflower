// A milestone that waits on others can be planned but not finished: completing one of its steps, or answering its
// decision, is refused until every prerequisite milestone is done (Matt, Dec 14 2026).
// Builds the few tables it needs in its own schema, so any empty Postgres database will do.
// Run: DATABASE_URL=... npx tsx server/mywildflower/tests/step-prerequisites.test.ts

import assert from "node:assert/strict";
import { createPool } from "../api/db";
import { newCtx } from "../api/jsonapi";
import { transaction } from "../api/records";
import type { MwOptions } from "../api/types";
import * as actions from "../api/workflow/actions";
import { StepSerializer } from "../api/workflow/serializers";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("0 passed (database checks skipped: no DATABASE_URL)");
  process.exit(0);
}
let n = 0;
const check = (name: string, fn: () => Promise<void>) => fn().then(() => { n++; console.log("ok", name); });

const SCHEMA = "mw_step_prereq_test";
const setup = createPool(url, "public");
await setup.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
await setup.query(`SET search_path = ${SCHEMA};
  CREATE TABLE workflow_definition_processes (id bigserial PRIMARY KEY, title text);
  CREATE TABLE workflow_definition_steps (id bigserial PRIMARY KEY, title text, description text, kind text, position int, completion_type text,
    min_worktime int, max_worktime int, decision_question text, decision_question_es text, deleted_at timestamp);
  CREATE TABLE workflow_instance_workflows (id bigserial PRIMARY KEY, current_phase text, external_identifier text, deleted_at timestamp,
    created_at timestamp, updated_at timestamp);
  CREATE TABLE workflow_instance_processes (id bigserial PRIMARY KEY, external_identifier text, definition_id bigint, workflow_id bigint, position int, title text,
    steps_count int, completed_steps_count int DEFAULT 0, due_date date, completion_status int DEFAULT 0, dependency_cache int,
    started_at timestamp, completed_at timestamp, created_at timestamp, updated_at timestamp, deleted_at timestamp);
  CREATE TABLE workflow_instance_steps (id bigserial PRIMARY KEY, process_id bigint, definition_id bigint, external_identifier text, title text,
    kind text, completion_type text, completed boolean, assigned boolean, position int, created_at timestamp, updated_at timestamp, deleted_at timestamp);
  CREATE TABLE workflow_instance_step_assignments (id bigserial PRIMARY KEY, step_id bigint, assignee_id bigint, completed_at timestamp,
    selected_option_id bigint, created_at timestamp, updated_at timestamp);
  CREATE TABLE workflow_instance_dependencies (id bigserial PRIMARY KEY, workflow_id bigint, workable_type text, workable_id bigint,
    prerequisite_workable_type text, prerequisite_workable_id bigint, deleted_at timestamp);
  CREATE TABLE tags (id bigserial PRIMARY KEY, name text);
  CREATE TABLE taggings (id bigserial PRIMARY KEY, tag_id bigint, taggable_type text, taggable_id bigint, context text);
  INSERT INTO workflow_instance_workflows (current_phase, external_identifier) VALUES ('planning', 'wf-1');
  INSERT INTO workflow_instance_processes (workflow_id, position, title, steps_count, due_date) VALUES
    (1, 1, 'Form the board', 1, '2030-01-01'), (1, 2, 'Select a school name', 1, '2030-01-01'), (1, 3, 'Incorporate the business', 2, '2030-01-01');
  INSERT INTO workflow_instance_steps (process_id, external_identifier, title, position) VALUES
    (1, 'st-board', 'Identify and invite board members', 1), (2, 'st-name', 'Send the name proposal', 1),
    (3, 'st-file', 'File the articles', 1), (3, 'st-cert', 'Receive the certificate', 2);
  INSERT INTO workflow_instance_dependencies (workflow_id, workable_type, workable_id, prerequisite_workable_type, prerequisite_workable_id) VALUES
    (1, 'Workflow::Instance::Process', 3, 'Workflow::Instance::Process', 1),
    (1, 'Workflow::Instance::Process', 3, 'Workflow::Instance::Process', 2);`);
await setup.end();

const pool = createPool(url, SCHEMA);
const opts = { pool, now: () => new Date("2026-12-14T12:00:00Z") } as MwOptions;
const step = async (ext: string) => (await pool.query("SELECT * FROM workflow_instance_steps WHERE external_identifier = $1", [ext])).rows[0];
const complete = (ext: string) => transaction(opts, async (db) => actions.completeStep(db, opts, await step(ext), 7));
const canComplete = async (ext: string) => {
  const ctx = newCtx(opts);
  ctx.params.personId = 7;
  return {
    can: await (StepSerializer.attributes as any).can_complete(await step(ext), ctx),
    waiting: await (StepSerializer.attributes as any).waiting_on(await step(ext), ctx),
  };
};

await check("a milestone names what it waits on", async () => {
  assert.deepEqual(await transaction(opts, (db) => actions.unmetPrerequisites(db, 3)), ["Form the board", "Select a school name"]);
  assert.deepEqual(await canComplete("st-file"), { can: false, waiting: ["Form the board", "Select a school name"] });
});
await check("its steps can't be completed yet, and nothing changes", async () => {
  await assert.rejects(complete("st-file"), (e: any) => e instanceof actions.NotAllowed && e.status === 409 && /Form the board.*Select a school name/.test(e.message));
  assert.equal((await step("st-file")).completed, null);
});
await check("once every prerequisite is done, the step can be completed", async () => {
  await complete("st-board");
  assert.deepEqual(await transaction(opts, (db) => actions.unmetPrerequisites(db, 3)), ["Select a school name"]);
  await assert.rejects(complete("st-file"), actions.NotAllowed);
  await complete("st-name");
  assert.deepEqual(await canComplete("st-file"), { can: true, waiting: [] });
  await complete("st-file");
  assert.equal((await step("st-file")).completed, true);
  assert.equal((await pool.query("SELECT dependency_cache FROM workflow_instance_processes WHERE id = 3")).rows[0].dependency_cache, 1);
});
await check("a milestone with no prerequisites is never held", async () => {
  assert.deepEqual(await transaction(opts, (db) => actions.unmetPrerequisites(db, 1)), []);
});

await pool.end();
console.log(`${n} passed`);
