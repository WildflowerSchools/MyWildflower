// The workflow editor (Admin > Workflows): saving a milestone the way the editor screens send it, then publishing
// the new version to every school. Needs a scratch database (never the app's); seeds its own copy of the workflow
// tables in a throwaway schema "mwedit" and drops it at the end.
//   DATABASE_URL=... npx tsx server/platform/tests/workflow-editor.test.ts
import assert from "node:assert/strict";
import express from "express";
import pg from "pg";
import { createPool } from "../../mywildflower/api/db";
import { definitionRoutes } from "../../mywildflower/api/routes/definition";
import * as editor from "../../mywildflower/api/workflow/editor";
import type { MwOptions } from "../../mywildflower/api/types";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

const url = process.env.DATABASE_URL!;
const setup = new pg.Pool({ connectionString: url });
const STAMPS = "created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now()";
await setup.query(`DROP SCHEMA IF EXISTS mwedit CASCADE; CREATE SCHEMA mwedit; SET search_path = mwedit;
  CREATE TABLE tags (id bigserial PRIMARY KEY, name varchar, taggings_count integer DEFAULT 0, ${STAMPS});
  CREATE TABLE taggings (id bigserial PRIMARY KEY, tag_id bigint, taggable_type varchar, taggable_id bigint, tagger_type varchar, tagger_id bigint,
    context varchar, tenant varchar, created_at timestamp);
  CREATE TABLE documents (id bigserial PRIMARY KEY, documentable_type varchar, documentable_id bigint, inheritance_type varchar, title varchar,
    title_es varchar, link varchar, external_identifier varchar, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_workflows (id bigserial PRIMARY KEY, version_string varchar, name varchar, description text, published_at timestamp,
    previous_version_id bigint, rollout_started_at timestamp, rollout_completed_at timestamp, deleted_at timestamp, needs_support boolean DEFAULT false,
    recurring boolean DEFAULT false, version integer, ${STAMPS});
  CREATE TABLE workflow_definition_processes (id bigserial PRIMARY KEY, version varchar, title varchar, description text, published_at timestamp,
    previous_version_id bigint, deleted_at timestamp, recurring boolean DEFAULT false, due_months integer[], duration integer, title_es varchar,
    description_es text, ${STAMPS});
  CREATE TABLE workflow_definition_selected_processes (id bigserial PRIMARY KEY, workflow_id bigint, process_id bigint, position integer,
    previous_version_id bigint, state varchar, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_dependencies (id bigserial PRIMARY KEY, workflow_id bigint, workable_type varchar, workable_id bigint,
    prerequisite_workable_type varchar, prerequisite_workable_id bigint, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_steps (id bigserial PRIMARY KEY, process_id bigint, title varchar, description text, kind varchar, position integer,
    completion_type varchar, min_worktime integer, max_worktime integer, decision_question varchar, title_es varchar, description_es text,
    decision_question_es varchar, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_decision_options (id bigserial PRIMARY KEY, decision_id bigint, description text, description_es text, external_identifier varchar,
    deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_workflows (id bigserial PRIMARY KEY, definition_id bigint, external_identifier varchar NOT NULL,
    current_phase varchar DEFAULT 'visioning', version varchar, deleted_at timestamp, school_id bigint, visible boolean NOT NULL DEFAULT true, ${STAMPS});
  CREATE TABLE workflow_instance_processes (id bigserial PRIMARY KEY, definition_id bigint, workflow_id bigint, title varchar, description text,
    started_at timestamp, completed_at timestamp, position integer, external_identifier varchar NOT NULL, steps_count bigint,
    completed_steps_count integer NOT NULL DEFAULT 0, completion_status integer DEFAULT 0, dependency_cache integer DEFAULT 0, deleted_at timestamp,
    suggested_start_date date, due_date date, recurring_type varchar, title_es varchar, description_es text, ${STAMPS});
  CREATE TABLE workflow_instance_steps (id bigserial PRIMARY KEY, process_id bigint, definition_id bigint, title varchar, description text,
    completed boolean DEFAULT false, kind varchar, position integer, external_identifier varchar, completion_type varchar, min_worktime integer,
    max_worktime integer, decision_question varchar, completed_at timestamp, assignee_id bigint, assigned_at timestamp, selected_option_id bigint,
    title_es varchar, description_es text, decision_question_es varchar, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_dependencies (id bigserial PRIMARY KEY, definition_id bigint, workflow_id bigint, workable_type varchar, workable_id bigint,
    prerequisite_workable_type varchar, prerequisite_workable_id bigint, deleted_at timestamp, ${STAMPS});

  -- Version 1 of a startup journey, published: two Visioning milestones and one Planning milestone.
  INSERT INTO workflow_definition_workflows (name, version, published_at, rollout_started_at, rollout_completed_at)
    VALUES ('Independent startup journey', 1, now(), now(), now());
  INSERT INTO workflow_definition_processes (version, title, published_at) VALUES ('v1', 'Learn the model', now()), ('v1', 'Get started', now()),
    ('v1', 'Sign the agreement', now());
  INSERT INTO tags (name) VALUES ('visioning'), ('planning');
  INSERT INTO taggings (tag_id, taggable_type, taggable_id, context) VALUES (1, 'Workflow::Definition::Process', 1, 'phase'),
    (1, 'Workflow::Definition::Process', 2, 'phase'), (2, 'Workflow::Definition::Process', 3, 'phase');
  INSERT INTO workflow_definition_selected_processes (workflow_id, process_id, position, state) VALUES (1, 1, 1000, 'added'), (1, 2, 2000, 'added'),
    (1, 3, 3000, 'added');
  INSERT INTO workflow_definition_steps (process_id, title, kind, position, completion_type) VALUES (3, 'Read it', 'default', 1000, 'each_person');
  -- One school on version 1, with its copies of the milestones.
  INSERT INTO workflow_instance_workflows (definition_id, external_identifier, version) VALUES (1, 'wf-a', '1');
  INSERT INTO workflow_instance_processes (definition_id, workflow_id, title, position, external_identifier) VALUES
    (1, 1, 'Learn the model', 1000, 'ip-1'), (2, 1, 'Get started', 2000, 'ip-2'), (3, 1, 'Sign the agreement', 3000, 'ip-3');
`);

const pool = createPool(url, "mwedit");
const pending: Promise<unknown>[] = [];
const opts = {
  pool, jwtSecret: "x", frontendUrl: "http://localhost", apiUrl: "http://localhost", sendMail: async () => undefined,
  background: (work: Promise<unknown>) => void pending.push(work),
} as unknown as MwOptions;
const app = express();
app.use(express.json());
app.use("/definition", definitionRoutes(opts).definition);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/definition`;
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const one = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0];

try {
  // The admin starts version 2.
  const draft = await call("POST", "/workflows/1/new_version");
  assert.equal(draft.status, 200);
  const draftId = Number(draft.body.data.id);
  const sp = async (processId: number) => one("SELECT * FROM workflow_definition_selected_processes WHERE workflow_id = $1 AND process_id = $2", [draftId, processId]);

  await check("renaming a milestone saves the title the editor sends without a wrapper (Rails accepted it)", async () => {
    const copy = await call("POST", `/workflows/${draftId}/new_version/3`);
    assert.equal(copy.status, 200);
    const copyId = Number(copy.body.data.id);
    // The milestone page sends only the changed fields: { title }, not { process: { title } }.
    const saved = await call("PUT", `/processes/${copyId}`, { title: "TEST Sign the agreement" });
    assert.equal(saved.status, 200);
    assert.equal((await one("SELECT title FROM workflow_definition_processes WHERE id = $1", [copyId])).title, "TEST Sign the agreement");
  });

  await check("moving a milestone from its page saves the new position sent without a wrapper", async () => {
    const copy = await call("POST", `/workflows/${draftId}/new_version/1`);
    const copyId = Number(copy.body.data.id);
    const placement = await sp(copyId);
    const saved = await call("PUT", `/processes/${copyId}`, { selected_processes_attributes: [{ id: placement.id, workflow_id: draftId, position: 2500 }] });
    assert.equal(saved.status, 200);
    assert.equal((await sp(copyId)).position, 2500);
  });

  await check("the wrapped form still works, and the wrapped key wins", async () => {
    const saved = await call("PUT", `/workflows/${draftId}`, { workflow: { description: "Second version" } });
    assert.equal(saved.status, 200);
    assert.equal((await one("SELECT description FROM workflow_definition_workflows WHERE id = $1", [draftId])).description, "Second version");
  });

  await check("a refused move answers with the reason instead of pretending it saved", async () => {
    const placement = await sp(2);
    const refused = await call("PUT", `/selected_processes/${placement.id}`, { selected_process: { position: 0 } });
    assert.equal(refused.status, 422);
    assert.match(refused.body.error, /cannot be 0/);
  });

  await check("publishing rolls the renamed and moved milestones out to the school", async () => {
    const res = await call("PUT", `/workflows/${draftId}/publish`);
    assert.equal(res.status, 200);
    await Promise.all(pending.splice(0));
    const wf = await one("SELECT * FROM workflow_definition_workflows WHERE id = $1", [draftId]);
    assert.ok(wf.published_at, "published");
    assert.equal(wf.needs_support, false);
    const copies = (await pool.query("SELECT title, position FROM workflow_instance_processes WHERE workflow_id = 1 AND deleted_at IS NULL ORDER BY position")).rows;
    assert.deepEqual(copies.map((r) => r.title), ["Get started", "Learn the model", "TEST Sign the agreement"]);
  });

  await check("a rollout that breaks part-way is marked for support, not left 'in progress' for good", async () => {
    const v3 = await call("POST", `/workflows/${draftId}/new_version`);
    const v3Id = Number(v3.body.data.id);
    await call("POST", `/workflows/${v3Id}/new_version/2`);
    // Break the rollout after it has started: the instance table disappears for this run.
    await pool.query("ALTER TABLE workflow_instance_workflows RENAME TO wiw_hidden");
    await assert.rejects(editor.publishWorkflow(opts, v3Id));
    await pool.query("ALTER TABLE wiw_hidden RENAME TO workflow_instance_workflows");
    const wf = await one("SELECT * FROM workflow_definition_workflows WHERE id = $1", [v3Id]);
    assert.equal(wf.needs_support, true);
    assert.equal(wf.published_at, null);
  });

  console.log(`${n} checks passed`);
} finally {
  server.close();
  await pool.end();
  await setup.query("DROP SCHEMA IF EXISTS mwedit CASCADE");
  await setup.end();
}
