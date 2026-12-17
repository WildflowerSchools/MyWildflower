// MyWildflower: a school invite reaches Field Guide first (workflow/create.ts inviteSchool): schools created in
// MyWildflower are created in Field Guide too, and an invite links the school Field Guide already has.
// Needs a scratch database (never the app's); seeds its own small copy of the MyWildflower tables in a throwaway
// schema "mwinvite" and drops it at the end. Field Guide is a stand-in.
//   DATABASE_URL=... npx tsx server/platform/tests/invite-fieldguide.test.ts
import assert from "node:assert/strict";
import pg from "pg";
import { createPool } from "../../mywildflower/api/db";
import { transaction } from "../../mywildflower/api/records";
import { CreateError, inviteSchool } from "../../mywildflower/api/workflow/create";
import type { MwOptions } from "../../mywildflower/api/types";
import { FieldGuideError } from "../fieldguide";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

const url = process.env.DATABASE_URL!;
const setup = new pg.Pool({ connectionString: url });
const STAMPS = "created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()";
await setup.query(`DROP SCHEMA IF EXISTS mwinvite CASCADE; CREATE SCHEMA mwinvite; SET search_path = mwinvite;
  CREATE TABLE people (id serial PRIMARY KEY, external_identifier text, email text, first_name text, last_name text, active boolean DEFAULT true,
    fg_person_id uuid, deleted_at timestamp, ${STAMPS});
  CREATE UNIQUE INDEX people_fg_person_id ON people(fg_person_id) WHERE fg_person_id IS NOT NULL AND deleted_at IS NULL;
  CREATE TABLE users (id serial PRIMARY KEY, external_identifier text, email text, person_id int, is_admin boolean, jti text,
    encrypted_password text, authentication_token text, authentication_token_created_at timestamp, deleted_at timestamp, ${STAMPS});
  CREATE TABLE schools (id serial PRIMARY KEY, external_identifier text, name text, status text, affiliated boolean, workflow_id int,
    fg_school_id uuid, deleted_at timestamp, ${STAMPS});
  CREATE UNIQUE INDEX schools_fg_school_id ON schools(fg_school_id) WHERE fg_school_id IS NOT NULL AND deleted_at IS NULL;
  CREATE TABLE school_relationships (id serial PRIMARY KEY, external_identifier text, school_id int, person_id int, start_date date, end_date date,
    title text, name text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE tags (id serial PRIMARY KEY, name text, taggings_count int DEFAULT 0, ${STAMPS});
  CREATE TABLE taggings (id serial PRIMARY KEY, tag_id int, taggable_type text, taggable_id int, context text, tagger_id int, tagger_type text, ${STAMPS});
  CREATE TABLE addresses (id serial PRIMARY KEY, addressable_type text, addressable_id int, city text, state text, deleted_at timestamp);
  CREATE TABLE ssj_teams (id serial PRIMARY KEY, external_identifier text, workflow_id int, ops_guide_id int, regional_growth_lead_id int, temp_name text,
    deleted_at timestamp, ${STAMPS});
  CREATE TABLE ssj_team_members (id serial PRIMARY KEY, ssj_team_id int, person_id int, role text, status text, deleted_at timestamp, ${STAMPS});
  CREATE UNIQUE INDEX one_membership ON ssj_team_members(ssj_team_id, person_id);
  CREATE UNIQUE INDEX one_relationship ON school_relationships(school_id, person_id);
  ALTER TABLE people ADD COLUMN is_onboarded boolean;
  CREATE TABLE workflow_definition_workflows (id serial PRIMARY KEY, name text, description text, version text, recurring boolean, published_at timestamp,
    previous_version_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_selected_processes (id serial PRIMARY KEY, workflow_id int, process_id int, position int, state text, previous_version_id int,
    deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_processes (id serial PRIMARY KEY, title text, description text, position int, phase text, category text,
    previous_version_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_steps (id serial PRIMARY KEY, process_id int, title text, description text, kind text, position int, completion_type text,
    min_worktime int, max_worktime int, decision_question text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_dependencies (id serial PRIMARY KEY, workflow_id int, workable_type text, workable_id int, prerequisite_workable_type text,
    prerequisite_workable_id int, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_workflows (id serial PRIMARY KEY, external_identifier text, definition_id int, school_id int, current_phase text,
    visible boolean, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_processes (id serial PRIMARY KEY, external_identifier text, workflow_id int, definition_id int, title text, position int,
    steps_count int, completed_steps_count int DEFAULT 0, completion_status int DEFAULT 0, dependency_cache int, suggested_start_date date, due_date date,
    started_at timestamp, completed_at timestamp, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_dependencies (id serial PRIMARY KEY, definition_id int, workflow_id int, workable_type text, workable_id int,
    prerequisite_workable_type text, prerequisite_workable_id int, deleted_at timestamp, ${STAMPS});
  INSERT INTO people (external_identifier, email, first_name, last_name) VALUES
    ('p-og', 'og@wf.org', 'Gail', 'Guide'), ('p-rgl', 'rgl@wf.org', 'Rae', 'Growth'), ('p-known', 'known@a.org', 'Kim', 'Known');
  INSERT INTO users (external_identifier, email, person_id) SELECT 'u-' || substr(external_identifier, 3), email, id FROM people WHERE id <= 2;
  INSERT INTO workflow_definition_workflows (name, recurring, published_at) VALUES ('Startup journey', false, now());`);

const pool = createPool(url, "mwinvite");
const calls: Array<{ method: string; path: string; opts: any }> = [];
let answer: (body: any) => any = () => { throw new Error("no answer set"); };
const opts = {
  pool, frontendUrl: "https://mw.example", schoolYear: { start: 2026, end: 2027 },
  fieldGuide: async (method: string, path: string, o: any) => { calls.push({ method, path, opts: o }); return answer(o?.body); },
} as unknown as MwOptions;

const FG_SCHOOL = "11111111-1111-4111-8111-111111111111";
const FG_NIA = "22222222-2222-4222-8222-222222222222";
const FG_KIM = "33333333-3333-4333-8333-333333333333";
const params = (extra: Record<string, unknown> = {}) => ({
  ops_guide_id: "p-og", rgl_id: "p-rgl", workflow_id: 1,
  etl_people_params: [{ email: "Nia.New@a.org", first_name: "Nia", last_name: "New" }, { email: "known@a.org" }], ...extra,
});
const fgAnswer = (body: any) => ({
  school: { id: FG_SCHOOL, name: "Nia New & Kim Known's Emerging School", status: "emerging", stage: "visioning" }, created: true, how: "created",
  founders: body.founders.map((f: any) => ({ email: f.email, personId: f.email === "nia.new@a.org" ? FG_NIA : FG_KIM, created: f.email === "nia.new@a.org" })),
  supports: [],
});
const rows = async (sql: string, args: unknown[] = []) => {
  const c = await setup.connect();
  try { await c.query("SET search_path = mwinvite"); return (await c.query(sql, args as any[])).rows; } finally { c.release(); }
};

try {
  await check("the preview sends nothing to Field Guide", async () => {
    calls.length = 0;
    const rollback = new Error("rollback");
    await transaction(opts, async (db) => {
      const inv = await inviteSchool(db, opts, params(), { preview: true });
      assert.equal(inv.fieldGuide, null);
      throw rollback;
    }).catch((e) => { if (e !== rollback) throw e; });
    assert.equal(calls.length, 0);
  });

  await check("asks Field Guide first, as the inviting admin, and links the school and founders", async () => {
    calls.length = 0;
    answer = fgAnswer;
    const inv = await transaction(opts, (db) => inviteSchool(db, opts, params(), { actingFor: "admin@wf.org" }));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].path, "/schools/for-invite");
    assert.equal(calls[0].opts.actingFor, "admin@wf.org");
    assert.deepEqual(calls[0].opts.body, {
      founders: [{ firstName: "Nia", lastName: "New", email: "nia.new@a.org" }, { firstName: "known", lastName: "", email: "known@a.org" }],
      opsGuideEmail: "og@wf.org", growthLeadEmail: "rgl@wf.org",
    });
    assert.equal(inv.school.fg_school_id, FG_SCHOOL);
    assert.equal(inv.school.name, "Nia New & Kim Known's Emerging School");
    assert.equal(inv.fieldGuide?.school.id, FG_SCHOOL);
    const people = await rows("SELECT lower(email) AS email, fg_person_id FROM people WHERE email ILIKE ANY($1) ORDER BY 1", [["nia.new@a.org", "known@a.org"]]);
    assert.deepEqual(people, [{ email: "known@a.org", fg_person_id: FG_KIM }, { email: "nia.new@a.org", fg_person_id: FG_NIA }]);
  });

  await check("refuses a second school for a Field Guide school MyWildflower already has", async () => {
    await assert.rejects(transaction(opts, (db) => inviteSchool(db, opts, params(), { actingFor: "admin@wf.org" })),
      (e: any) => e instanceof CreateError && /already has this Field Guide school/.test(e.message));
  });

  await check("names the schools when the founders lead more than one, and passes the one chosen", async () => {
    answer = () => { throw new FieldGuideError(409, "school_ambiguous", "more than one", { schools: [{ id: "a", name: "One", status: "open" }, { id: "b", name: "Two", status: "emerging" }] }); };
    const before = (await rows("SELECT count(*)::int AS n FROM schools"))[0].n;
    await assert.rejects(transaction(opts, (db) => inviteSchool(db, opts, params({ etl_people_params: [{ email: "amy@a.org" }] }))),
      (e: any) => e instanceof CreateError && /One, open: a; Two, emerging: b/.test(e.message) && /fg_school_id/.test(e.message));
    assert.equal((await rows("SELECT count(*)::int AS n FROM schools"))[0].n, before);
    calls.length = 0;
    const chosen = "44444444-4444-4444-8444-444444444444";
    answer = (body) => ({ ...fgAnswer({ founders: [] }), school: { id: chosen, name: "Two", status: "emerging", stage: "planning" }, created: false, how: "chosen",
      founders: body.founders.map((f: any) => ({ email: f.email, personId: "55555555-5555-4555-8555-555555555555", created: false })) });
    const inv = await transaction(opts, (db) => inviteSchool(db, opts, params({ etl_people_params: [{ email: "amy@a.org" }], fg_school_id: chosen })));
    assert.equal(calls[0].opts.body.schoolId, chosen);
    assert.equal(inv.school.fg_school_id, chosen);
    assert.equal(inv.school.name, "Two");
  });

  await check("a Field Guide failure changes nothing here", async () => {
    answer = () => { throw new FieldGuideError(0, "unreachable", "Field Guide could not be reached (timed out)."); };
    const before = (await rows("SELECT count(*)::int AS n FROM schools"))[0].n;
    await assert.rejects(transaction(opts, (db) => inviteSchool(db, opts, params({ etl_people_params: [{ email: "zed@a.org" }] }))),
      (e: any) => e instanceof CreateError && /Field Guide couldn't record this school/.test(e.message));
    assert.equal((await rows("SELECT count(*)::int AS n FROM schools"))[0].n, before);
    assert.equal((await rows("SELECT count(*)::int AS n FROM people WHERE email = 'zed@a.org'"))[0].n, 0);
  });

  await check("without a Field Guide connection the invite stays here, as before", async () => {
    answer = () => { throw new FieldGuideError(503, "not_configured", "MyWildflower isn't connected to Field Guide yet."); };
    const inv = await transaction(opts, (db) => inviteSchool(db, opts, params({ etl_people_params: [{ email: "solo@a.org", first_name: "Solo" }] })));
    assert.equal(inv.fieldGuide, null);
    assert.equal(inv.school.fg_school_id ?? null, null);
    assert.equal(inv.school.name, "Solo-school");
  });

  await check("leaves a founder's Field Guide link alone when another person here already has it", async () => {
    const taken = "66666666-6666-4666-8666-666666666666";
    await rows("INSERT INTO people (external_identifier, email, first_name, fg_person_id) VALUES ('p-dupe', 'other@a.org', 'Other', $1)", [taken]);
    answer = (body) => ({ ...fgAnswer(body), school: { id: "77777777-7777-4777-8777-777777777777", name: "Dupe School", status: "emerging", stage: "visioning" },
      founders: body.founders.map((f: any) => ({ email: f.email, personId: taken, created: false })) });
    await transaction(opts, (db) => inviteSchool(db, opts, params({ etl_people_params: [{ email: "dupe@a.org", first_name: "Dupe" }] })));
    assert.equal((await rows("SELECT fg_person_id FROM people WHERE email = 'dupe@a.org'"))[0].fg_person_id, null);
  });

  await check("one person can be both the guide and the regional lead", async () => {
    answer = () => { throw new FieldGuideError(503, "not_configured", "MyWildflower isn't connected to Field Guide yet."); };
    const inv = await transaction(opts, (db) => inviteSchool(db, opts, params({ rgl_id: "p-og", etl_people_params: [{ email: "both@a.org", first_name: "Both" }] })));
    const srs = await rows(`SELECT sr.id, sr.start_date, array_agg(lower(t.name) ORDER BY lower(t.name)) AS roles FROM school_relationships sr
      JOIN people p ON p.id = sr.person_id JOIN taggings g ON g.taggable_type = 'SchoolRelationship' AND g.taggable_id = sr.id JOIN tags t ON t.id = g.tag_id
      WHERE sr.school_id = $1 AND p.email = 'og@wf.org' GROUP BY sr.id`, [inv.school.id]);
    assert.equal(srs.length, 1);
    assert.equal(srs[0].roles.length, 2);
    assert.ok(srs[0].start_date);
    const team = await rows(`SELECT m.role FROM ssj_team_members m JOIN ssj_teams t ON t.id = m.ssj_team_id JOIN people p ON p.id = m.person_id
      WHERE t.workflow_id = (SELECT id FROM workflow_instance_workflows WHERE school_id = $1) AND p.email = 'og@wf.org'`, [inv.school.id]);
    assert.deepEqual(team.map((m: any) => m.role), ["ops_guide"]);
  });

  await check("a founder who already finished onboarding starts today; a new one waits until they do", async () => {
    await rows("INSERT INTO people (external_identifier, email, first_name, is_onboarded) VALUES ('p-vet', 'vet@a.org', 'Vet', true)");
    const inv = await transaction(opts, (db) => inviteSchool(db, opts, params({ etl_people_params: [{ email: "vet@a.org" }, { email: "fresh@a.org", first_name: "Fresh" }] })));
    const started = await rows(`SELECT p.email, sr.start_date IS NOT NULL AS started FROM school_relationships sr JOIN people p ON p.id = sr.person_id
      WHERE sr.school_id = $1 AND p.email IN ('vet@a.org', 'fresh@a.org') ORDER BY p.email`, [inv.school.id]);
    assert.deepEqual(started, [{ email: "fresh@a.org", started: false }, { email: "vet@a.org", started: true }]);
  });

  console.log(`${n} checks passed`);
} finally {
  await pool.end?.();
  await setup.query("DROP SCHEMA IF EXISTS mwinvite CASCADE");
  await setup.end();
}
