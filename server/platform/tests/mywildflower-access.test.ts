// MyWildflower: who may act for a school (server/mywildflower/api/access.ts) and milestones that wait on earlier
// ones (workflow/actions.ts). Needs a scratch database (never the app's); seeds its own small copy of the
// MyWildflower tables in a throwaway schema "mwaccess" and drops it at the end. No platform tables are needed.
//   DATABASE_URL=... npx tsx server/platform/tests/mywildflower-access.test.ts
import assert from "node:assert/strict";
import express from "express";
import pg from "pg";
import { createPool } from "../../mywildflower/api/db";
import { writeRoutes } from "../../mywildflower/api/routes/writes";
import { workflowRoutes } from "../../mywildflower/api/routes/workflow";
import { mayActForSchool, mayActForWorkflow } from "../../mywildflower/api/access";
import * as actions from "../../mywildflower/api/workflow/actions";
import { removedAccount, restoreAccount, transaction } from "../../mywildflower/api/records";
import { connectorUser, getWorkflow, mySchools, openChecklistItems } from "../../mywildflower/api/connector";
import type { MwOptions, UserRow } from "../../mywildflower/api/types";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

const url = process.env.DATABASE_URL!;
const setup = new pg.Pool({ connectionString: url });
const STAMPS = "created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()";
await setup.query(`DROP SCHEMA IF EXISTS mwaccess CASCADE; CREATE SCHEMA mwaccess; SET search_path = mwaccess;
  CREATE TABLE people (id serial PRIMARY KEY, external_identifier text, email text, first_name text, last_name text, active boolean DEFAULT true, deleted_at timestamp, ${STAMPS});
  CREATE TABLE users (id serial PRIMARY KEY, external_identifier text, email text, person_id int, is_admin boolean, jti text, encrypted_password text, authentication_token text, authentication_token_created_at timestamp, deleted_at timestamp, ${STAMPS});
  CREATE TABLE schools (id serial PRIMARY KEY, external_identifier text, name text, status text, workflow_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE school_relationships (id serial PRIMARY KEY, external_identifier text, school_id int, person_id int, start_date date, end_date date, title text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE tags (id serial PRIMARY KEY, name text, ${STAMPS});
  CREATE TABLE taggings (id serial PRIMARY KEY, tag_id int, taggable_type text, taggable_id int, context text, ${STAMPS});
  CREATE TABLE addresses (id serial PRIMARY KEY, addressable_type text, addressable_id int, city text, state text, deleted_at timestamp);
  CREATE TABLE ssj_teams (id serial PRIMARY KEY, external_identifier text, workflow_id int, ops_guide_id int, regional_growth_lead_id int, temp_name text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE ssj_team_members (id serial PRIMARY KEY, ssj_team_id int, person_id int, role text, status text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_workflows (id serial PRIMARY KEY, name text, description text, version text, recurring boolean, ${STAMPS});
  CREATE TABLE workflow_instance_workflows (id serial PRIMARY KEY, external_identifier text, definition_id int, school_id int, current_phase text, visible boolean, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_processes (id serial PRIMARY KEY, external_identifier text, workflow_id int, definition_id int, title text, position int,
    steps_count int, completed_steps_count int DEFAULT 0, completion_status int DEFAULT 0, dependency_cache int, suggested_start_date date, due_date date,
    started_at timestamp, completed_at timestamp, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_processes (id serial PRIMARY KEY, title text, ${STAMPS});
  CREATE TABLE workflow_definition_steps (id serial PRIMARY KEY, process_id int, title text, description text, kind text, position int, completion_type text,
    min_worktime int, max_worktime int, decision_question text, decision_question_es text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_steps (id serial PRIMARY KEY, external_identifier text, process_id int, definition_id int, title text, title_es text,
    description text, description_es text, kind text, position int, completion_type text, decision_question text, decision_question_es text,
    completed boolean DEFAULT false, assigned boolean DEFAULT false, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_step_assignments (id serial PRIMARY KEY, step_id int, assignee_id int, completed_at timestamp, selected_option_id int, ${STAMPS});
  CREATE TABLE workflow_instance_dependencies (id serial PRIMARY KEY, definition_id int, workflow_id int, workable_type text, workable_id int,
    prerequisite_workable_type text, prerequisite_workable_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_decision_options (id serial PRIMARY KEY, external_identifier text, decision_id int, description text, description_es text, ${STAMPS});
  CREATE TABLE documents (id serial PRIMARY KEY, documentable_type text, documentable_id int, title text, link text, ${STAMPS});

  -- people 1..11
  INSERT INTO people (external_identifier, email, first_name) VALUES
    ('p-tla','tla@a.org','TlA'), ('p-etla','etla@a.org','EtlA'), ('p-og','og@wf.org','Guide'), ('p-rgl','rgl@wf.org','Growth'),
    ('p-board','board@a.org','Board'), ('p-former','former@a.org','Former'), ('p-tlb','tlb@b.org','TlB'),
    ('p-admin','admin@x.org','Admin'), ('p-staff','staff@example.org','Staff'), ('p-out','out@x.org','Outsider'), ('p-etlb','etlb@b.org','EtlB');
  INSERT INTO users (external_identifier, email, person_id, is_admin) SELECT 'u-' || substr(external_identifier, 3), email, id, email = 'admin@x.org' FROM people;
  -- School A: an emerging school with its startup journey (workflow 1) and team; school B: an open school with its checklist (workflow 2).
  INSERT INTO workflow_definition_workflows (name, recurring) VALUES ('Startup journey', false), ('Open school checklist', true);
  INSERT INTO workflow_instance_workflows (external_identifier, definition_id, school_id, current_phase) VALUES ('wf-a', 1, 1, 'visioning'), ('wf-b', 2, 2, null);
  INSERT INTO schools (external_identifier, name, status) VALUES ('sch-a', 'School A', 'Emerging'), ('sch-b', 'School B', 'Open');
  INSERT INTO ssj_teams (external_identifier, workflow_id, ops_guide_id, regional_growth_lead_id) VALUES ('team-a', 1, 3, 4);
  INSERT INTO ssj_team_members (ssj_team_id, person_id, role, status) VALUES (1, 2, 'partner', 'active'), (1, 10, 'partner', 'inactive');
  INSERT INTO tags (name) VALUES ('Teacher Leader'), ('Emerging Teacher Leader'), ('Board Member');
  INSERT INTO school_relationships (external_identifier, school_id, person_id, end_date) VALUES
    ('sr-tla', 1, 1, null), ('sr-board', 1, 5, null), ('sr-former', 1, 6, '2020-01-01'), ('sr-tlb', 2, 7, null), ('sr-etlb', 2, 11, null);
  INSERT INTO taggings (tag_id, taggable_type, taggable_id, context) VALUES
    (1, 'SchoolRelationship', 1, 'roles'), (3, 'SchoolRelationship', 2, 'roles'), (1, 'SchoolRelationship', 3, 'roles'),
    (1, 'SchoolRelationship', 4, 'roles'), (2, 'SchoolRelationship', 5, 'roles');
  -- Workflow A: milestone 1 (nothing to wait on), milestone 2 waits on 1, milestone 3 waits on 1 but its mark was never updated.
  -- Workflow B: one milestone.
  INSERT INTO workflow_instance_processes (external_identifier, workflow_id, title, position, steps_count, dependency_cache) VALUES
    ('pr-a1', 1, 'Find your partners', 1, 1, 1), ('pr-a2', 1, 'Choose a name', 2, 2, null), ('pr-a3', 1, 'Write a budget', 3, 1, null),
    ('pr-b1', 2, 'File the annual report', 1, 1, 1);
  INSERT INTO workflow_instance_dependencies (workflow_id, workable_type, workable_id, prerequisite_workable_type, prerequisite_workable_id) VALUES
    (1, 'Workflow::Instance::Process', 2, 'Workflow::Instance::Process', 1), (1, 'Workflow::Instance::Process', 3, 'Workflow::Instance::Process', 1);
  INSERT INTO workflow_definition_steps (process_id, title, kind, position, completion_type) VALUES (null, 'Decide', 'decision', 2000, 'one_per_group');
  INSERT INTO workflow_decision_options (external_identifier, decision_id, description) VALUES ('opt-1', 1, 'Yes');
  INSERT INTO workflow_instance_steps (external_identifier, process_id, definition_id, title, kind, position, completion_type) VALUES
    ('st-a1', 1, null, 'Meet', null, 1000, 'one_per_group'), ('st-a2', 2, null, 'List names', null, 1000, 'one_per_group'),
    ('st-a2d', 2, 1, null, null, null, null), ('st-a3', 3, null, 'Draft', null, 1000, 'one_per_group'), ('st-b1', 4, null, 'File it', null, 1000, 'one_per_group');`);

const staffEmails = new Set(["staff@example.org"]);
const pool = createPool(url, "mwaccess");
const opts = {
  pool, jwtSecret: "x", frontendUrl: "https://mw.test", apiUrl: "https://mw.test/mw", sendMail: async () => {},
  isStaff: async (email: string) => staffEmails.has(email.toLowerCase()),
} as unknown as MwOptions;
const user = async (ext: string) => (await pool.query("SELECT * FROM users WHERE external_identifier = $1", [ext])).rows[0] as UserRow;

const app = express();
app.use(express.json());
app.use(async (req, _res, next) => { req.mwUser = await user(String(req.get("x-user"))); next(); });
const w = writeRoutes(opts);
const flow = workflowRoutes(opts);
app.use("/v1/people", w.people);
app.use("/v1/schools", w.schools);
app.use("/v1/school_relationships", w.relationships);
app.use("/v1/workflow", flow.workflow);
app.use("/v1/dashboard", flow.dashboard);
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { console.error(err); res.status(500).json({ error: "server error" }); });
const srv = app.listen(0);
const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const call = async (method: string, path: string, who: string, body?: unknown) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-user": who }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, body: json };
};
const forbidden = async (method: string, path: string, who: string, body?: unknown) => {
  const r = await call(method, path, who, body);
  assert.equal(r.status, 403, `${method} ${path} as ${who}: ${JSON.stringify(r.body)}`);
  assert.match(r.body.error, /You do not have access to do this for this school/);
};

try {
  const school = async (ext: string) => (await pool.query("SELECT id FROM schools WHERE external_identifier = $1", [ext])).rows[0].id as number;
  const A = await school("sch-a"), B = await school("sch-b");

  await check("who may act for school A", async () => {
    const may = async (u: string) => mayActForSchool(opts, await user(u), A);
    for (const u of ["u-tla", "u-etla", "u-og", "u-rgl", "u-admin", "u-staff"]) assert.equal(await may(u), true, u);
    for (const u of ["u-board", "u-former", "u-tlb", "u-out"]) assert.equal(await may(u), false, u);
    assert.equal(await mayActForSchool(opts, await user("u-tlb"), B), true);
    assert.equal(await mayActForSchool(opts, await user("u-etlb"), B), true);
    assert.equal(await mayActForSchool(opts, await user("u-tla"), B), false);
  });

  await check("the same for the checklists: a school's journey and its team", async () => {
    assert.equal(await mayActForWorkflow(opts, await user("u-etla"), 1), true);
    assert.equal(await mayActForWorkflow(opts, await user("u-og"), 1), true);
    assert.equal(await mayActForWorkflow(opts, await user("u-out"), 1), false); // an inactive team member
    assert.equal(await mayActForWorkflow(opts, await user("u-tla"), 2), false);
    assert.equal(await mayActForWorkflow(opts, await user("u-staff"), 2), true);
    // Without the host's staff list nobody is staff.
    assert.equal(await mayActForWorkflow({ ...opts, isStaff: undefined }, await user("u-staff"), 2), false);
  });

  await check("another school's record cannot be changed: school, relationships, partners", async () => {
    await forbidden("PUT", "/v1/schools/sch-b", "u-tla", { school: { name: "Mine now" } });
    await forbidden("PUT", "/v1/schools/sch-a", "u-board", { school: { name: "Mine now" } });
    await forbidden("POST", "/v1/school_relationships", "u-tla", { school_relationship: { school_id: "sch-b", person_id: "p-tla" } });
    await forbidden("PUT", "/v1/school_relationships/sr-tlb", "u-tla", { school_relationship: { title: "x" } });
    await forbidden("DELETE", "/v1/school_relationships/sr-tlb", "u-tla");
    await forbidden("PUT", "/v1/schools/sch-b/invite_partner", "u-tla", { person: { email: "new@x.org" } });
    await forbidden("PUT", "/v1/schools/sch-b/reinvite_partner", "u-tla", { person: { id: "p-tlb" } });
    await forbidden("PUT", "/v1/schools/sch-b/remove_partner", "u-tla", { person: { id: "p-tlb" } });
    const rows = await pool.query("SELECT name FROM schools WHERE id = $1 UNION ALL SELECT coalesce(title, '') FROM school_relationships WHERE external_identifier = 'sr-tlb' AND deleted_at IS NULL AND end_date IS NULL", [B]);
    assert.deepEqual(rows.rows.map((r) => r.name), ["School B", ""]);
  });

  await check("another school's checklist cannot be read or changed", async () => {
    await forbidden("GET", "/v1/workflow/workflows/wf-b", "u-tla");
    await forbidden("GET", "/v1/workflow/workflows/wf-b/processes", "u-tla");
    await forbidden("GET", "/v1/workflow/workflows/wf-b/resources", "u-tla");
    await forbidden("GET", "/v1/workflow/workflows/wf-b/assigned_steps", "u-tla");
    await forbidden("GET", "/v1/workflow/processes/pr-b1", "u-tla");
    await forbidden("GET", "/v1/workflow/processes/pr-b1/steps/st-b1", "u-tla");
    await forbidden("GET", "/v1/dashboard/progress?workflow_id=wf-b", "u-tla");
    await forbidden("POST", "/v1/workflow/processes/pr-b1/steps", "u-tla", { step: { title: "Sneaky" } });
    for (const action of ["complete", "uncomplete", "reorder", "assign", "unassign"]) await forbidden("PUT", `/v1/workflow/steps/st-b1/${action}`, "u-tla", { person_id: "p-tla", assignee_id: "p-tlb" });
    await forbidden("PUT", "/v1/workflow/steps/st-a1/complete", "u-board");
    const b1 = (await pool.query("SELECT completed FROM workflow_instance_steps WHERE external_identifier = 'st-b1'")).rows[0];
    assert.equal(b1.completed, false);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM workflow_instance_steps WHERE title = 'Sneaky'")).rows[0].n, 0);
  });

  await check("the school's own people, admins and staff can read it", async () => {
    for (const u of ["u-tlb", "u-etlb", "u-admin", "u-staff"]) {
      const r = await call("GET", "/v1/workflow/workflows/wf-b", u);
      assert.equal(r.status, 200, u);
      assert.equal(r.body.data.attributes.name, "Open school checklist");
    }
    assert.equal((await call("GET", "/v1/workflow/workflows/wf-a", "u-rgl")).status, 200);
  });

  await check("a step can only be given to someone who may act for the school", async () => {
    const r = await call("PUT", "/v1/workflow/steps/st-a1/assign", "u-tla", { person_id: "p-tlb" });
    assert.equal(r.status, 403);
    assert.match(r.body.error, /cannot be assigned/);
    const again = await call("PUT", "/v1/workflow/steps/st-a1/assign", "u-tla", { person_id: "p-board" });
    assert.equal(again.status, 403);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM workflow_instance_step_assignments")).rows[0].n, 0);
    // Someone on the startup team, or staff, can be given it (checked inside a transaction that is rolled back).
    for (const ext of ["p-etla", "p-staff"]) {
      await assert.rejects(transaction(opts, async (db) => {
        const step = (await db.query("SELECT * FROM workflow_instance_steps WHERE external_identifier = 'st-a1'")).rows[0];
        const person = (await db.query("SELECT * FROM people WHERE external_identifier = $1", [ext])).rows[0];
        await actions.assignStep(db, opts, step, person);
        throw new Error("rollback");
      }), /rollback/);
    }
  });

  await check("anyone who supports the school can give a step to any of its teacher leaders, Field Guide's included", async () => {
    await pool.query(`ALTER TABLE people ADD COLUMN fg_person_id text; ALTER TABLE people ADD COLUMN image_url text;
      ALTER TABLE schools ADD COLUMN fg_school_id text;
      CREATE TABLE IF NOT EXISTS active_storage_blobs (id serial PRIMARY KEY, filename text, content_type text, key text, byte_size int, ${STAMPS});
      CREATE TABLE IF NOT EXISTS active_storage_attachments (id serial PRIMARY KEY, name text, record_type text, record_id int, blob_id int, ${STAMPS});
      INSERT INTO people (external_identifier, email, first_name, last_name, fg_person_id) VALUES ('p-fgtl', 'fgtl@a.org', 'Field', 'Guide', 'fg-tl');
      UPDATE schools SET fg_school_id = 'fg-a' WHERE external_identifier = 'sch-a';`);
    const names = (r: { body: any }) => r.body.data.map((p: any) => p.id).sort();
    // Without Field Guide: the school's current teacher leaders and its startup team's active members.
    const plain = await call("GET", "/v1/workflow/workflows/wf-a/assignable_people", "u-og");
    assert.equal(plain.status, 200, JSON.stringify(plain.body));
    assert.deepEqual(names(plain), ["p-etla", "p-tla"]);
    assert.equal(plain.body.data[0].attributes.firstName !== undefined, true);
    // The same list for the school's own teacher leader, the growth lead, staff and admins; not for another school's.
    for (const u of ["u-tla", "u-rgl", "u-staff", "u-admin"]) {
      assert.deepEqual(names(await call("GET", "/v1/workflow/workflows/wf-a/assignable_people", u)), ["p-etla", "p-tla"], u);
    }
    await forbidden("GET", "/v1/workflow/workflows/wf-b/assignable_people", "u-tla");
    assert.deepEqual(names(await call("GET", "/v1/workflow/workflows/wf-b/assignable_people", "u-tlb")), ["p-etlb", "p-tlb"]);

    // With Field Guide: its current teacher leaders join the list (one of them has no MyWildflower person yet).
    const calls: string[] = [];
    (opts as any).fieldGuide = async (_m: string, path: string) => {
      calls.push(path);
      return { teacherLeaders: [{ personId: "fg-tl" }, { personId: "fg-nobody" }] };
    };
    const fg = await call("GET", "/v1/workflow/workflows/wf-a/assignable_people", "u-og");
    assert.deepEqual(names(fg), ["p-etla", "p-fgtl", "p-tla"]);
    assert.deepEqual(fg.body.meta, { field_guide: "used", not_in_mywildflower: 1 });
    assert.deepEqual(calls, ["/schools/fg-a"]);

    // The ops guide gives steps to a teacher leader and to Field Guide's teacher leader; the board member is still refused.
    assert.equal((await call("PUT", "/v1/workflow/steps/st-a1/assign", "u-og", { person_id: "p-tla" })).status, 200);
    assert.equal((await call("PUT", "/v1/workflow/steps/st-a1/assign", "u-og", { person_id: "p-fgtl" })).status, 200);
    assert.equal((await call("PUT", "/v1/workflow/steps/st-a1/assign", "u-og", { person_id: "p-board" })).status, 403);
    const given = (await pool.query(`SELECT p.external_identifier AS ext FROM workflow_instance_step_assignments a
      JOIN people p ON p.id = a.assignee_id JOIN workflow_instance_steps s ON s.id = a.step_id WHERE s.external_identifier = 'st-a1' ORDER BY 1`)).rows;
    assert.deepEqual(given.map((r) => r.ext), ["p-fgtl", "p-tla"]);

    // When Field Guide doesn't answer, MyWildflower's own list still works.
    (opts as any).fieldGuide = async () => { throw new Error("asleep"); };
    const down = await call("GET", "/v1/workflow/workflows/wf-a/assignable_people", "u-og");
    assert.deepEqual(names(down), ["p-etla", "p-tla"]);
    assert.equal(down.body.meta.field_guide, "unavailable");
    delete (opts as any).fieldGuide;
    await pool.query("DELETE FROM workflow_instance_step_assignments");
  });
  // The release access check runs every permissions case. Plain invocation also checks milestone transitions.
  if (!process.argv.includes("--permissions-only")) {
    await check("a milestone that waits on unfinished ones cannot be completed, and the answer names them", async () => {
      const r = await call("PUT", "/v1/workflow/steps/st-a2/complete", "u-tla");
      assert.equal(r.status, 409);
      assert.match(r.body.error, /Finish "Find your partners" first\. This milestone waits on it\./);
      assert.deepEqual(r.body.waiting_on, [{ id: "pr-a1", title: "Find your partners" }]);
      const d = await call("PUT", "/v1/workflow/steps/st-a2d/select_option", "u-tla", { step: { selected_option_id: "opt-1" } });
      assert.equal(d.status, 409);
      const rows = (await pool.query("SELECT count(*)::int AS n FROM workflow_instance_step_assignments")).rows[0].n;
      assert.equal(rows, 0, "nothing was saved");
      const s = (await pool.query("SELECT completed FROM workflow_instance_steps WHERE external_identifier IN ('st-a2', 'st-a2d')")).rows;
      assert.ok(s.every((x) => x.completed === false));
      // Admins are held to the same order.
      assert.equal((await call("PUT", "/v1/workflow/steps/st-a2/complete", "u-admin")).status, 409);
    });

    const me = (await user("u-tla")).person_id!;
    const run = (ext: string, fn: (db: any, step: any) => Promise<void>) =>
      transaction(opts, async (db) => fn(db, (await db.query("SELECT * FROM workflow_instance_steps WHERE external_identifier = $1", [ext])).rows[0]));

    await check("once the earlier milestone is done, the waiting one opens and can be completed", async () => {
      await run("st-a1", (db, step) => actions.completeStep(db, opts, step, me));
      const p = (await pool.query("SELECT external_identifier, completion_status, dependency_cache FROM workflow_instance_processes WHERE workflow_id = 1 ORDER BY id")).rows;
      assert.equal(p[0].completion_status, 3);
      assert.equal(p[1].dependency_cache, 1);
      await run("st-a2", (db, step) => actions.completeStep(db, opts, step, me));
      assert.equal((await pool.query("SELECT completed FROM workflow_instance_steps WHERE external_identifier = 'st-a2'")).rows[0].completed, true);
    });

    await check("a stale 'up next' mark with nothing left to wait on does not block, and is corrected", async () => {
      await pool.query("UPDATE workflow_instance_processes SET dependency_cache = NULL WHERE external_identifier = 'pr-a3'");
      await run("st-a3", (db, step) => actions.completeStep(db, opts, step, me));
      assert.equal((await pool.query("SELECT dependency_cache FROM workflow_instance_processes WHERE external_identifier = 'pr-a3'")).rows[0].dependency_cache, 1);
    });

    await check("taking a completion back is not affected by the waiting rule", async () => {
      // Milestone 2 is reopened as waiting by hand (as if completed before the rule); its completed step stays and can be taken back.
      await pool.query("UPDATE workflow_instance_processes SET completion_status = 2 WHERE external_identifier = 'pr-a1'");
      await run("st-a2", (db, step) => actions.uncompleteStep(db, opts, step, me));
      assert.equal((await pool.query("SELECT completed FROM workflow_instance_steps WHERE external_identifier = 'st-a2'")).rows[0].completed, false);
      await assert.rejects(run("st-a2", (db, step) => actions.completeStep(db, opts, step, me)), /Finish "Find your partners" first/);
    });
  }

  await check("the connector uses the same rule", async () => {
    const tla = (await connectorUser(opts, (await user("u-tla")).id))!;
    const board = (await connectorUser(opts, (await user("u-board")).id))!;
    const staffMe = (await connectorUser(opts, (await user("u-staff")).id))!;
    assert.equal(staffMe.isStaff, true); assert.equal(tla.isStaff, false);
    await assert.rejects(getWorkflow(opts, tla, { workflow_id: "wf-b" }), /No checklist or startup journey/);
    await assert.rejects(getWorkflow(opts, board, { workflow_id: "wf-a" }), /No checklist or startup journey/);
    assert.equal((await getWorkflow(opts, staffMe, { workflow_id: "wf-b" })).id, "wf-b");
    assert.equal((await getWorkflow(opts, tla, { workflow_id: "wf-a" })).id, "wf-a");
    assert.deepEqual((await mySchools(opts, tla)).workflows.map((x: any) => x.id), ["wf-a"]);
    assert.deepEqual((await mySchools(opts, board)).workflows, []);
    const open = await openChecklistItems(opts, tla, {});
    assert.deepEqual(open.workflows.map((x: any) => x.id), ["wf-a"]);
  });

  await check("only an admin may move someone to an address on the staff list", async () => {
    const r = await call("PUT", "/v1/people/p-tla", "u-tla", { person: { email: "STAFF@example.org" } });
    assert.equal(r.status, 422);
    assert.match(r.body.errors[0], /only be set by an administrator/);
    assert.equal((await pool.query("SELECT email FROM people WHERE external_identifier = 'p-tla'")).rows[0].email, "tla@a.org");
  });

  await check("adding someone whose account was removed brings that account back", async () => {
    await pool.query(`INSERT INTO people (external_identifier, email, first_name, active) VALUES ('p-gone', 'old@gmail.test', 'Gone', false);
      INSERT INTO users (external_identifier, email, person_id, is_admin, deleted_at)
        SELECT 'u-gone', 'back@wf.test', id, false, now() FROM people WHERE external_identifier = 'p-gone'`);
    // What POST /v1/people does in its transaction (the response's serializer needs tables this seed lacks).
    await transaction(opts, async (db) => {
      const gone = await removedAccount(db, " Back@wf.test ");
      assert.ok(gone?.user && gone.person);
      await restoreAccount(db, opts, gone!, { first_name: "Back", last_name: "Again", email: "Back@wf.test", active: true });
    });
    const u = await user("u-gone");
    assert.equal(u.deleted_at, null);
    assert.equal(u.email, "back@wf.test");
    const p = (await pool.query("SELECT * FROM people WHERE id = $1", [u.person_id])).rows[0];
    assert.equal(p.external_identifier, "p-gone");
    assert.equal(p.email, "back@wf.test"); assert.equal(p.first_name, "Back"); assert.equal(p.active, true);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM users WHERE email = 'back@wf.test'")).rows[0].n, 1);
    // A live account still refuses the email.
    const again = await call("POST", "/v1/people", "u-admin", { person: { first_name: "X", last_name: "Y", email: "back@wf.test" } });
    assert.equal(again.status, 422);
    assert.match(again.body.errors.join(" "), /already been taken/);
    // Only an admin may add people.
    assert.equal((await call("POST", "/v1/people", "u-tla", { person: { first_name: "Z", last_name: "Z", email: "z@x.test" } })).status, 401);
  });
} finally {
  srv.close();
  await pool.end();
  await setup.query("DROP SCHEMA mwaccess CASCADE");
  await setup.end();
}
console.log(`\n${n} checks passed`);
