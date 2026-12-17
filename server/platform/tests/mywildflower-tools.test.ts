// MyWildflower's Claude connector tools that change things (server/mywildflower/host.ts, api/connector-actions.ts):
// steps, next steps, the person's own profile and qualifications, the school's profile and team, app feedback and the
// Library tools the connector exposes. Called through a real MCP client against the connector, as Claude would.
// Needs a scratch database (never the app's): it applies the platform SQL, adds a minimal public.users table if there
// is none, and seeds its own small copy of the MyWildflower tables in a throwaway schema "mwtools" (dropped at the end).
// Field Guide is a stand-in; nothing reaches the network. Mail is captured, never sent.
// Also: the administrator tools, the Library's staff tools, the two-step preview and send for anything that emails
// people (board invitations, the letter of intent), the board decisions no tool can make, school facts, the staffing
// check, state rules, providers, starting a board, and the stage requests a finished milestone sends to Field Guide.
//   DATABASE_URL=... npx tsx server/platform/tests/mywildflower-tools.test.ts
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pg from "pg";
import { asSystem, migratePlatform } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import { registerConnectorModule } from "../index";
import { buildServer } from "../mcp/tools";
import { feedbackConnectorModule } from "../feedback/tools";
import { createPool } from "../../mywildflower/api/db";
import { waitingOn } from "../../mywildflower/api/workflow/actions";
import type { MwOptions } from "../../mywildflower/api/types";
import { registerConnectorTools } from "../../mywildflower/host";
import { LIBRARY_TOOLS } from "../../wisdom/mount";
import { registerWisdomTools } from "../../wisdom/api/mcp/tools";
import { LIBRARY_STAFF_TOOLS, registerLibraryConnector } from "../../wisdom/mount";
import { setMailer, type Mail } from "../mail";
import { boardConnectorModule } from "../board/tools";
import * as boardSvc from "../board/service";
import { sendInvite } from "../board/signin";
import * as facilitiesSvc from "../facilities/service";
import * as deal from "../facilities/deal";
import { previewThenSend } from "../confirm";
import { sendStagePending } from "../journey/stage";
import { resetProviders } from "../providers/service";

let n = 0; const check = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { n++; console.log("ok", name); });

const url = process.env.DATABASE_URL!;
const setup = new pg.Pool({ connectionString: url });
await setup.query(`CREATE TABLE IF NOT EXISTS public.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE)`);
await setup.query(`INSERT INTO public.users (email) VALUES ('tla@a.org'), ('tlb@b.org'), ('out@x.org'), ('og@wf.org') ON CONFLICT (email) DO NOTHING`);
await migratePlatform();

const STAMPS = "created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()";
await setup.query(`DROP SCHEMA IF EXISTS mwtools CASCADE; CREATE SCHEMA mwtools; SET search_path = mwtools;
  CREATE TABLE people (id serial PRIMARY KEY, external_identifier text, email text, first_name text, last_name text, phone text, pronouns text,
    about text, active boolean DEFAULT true, is_onboarded boolean, fg_person_id uuid, deleted_at timestamp, ${STAMPS});
  CREATE TABLE users (id serial PRIMARY KEY, external_identifier text, email text, person_id int, is_admin boolean, jti text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE schools (id serial PRIMARY KEY, external_identifier text, name text, status text, workflow_id int, about text, about_es text, website text,
    phone text, email text, facebook text, instagram text, expected_start_date date, opened_on date, max_enrollment int, num_classrooms int,
    fg_school_id uuid, directory_visible boolean DEFAULT true, deleted_at timestamp, ${STAMPS});
  CREATE TABLE school_relationships (id serial PRIMARY KEY, external_identifier text, school_id int, person_id int, start_date date, end_date date, title text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE tags (id serial PRIMARY KEY, name text, taggings_count int, ${STAMPS});
  CREATE TABLE taggings (id serial PRIMARY KEY, tag_id int, taggable_type text, taggable_id int, context text, ${STAMPS});
  CREATE TABLE addresses (id serial PRIMARY KEY, external_identifier text, addressable_type text, addressable_id int, city text, state text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE active_storage_attachments (id serial PRIMARY KEY, name text, record_type text, record_id int, blob_id int, created_at timestamp);
  CREATE TABLE ssj_teams (id serial PRIMARY KEY, external_identifier text, workflow_id int, ops_guide_id int, regional_growth_lead_id int, temp_name text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE ssj_team_members (id serial PRIMARY KEY, ssj_team_id int, person_id int, role text, status text, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_definition_workflows (id serial PRIMARY KEY, name text, description text, version text, recurring boolean, ${STAMPS});
  CREATE TABLE workflow_instance_workflows (id serial PRIMARY KEY, external_identifier text, definition_id int, school_id int, current_phase text, visible boolean, deleted_at timestamp, ${STAMPS});
  CREATE TABLE workflow_instance_processes (id serial PRIMARY KEY, external_identifier text, workflow_id int, definition_id int, title text, position int,
    steps_count int, completed_steps_count int DEFAULT 0, completion_status int DEFAULT 0, dependency_cache int, suggested_start_date date, due_date date,
    started_at timestamp, completed_at timestamp, deleted_at timestamp, ${STAMPS});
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

  INSERT INTO people (external_identifier, email, first_name) VALUES
    ('p-tla','tla@a.org','TlA'), ('p-etla','etla@a.org','EtlA'), ('p-og','og@wf.org','Guide'), ('p-tlb','tlb@b.org','TlB'), ('p-out','out@x.org','Outsider');
  INSERT INTO users (external_identifier, email, person_id, is_admin) SELECT 'u-' || substr(external_identifier, 3), email, id, false FROM people;
  INSERT INTO workflow_definition_workflows (name, recurring) VALUES ('Startup journey', false), ('Open school checklist', true);
  INSERT INTO workflow_instance_workflows (external_identifier, definition_id, school_id, current_phase) VALUES ('wf-a', 1, 1, 'visioning'), ('wf-b', 2, 2, null);
  INSERT INTO schools (external_identifier, name, status, fg_school_id) VALUES
    ('sch-a', 'School A', 'Emerging', '11111111-1111-1111-1111-111111111111'), ('sch-b', 'School B', 'Open', '22222222-2222-2222-2222-222222222222');
  UPDATE users SET is_admin = true WHERE email = 'og@wf.org';
  INSERT INTO addresses (addressable_type, addressable_id, state) VALUES ('School', 1, 'MN');
  INSERT INTO ssj_teams (external_identifier, workflow_id, ops_guide_id) VALUES ('team-a', 1, 3);
  INSERT INTO ssj_team_members (ssj_team_id, person_id, role, status) VALUES (1, 2, 'partner', 'active');
  INSERT INTO tags (name) VALUES ('Teacher Leader'), ('Emerging Teacher Leader'), ('visioning');
  INSERT INTO school_relationships (external_identifier, school_id, person_id) VALUES ('sr-tla', 1, 1), ('sr-tlb', 2, 4);
  INSERT INTO taggings (tag_id, taggable_type, taggable_id, context) VALUES (1, 'SchoolRelationship', 1, 'roles'), (1, 'SchoolRelationship', 2, 'roles'),
    (3, 'Workflow::Instance::Process', 1, 'phase'), (3, 'Workflow::Instance::Process', 2, 'phase'), (3, 'Workflow::Instance::Process', 3, 'phase');
  -- Workflow A: milestone 1 is ready, 2 waits on 1, 3 waits on 1 (its mark never updated). Workflow B (school B): one milestone.
  INSERT INTO workflow_instance_processes (external_identifier, workflow_id, title, position, steps_count, dependency_cache, due_date) VALUES
    ('pr-a1', 1, 'Find your partners', 1, 1, 1, null), ('pr-a2', 1, 'Choose a name', 2, 2, null, null), ('pr-a3', 1, 'Write a budget', 3, 1, null, null),
    ('pr-b1', 2, 'File the annual report', 1, 1, 1, '2027-03-31');
  INSERT INTO workflow_instance_dependencies (workflow_id, workable_type, workable_id, prerequisite_workable_type, prerequisite_workable_id) VALUES
    (1, 'Workflow::Instance::Process', 2, 'Workflow::Instance::Process', 1), (1, 'Workflow::Instance::Process', 3, 'Workflow::Instance::Process', 1);
  INSERT INTO workflow_definition_steps (process_id, title, kind, position, completion_type, decision_question) VALUES (null, 'Decide', 'decision', 2000, 'one_per_group', 'Which name?');
  INSERT INTO workflow_decision_options (external_identifier, decision_id, description) VALUES ('opt-1', 1, 'Sunflower'), ('opt-2', 1, 'Marigold');
  INSERT INTO workflow_instance_steps (external_identifier, process_id, definition_id, title, kind, position, completion_type) VALUES
    ('st-a1', 1, null, 'Meet', null, 1000, 'one_per_group'), ('st-a2', 2, null, 'List names', null, 1000, 'one_per_group'),
    ('st-a2d', 2, 1, null, null, null, null), ('st-a3', 3, null, 'Draft', null, 1000, 'one_per_group'), ('st-b1', 4, null, 'File it', null, 1000, 'one_per_group');
  -- A step's own document, and one the decision step inherits from its definition.
  INSERT INTO documents (documentable_type, documentable_id, title, link) VALUES
    ('Workflow::Instance::Step', 1, 'Partner guide', 'https://docs.google.com/document/d/partnerguide123/edit'),
    ('Workflow::Definition::Step', 1, 'Naming guide', 'https://connected.wildflowerschools.org/posts/42');`);

const pool = createPool(url, "mwtools");
const edited: unknown[] = [];
const opts = {
  pool, jwtSecret: "x", frontendUrl: "https://mw.test", apiUrl: "https://mw.test/mw", sendMail: async () => {},
  isStaff: async () => false, protectedEmailDomains: ["wildflowerschools.org"],
  onDirectoryEdited: async (o: unknown) => { edited.push(o); },
} as unknown as MwOptions;

// Field Guide stand-in: each person's record is theirs only (403 not_own_record otherwise), as Field Guide answers.
process.env.FIELD_GUIDE_API_URL = "https://fieldguide.test";
process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "test-token";
const FG_PEOPLE: Record<string, string> = { "tla@a.org": "aaaaaaaa-0000-0000-0000-00000000000a", "tlb@b.org": "bbbbbbbb-0000-0000-0000-00000000000b" };
const fgCalls: { method: string; path: string; actingFor: string | null; body: any; key: string | null }[] = [];
const quals = new Map<string, any[]>();
const team = new Map<string, any[]>([["11111111-1111-1111-1111-111111111111", [{ roleId: "cccccccc-0000-0000-0000-00000000000c", name: "Ana", role: "Classroom Staff", current: true }]]]);
let stageDown = false;
const stageKeys = new Set<string>();
const PROVIDER = {
  id: "00000001-0000-4000-8000-000000000000", kind: "organization", personId: null, name: "Example Payroll Co", organizationName: "Example Payroll Co", personName: null,
  pronouns: null, headline: "Payroll for small schools", about: null, livedExperience: null, howToEngage: null, website: null, contactEmail: null, contactPhone: null,
  basedIn: null, servesStates: [], delivery: null, languages: [], rates: null, wildflowerDiscount: null, networkPartner: false, links: [], infoAsOf: "2026-04-01",
  lastCheckedOn: null, source: null, archived: false, changedAt: "2026-12-14T00:00:00Z",
  services: [{ id: "payroll-true", service: "payroll", label: "Payroll", detail: null, startedOn: null, endedOn: null, note: null, current: true }],
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
setFieldGuideFetch((async (input: string, init: RequestInit) => {
  const u = new URL(input);
  const path = u.pathname.replace("/api/integrations/mywildflower/v1", "");
  const h = new Headers(init.headers);
  const body = init.body ? JSON.parse(String(init.body)) : null;
  const actingFor = h.get("x-acting-for");
  fgCalls.push({ method: init.method ?? "GET", path, actingFor, body, key: h.get("idempotency-key") });
  if (path === "/people/lookup") { const id = FG_PEOPLE[body.email]; return id ? json(200, { id }) : json(404, { code: "person_not_found" }); }
  const q = path.match(/^\/people\/([^/]+)\/qualifications(?:\/([^/]+))?(\/archive)?$/);
  if (q) {
    const [, pid, qid, archive] = q;
    const owner = Object.entries(FG_PEOPLE).find(([, id]) => id === pid)?.[0];
    if (init.method !== "GET" && owner !== actingFor) return json(403, { code: "not_own_record", error: "not your record" });
    const list = quals.get(pid) ?? [];
    if (init.method === "GET") return json(200, { personId: pid, montessori: [], qualifications: list.filter((x) => !x.archived) });
    if (init.method === "POST" && !qid) {
      const same = list.find((x) => x.requestKey === body.requestKey);
      if (same) return json(200, { ...same, created: false });
      const row = { id: `q${list.length + 1}`, ...body, updatedAt: "2026-12-15T10:00:00Z" };
      quals.set(pid, [...list, row]);
      return json(201, { ...row, created: true });
    }
    const row = list.find((x) => x.id === qid);
    if (!row) return json(404, { code: "not_found" });
    if (archive) { row.archived = true; return json(200, row); }
    if (body.expectedUpdatedAt !== row.updatedAt) return json(409, { code: "changed_meanwhile", error: "changed" });
    Object.assign(row, body, { updatedAt: "2026-12-15T11:00:00Z" });
    return json(200, row);
  }
  const t = path.match(/^\/schools\/([^/]+)\/team$/);
  if (t) {
    if (t[1] === "11111111-1111-1111-1111-111111111111" && actingFor !== "tla@a.org") return json(403, { code: "not_at_school" });
    if (init.method === "GET") return json(200, { team: team.get(t[1]) ?? [] });
    if (String(body.role).toLowerCase().includes("teacher leader")) return json(403, { code: "teacher_leader_role" });
    const row = { roleId: "dddddddd-0000-0000-0000-00000000000d", name: body.person?.firstName ?? "?", role: body.role, current: true, added: true };
    team.set(t[1], [...(team.get(t[1]) ?? []), row]);
    return json(200, row);
  }
  const r = path.match(/^\/school-roles\/([^/]+)$/);
  if (r) return json(200, { roleId: r[1], ...body });
  // School facts, staff and the stage gate: only school A's teacher leader, as Field Guide answers.
  const f = path.match(/^\/schools\/([^/]+)\/(facts|facts\/settle|staff|stage)$/);
  if (f) {
    if (f[1] !== "11111111-1111-1111-1111-111111111111" || actingFor !== "tla@a.org") return json(403, { code: "not_at_school" });
    if (f[2] === "facts") return json(200, init.method === "GET" ? { facts: { capacity: { inForce: { value: 20 } }, kind: { inForce: null } } } : { changed: Object.keys(body.facts) });
    if (f[2] === "facts/settle") return json(200, { settled: body.keys, unchanged: [] });
    if (f[2] === "staff") return json(200, { staff: [{ personId: "aaaaaaaa-0000-0000-0000-00000000000a", name: "TlA" }] });
    if (stageDown) return new Response("busy", { status: 503 });
    const first = !stageKeys.has(body.requestKey);
    stageKeys.add(body.requestKey);
    return json(200, body.stage === "startup" ? { moved: false, stage: "visioning", reason: "missing_facts", missing: ["planningAdviceCompletedOn"] } : { moved: first, stage: body.stage });
  }
  if (path === "/staffing-rules/MN") return json(200, { state: "MN", entry: { ratios: [{ ages: "33 months to 6 years", ratio: "1:10" }] } });
  if (path === "/staffing-check") return json(200, { results: body.staff.map((x: any) => ({ personId: x.personId, role: x.role, qualifies: true })) });
  if (path.startsWith("/state-policy/")) return json(200, { entries: [{ data: { Sources: "MN Rule 9503" }, updatedAt: "2026-11-01" }] });
  if (path === "/providers") return json(200, { providers: [PROVIDER], next: null });
  return json(404, { code: "no_route" });
}) as any);

// The connector, as Claude reaches it: the mywildflower and feedback modules, one MCP client per person.
await registerConnectorTools(opts);
registerConnectorModule(feedbackConnectorModule);
registerConnectorModule(boardConnectorModule);
const mail: Mail[] = [];
setMailer(async (m) => { mail.push(m); });
process.env.APP_BASE_URL = "https://mw.test";
process.env.FACILITIES_SUPPORT_EMAIL = "facilities@wf.test";
const U = await asSystem((q) => q<{ id: string; email: string }>("SELECT id, email FROM public.users WHERE email = ANY($1)", [["tla@a.org", "tlb@b.org", "out@x.org", "og@wf.org"]]));
const uid = (email: string) => U.find((u) => u.email === email)!.id;
const mwUser = async (email: string) => (await pool.query("SELECT id FROM users WHERE email = $1", [email])).rows[0].id as number;
await asSystem(async (q) => {
  await q("DELETE FROM platform_identities WHERE provider = 'email' AND email = ANY($1)", [["tla@a.org", "tlb@b.org", "out@x.org", "og@wf.org"]]);
  for (const email of ["tla@a.org", "tlb@b.org", "out@x.org", "og@wf.org"]) {
    await q("INSERT INTO platform_identities (provider, subject, user_id, email, email_verified) VALUES ('email', $1, $2, $3, true)", [String(await mwUser(email)), uid(email), email]);
  }
});
const mwUserTla = await mwUser("tla@a.org");
await asSystem((q) => q("DELETE FROM board_boards WHERE fg_school_id = '11111111-1111-1111-1111-111111111111'"));
const clients = new Map<string, Client>();
async function as(email: string) {
  if (clients.has(email)) return clients.get(email)!;
  const server = buildServer({ id: uid(email), email, isStaff: false }, "https://mw.test");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const c = new Client({ name: "test", version: "1" });
  await c.connect(b);
  clients.set(email, c);
  return c;
}
const call = async (email: string, name: string, args: Record<string, unknown> = {}) => {
  const r: any = await (await as(email)).callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  let body: any = null; try { body = JSON.parse(text); } catch { /* plain text */ }
  return { error: r.isError === true, text, body };
};
const ok = async (email: string, name: string, args: Record<string, unknown> = {}) => {
  const r = await call(email, name, args);
  assert.equal(r.error, false, `${name} as ${email}: ${r.text}`);
  return r.body;
};
const refused = async (email: string, name: string, args: Record<string, unknown>, re: RegExp) => {
  const r = await call(email, name, args);
  assert.equal(r.error, true, `${name} as ${email} should be refused: ${r.text}`);
  assert.match(r.text, re);
  return r.text;
};
const NOT_YOURS = /only do this for a school you act for/;
const stepRow = async (ext: string) => (await pool.query("SELECT * FROM workflow_instance_steps WHERE external_identifier = $1", [ext])).rows[0];

try {
  await check("write tools are listed with non-destructive annotations, and the instructions carry the rules", async () => {
    const c = await as("tla@a.org");
    const tools = (await c.listTools()).tools;
    const writes = ["mywildflower_complete_step", "mywildflower_reopen_step", "mywildflower_choose_option", "mywildflower_assign_step", "mywildflower_unassign_step",
      "mywildflower_add_step", "mywildflower_update_my_profile", "mywildflower_update_my_demographics", "mywildflower_add_my_qualification",
      "mywildflower_update_my_qualification", "mywildflower_archive_my_qualification", "mywildflower_update_school_profile", "mywildflower_add_school_staff",
      "mywildflower_change_school_staff", "feedback_send"];
    for (const name of writes) {
      const t = tools.find((x) => x.name === name);
      assert.ok(t, name);
      assert.equal(t!.annotations?.readOnlyHint, false, name);
      assert.equal(t!.annotations?.destructiveHint, false, name);
    }
    for (const name of ["mywildflower_next_steps", "mywildflower_app_help", "mywildflower_list_my_qualifications", "mywildflower_get_school_team", "mywildflower_get_my_demographics"]) {
      assert.equal(tools.find((x) => x.name === name)?.annotations?.readOnlyHint, true, name);
    }
    const text = c.getInstructions() ?? "";
    assert.match(text, /get a clear yes before calling/);
    assert.match(text, /Never mark a step done/);
    assert.match(text, /Help router/);
  });

  await check("next steps lists only milestones nothing waits on, with what they unlock and their documents", async () => {
    const r = await ok("tla@a.org", "mywildflower_next_steps");
    assert.deepEqual(r.next.map((x: any) => x.milestone.id), ["pr-a1"]);
    assert.deepEqual(r.next[0].unlocks, ["Choose a name", "Write a budget"]);
    assert.equal(r.next[0].openSteps[0].id, "st-a1");
    assert.equal(r.next[0].openSteps[0].documents[0].title, "Partner guide");
    assert.equal(r.next[0].link, "https://mw.test/school/sch-a/ssj/wf-a/visioning/pr-a1");
    assert.equal(r.waitingNotShown, 2);
  });

  await check("a step on a waiting milestone is refused, naming what it waits on, and nothing changes", async () => {
    const t = await refused("tla@a.org", "mywildflower_complete_step", { step_id: "st-a2" }, /waits on earlier milestones that are not finished yet: Find your partners/);
    assert.match(t, /nothing was changed/i);
    assert.equal((await stepRow("st-a2")).completed, false);
    await refused("tla@a.org", "mywildflower_choose_option", { step_id: "st-a2d", option_id: "opt-1" }, /Find your partners/);
  });

  await check("another school's steps are refused for every step tool", async () => {
    await refused("tla@a.org", "mywildflower_complete_step", { step_id: "st-b1" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_reopen_step", { step_id: "st-b1" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_assign_step", { step_id: "st-b1" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_unassign_step", { step_id: "st-b1", person_id: "p-tlb" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_add_step", { milestone_id: "pr-b1", title: "Mine" }, NOT_YOURS);
    await refused("out@x.org", "mywildflower_complete_step", { step_id: "st-a1" }, NOT_YOURS);
    assert.equal((await stepRow("st-b1")).completed, false);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM workflow_instance_steps WHERE process_id = 4")).rows[0].n, 1);
  });

  await check("assigning: someone from the school yes, someone from another school no; taking off", async () => {
    await refused("tla@a.org", "mywildflower_assign_step", { step_id: "st-a1", person_id: "p-tlb" }, /cannot be assigned/);
    const r = await ok("tla@a.org", "mywildflower_assign_step", { step_id: "st-a1", person_id: "p-etla" });
    assert.ok(r.step.assignees.some((a: any) => a.id === "p-etla"));
    assert.match(r.step.link, /^https:\/\/mw\.test\/school\/sch-a\/ssj\/wf-a\/visioning\/pr-a1$/);
    const again = await ok("tla@a.org", "mywildflower_unassign_step", { step_id: "st-a1", person_id: "p-etla" });
    assert.ok(!again.step.assignees.some((a: any) => a.id === "p-etla"));
    // The step's "assigned" mark follows the people on it.
    assert.equal((await stepRow("st-a1")).assigned, false, "nobody is left on the step");
    await ok("tla@a.org", "mywildflower_assign_step", { step_id: "st-a1", person_id: "p-etla" });
    await ok("tla@a.org", "mywildflower_assign_step", { step_id: "st-a1", person_id: "p-tla" });
    await ok("tla@a.org", "mywildflower_unassign_step", { step_id: "st-a1", person_id: "p-etla" });
    assert.equal((await stepRow("st-a1")).assigned, true, "someone is still on the step");
    await ok("tla@a.org", "mywildflower_unassign_step", { step_id: "st-a1", person_id: "p-tla" });
    assert.equal((await stepRow("st-a1")).assigned, false);
    assert.equal((await pool.query("SELECT completion_status FROM workflow_instance_processes WHERE id = 1")).rows[0].completion_status, 0, "not started again once nobody has it");
  });

  await check("completing an own ready step works, answers the step and its page, and a retry changes nothing", async () => {
    const r = await ok("tla@a.org", "mywildflower_complete_step", { step_id: "st-a1" });
    assert.equal(r.changed, true);
    assert.equal(r.step.done, true);
    assert.equal(r.step.milestone.status, "done");
    const finishedAt = (await pool.query("SELECT completed_at FROM workflow_instance_processes WHERE id = 1")).rows[0].completed_at;
    const again = await ok("tla@a.org", "mywildflower_complete_step", { step_id: "st-a1" });
    assert.equal(again.changed, false);
    assert.deepEqual((await pool.query("SELECT completed_at FROM workflow_instance_processes WHERE id = 1")).rows[0].completed_at, finishedAt);
  });

  await check("school B's teacher leader completes their own step", async () => {
    const r = await ok("tlb@b.org", "mywildflower_complete_step", { step_id: "st-b1" });
    assert.equal(r.step.done, true);
    assert.match(r.step.link, /\/school\/sch-b\/open-school\/wf-b\/checklist\/2027\/3\/pr-b1$/);
    // the milestone is finished, so taking it back is refused
    await refused("tlb@b.org", "mywildflower_reopen_step", { step_id: "st-b1" }, /refused this: Process was completed/);
  });

  await check("next steps never lists a step the server would refuse", async () => {
    const r = await ok("tla@a.org", "mywildflower_next_steps", { limit: 15 });
    assert.deepEqual(r.next.map((x: any) => x.milestone.id).sort(), ["pr-a2", "pr-a3"]);
    // the decision step shows the document it inherits from its definition, and its options
    const decision = r.next.find((x: any) => x.milestone.id === "pr-a2").openSteps.find((s: any) => s.decision);
    assert.equal(decision.documents[0].title, "Naming guide");
    assert.deepEqual(decision.options.map((o: any) => o.id), ["opt-1", "opt-2"]);
    for (const m of r.next) {
      const [p] = (await pool.query("SELECT id FROM workflow_instance_processes WHERE external_identifier = $1", [m.milestone.id])).rows;
      assert.deepEqual(await waitingOn(pool, p.id), []);
    }
    // And every one of them can actually be completed.
    for (const m of r.next) for (const s of m.openSteps.filter((x: any) => !x.decision)) await ok("tla@a.org", "mywildflower_complete_step", { step_id: s.id });
  });

  await check("a decision: choosing works, the same choice again changes nothing, a different one is refused", async () => {
    const r = await ok("tla@a.org", "mywildflower_choose_option", { step_id: "st-a2d", option_id: "opt-2" });
    assert.equal(r.step.decided, "Marigold");
    assert.equal((await ok("tla@a.org", "mywildflower_choose_option", { step_id: "st-a2d", option_id: "opt-2" })).changed, false);
    await refused("tla@a.org", "mywildflower_choose_option", { step_id: "st-a2d", option_id: "opt-1" }, /already been made/);
  });

  await check("adding the team's own step, once even when retried", async () => {
    const first = await ok("tla@a.org", "mywildflower_add_step", { milestone_id: "pr-a3", title: "Ask the bank" });
    assert.equal(first.added, true);
    assert.equal(first.step.teamsOwnStep, true);
    const again = await ok("tla@a.org", "mywildflower_add_step", { milestone_id: "pr-a3", title: "ask the bank " });
    assert.equal(again.added, false);
    assert.equal((await pool.query("SELECT steps_count FROM workflow_instance_processes WHERE id = 3")).rows[0].steps_count, 2);
  });

  await check("my profile: own record changes and goes on to Field Guide's hook; protected addresses are refused", async () => {
    const r = await ok("tla@a.org", "mywildflower_update_my_profile", { pronouns: "she/her", phone: "555-0100", city: "Minneapolis" });
    assert.equal(r.person.id, "p-tla");
    assert.equal(r.person.pronouns, "she/her");
    assert.equal(r.person.city, "Minneapolis");
    assert.equal(r.link, "https://mw.test/network/people/p-tla");
    assert.ok(edited.some((e: any) => e.table === "people" && e.after.phone === "555-0100" && e.actingFor === "tla@a.org"));
    await refused("tla@a.org", "mywildflower_update_my_profile", { email: "me@wildflowerschools.org" }, /only be set by an administrator/);
    assert.equal((await pool.query("SELECT email FROM people WHERE external_identifier = 'p-tla'")).rows[0].email, "tla@a.org");
  });

  await check("school profile: own school changes; another school is refused", async () => {
    const r = await ok("tla@a.org", "mywildflower_update_school_profile", { school_id: "sch-a", website: "https://a.example", about: "A small school", ages_served: ["Toddler", "Primary"], city: "St Paul" });
    assert.equal(r.school.website, "https://a.example");
    assert.deepEqual(r.school.agesServed, ["Toddler", "Primary"]);
    assert.equal(r.school.city, "St Paul");
    assert.equal(r.link, "https://mw.test/school/sch-a");
    assert.ok(edited.some((e: any) => e.table === "schools" && e.after.website === "https://a.example"));
    await refused("tla@a.org", "mywildflower_update_school_profile", { school_id: "sch-b", website: "https://taken.example" }, NOT_YOURS);
    assert.equal((await pool.query("SELECT website FROM schools WHERE external_identifier = 'sch-b'")).rows[0].website, null);
  });

  await check("school team: own school through Field Guide as the teacher leader; another school refused before Field Guide", async () => {
    const before = fgCalls.length;
    await refused("tla@a.org", "mywildflower_get_school_team", { school_id: "sch-b" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_add_school_staff", { school_id: "sch-b", first_name: "Bo", role: "Fellow" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_change_school_staff", { school_id: "sch-b", role_id: "cccccccc-0000-0000-0000-00000000000c", ended_on: "2026-12-01" }, NOT_YOURS);
    assert.equal(fgCalls.length, before);
    const t = await ok("tla@a.org", "mywildflower_get_school_team", { school_id: "sch-a" });
    assert.equal(t.team[0].name, "Ana");
    const added = await ok("tla@a.org", "mywildflower_add_school_staff", { school_id: "sch-a", first_name: "Bo", email: "bo@a.org", role: "Fellow", request_key: "k1" });
    assert.equal(added.staff.role, "Fellow");
    const post = fgCalls.find((c) => c.method === "POST" && c.path.endsWith("/team"))!;
    assert.equal(post.actingFor, "tla@a.org");
    assert.equal(post.path, "/schools/11111111-1111-1111-1111-111111111111/team");
    assert.match(post.key ?? "", /k1$/);
    await ok("tla@a.org", "mywildflower_change_school_staff", { school_id: "sch-a", role_id: "cccccccc-0000-0000-0000-00000000000c", ended_on: "2026-12-01" });
    assert.deepEqual(fgCalls.at(-1)!.body, { endedOn: "2026-12-01" });
    await refused("tla@a.org", "mywildflower_change_school_staff", { school_id: "sch-a", role_id: "eeeeeeee-0000-0000-0000-00000000000e", ended_on: "2026-12-01" }, /No such role/);
    // Teacher leader roles are not offered: the tool only takes staff roles.
    await refused("tla@a.org", "mywildflower_add_school_staff", { school_id: "sch-a", first_name: "X", role: "Teacher Leader" }, /role/i);
  });

  await check("qualifications: only ever the person's own record, as themselves", async () => {
    const add = await ok("tla@a.org", "mywildflower_add_my_qualification", { kind: "degree", title: "BA Education", request_key: "q-1" });
    assert.equal(add.created, true);
    const again = await ok("tla@a.org", "mywildflower_add_my_qualification", { kind: "degree", title: "BA Education", request_key: "q-1" });
    assert.equal(again.created, false);
    const list = await ok("tla@a.org", "mywildflower_list_my_qualifications");
    assert.equal(list.qualifications.length, 1);
    assert.equal(list.link, "https://mw.test/network/people/p-tla");
    const writes = fgCalls.filter((c) => c.path.includes("/qualifications") && c.method !== "GET");
    assert.ok(writes.every((c) => c.actingFor === "tla@a.org" && c.path.startsWith(`/people/${FG_PEOPLE["tla@a.org"]}/`)));
    await refused("tla@a.org", "mywildflower_update_my_qualification", { qualification_id: "q1", expected_updated_at: "old", title: "BA" }, /saved this qualification in the meantime/);
    const upd = await ok("tla@a.org", "mywildflower_update_my_qualification", { qualification_id: "q1", expected_updated_at: "2026-12-15T10:00:00Z", title: "BA, Education" });
    assert.equal(upd.title, "BA, Education");
    // Another person reaches only their own record: the same qualification id is not theirs.
    await refused("tlb@b.org", "mywildflower_archive_my_qualification", { qualification_id: "q1" }, /no such qualification/i);
    await ok("tla@a.org", "mywildflower_archive_my_qualification", { qualification_id: "q1" });
    // Someone Field Guide has no record for gets a plain answer.
    await refused("out@x.org", "mywildflower_list_my_qualifications", {}, /doesn't have a record for you/);
  });

  await check("app feedback is sent once, marked as through Claude", async () => {
    const a = await ok("tlb@b.org", "feedback_send", { category: "bug", message: "The checklist page is blank", page_url: "https://mw.test/your-schools", request_id: "fb-1" });
    const b = await ok("tlb@b.org", "feedback_send", { category: "bug", message: "The checklist page is blank", page_url: "https://mw.test/your-schools", request_id: "fb-1" });
    assert.equal(a.id, b.id);
    const rows = await asSystem((q) => q<{ context: any; page_path: string; reporter_email: string }>("SELECT context, page_path, reporter_email FROM app_feedback WHERE id = $1", [a.id]));
    assert.equal(rows[0].context.via, "claude");
    assert.equal(rows[0].page_path, "/your-schools");
    assert.equal(rows[0].reporter_email, "tlb@b.org");
    assert.match(a.whoSeesIt, /administrators/);
  });

  await check("app help answers from the articles and says what the person may do", async () => {
    const r = await ok("tla@a.org", "mywildflower_app_help", { question: "what does up next mean" });
    assert.match(r.articles[0].title, /statuses/);
    assert.equal(r.you.schools[0].name, "School A");
    assert.equal(r.you.supportTeam[0].role, "Operations Guide");
    assert.match(r.you.library, /^off/);
  });

  await check("the Library's contribution and flag tools are exposed on the connector; its staff tools are a separate list", async () => {
    for (const name of ["create_resource", "share_resource", "request_upload_link", "my_contributions", "flag_resource"]) assert.ok((LIBRARY_TOOLS as readonly string[]).includes(name), name);
    assert.ok(!LIBRARY_TOOLS.some((name) => name.startsWith("staff_")));
    assert.ok(LIBRARY_STAFF_TOOLS.every((name) => name.startsWith("staff_")));
    const found = new Map<string, any>();
    const catcher = { registerTool: (name: string, config: any) => { found.set(name, config); } };
    registerWisdomTools(catcher as any, { id: "00000000-0000-0000-0000-000000000000", email: "", name: "", role: "teacher_leader", resourceLanguage: "all", resourceRegions: [] } as any);
    for (const name of LIBRARY_TOOLS) assert.ok(found.has(name), `${name} is a Library tool`);
    for (const name of ["create_resource", "share_resource", "request_upload_link", "flag_resource"]) assert.equal(found.get(name).annotations.readOnlyHint, false, name);
  });


  // ---------------------------------------------------------------- administrators
  await check("administrator tools refuse everyone who is not a MyWildflower administrator, before doing anything", async () => {
    const before = fgCalls.length;
    const NOT_ADMIN = /Only MyWildflower administrators/;
    for (const email of ["tla@a.org", "tlb@b.org", "out@x.org"]) {
      await refused(email, "mywildflower_admin_set_feature", { feature: "board", email: "tla@a.org", on: true }, NOT_ADMIN);
      await refused(email, "mywildflower_admin_invite_school", { ops_guide_id: "p-og", rgl_id: "p-og", journey_definition_id: 1, founders: [{ email: "new@n.org" }] }, NOT_ADMIN);
      await refused(email, "mywildflower_admin_start_checklist", { school_id: "sch-a", checklist_definition_id: 2 }, NOT_ADMIN);
      await refused(email, "mywildflower_admin_directory_sync", { action: "status" }, NOT_ADMIN);
    }
    assert.equal(fgCalls.length, before);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM workflow_instance_workflows")).rows[0].n, 2);
    assert.equal(mail.length, 0);
  });

  await check("an administrator turns the board switch on for a teacher leader", async () => {
    await asSystem((q) => q("DELETE FROM feature_flag_members WHERE flag_key = 'board' AND mw_user_id = $1", [mwUserTla]));
    const r = await ok("og@wf.org", "mywildflower_admin_set_feature", { feature: "board", email: "TLA@a.org", on: true });
    assert.deepEqual(r.changed, { feature: "board", email: "tla@a.org", on: true });
    const [row] = await asSystem((q) => q("SELECT added_by FROM feature_flag_members WHERE flag_key = 'board' AND mw_user_id = $1", [mwUserTla]));
    assert.equal(row.added_by, await mwUser("og@wf.org"));
    await refused("og@wf.org", "mywildflower_admin_set_feature", { feature: "no_such_switch", email: "tla@a.org", on: true }, /No such switch/);
  });

  // ---------------------------------------------------------------- the Library's staff tools
  await check("the Library's staff tools: listed only for people on the staff list, and every call checks the list again", async () => {
    let mod: any = null;
    registerLibraryConnector({ register: (m) => { mod = m; }, base: "https://mw.test", identifyById: async () => ({ features: ["library"], isStaff: false }) as any });
    const listed = (isStaff: boolean | undefined) => {
      const handlers = new Map<string, (a: unknown, e: unknown) => Promise<any>>();
      mod.register({ registerTool: (name: string, _c: unknown, h: any) => { handlers.set(name, h); } }, { subjectFor: async () => "1", user: isStaff === undefined ? undefined : { isStaff } });
      return handlers;
    };
    for (const who of [false, undefined]) {
      const tools = listed(who);
      assert.ok(tools.has("search_wisdom"));
      assert.ok(![...tools.keys()].some((name) => name.startsWith("staff_")));
    }
    const staffTools = listed(true);
    for (const name of LIBRARY_STAFF_TOOLS) assert.ok(staffTools.has(name), name);
    // Listed for a staff sign-in, but the MyWildflower account it reaches is not on the staff list: refused.
    const r = await staffTools.get("staff_questions")!({}, {});
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /tool for Wildflower staff/);
    assert.match(mod.instructions, /get a yes before calling one/);
    assert.match(mod.instructions, /wisdom-curation/);
  });

  // ---------------------------------------------------------------- school facts, staffing, state rules, providers
  const A_FG = "11111111-1111-1111-1111-111111111111";
  await check("school facts: read, saved and decided for the person's own school, as them; another school is refused before Field Guide", async () => {
    const before = fgCalls.length;
    await refused("tla@a.org", "mywildflower_get_school_facts", { school_id: "sch-b" }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_save_school_facts", { school_id: "sch-b", facts: { capacity: 30 } }, NOT_YOURS);
    await refused("tla@a.org", "mywildflower_decide_school_facts", { school_id: "sch-b", keys: ["capacity"] }, NOT_YOURS);
    await refused("out@x.org", "mywildflower_get_school_facts", { school_id: "sch-a" }, NOT_YOURS);
    await refused("tlb@b.org", "mywildflower_save_school_facts", { school_id: "sch-a", facts: { capacity: 30 } }, NOT_YOURS);
    assert.equal(fgCalls.length, before);
    const got = await ok("tla@a.org", "mywildflower_get_school_facts", { school_id: "sch-a", keys: ["capacity"] });
    assert.deepEqual(Object.keys(got.facts), ["capacity"]);
    assert.equal(fgCalls.at(-1)!.path, `/schools/${A_FG}/facts`);
    assert.equal(fgCalls.at(-1)!.actingFor, "tla@a.org");
    const saved = await ok("tla@a.org", "mywildflower_save_school_facts", { school_id: "sch-a", facts: { capacity: 24 } });
    assert.deepEqual(saved.changed, ["capacity"]);
    assert.equal(fgCalls.at(-1)!.method, "PUT");
    assert.deepEqual(fgCalls.at(-1)!.body, { facts: { capacity: 24 }, source: "MyWildflower (through Claude)" });
    await ok("tla@a.org", "mywildflower_decide_school_facts", { school_id: "sch-a", keys: ["capacity"] });
    assert.equal(fgCalls.at(-1)!.path, `/schools/${A_FG}/facts/settle`);
    assert.equal(fgCalls.at(-1)!.body.status, "decided");
    // No tool ratifies or adopts facts: that is the board's, in a meeting.
    const tools = (await (await as("tla@a.org")).listTools()).tools;
    assert.ok(!tools.some((t) => /adopt|ratif/.test(t.name)));
    assert.equal((tools.find((t) => t.name === "mywildflower_decide_school_facts")!.inputSchema.properties as any).status, undefined);
    assert.ok(!fgCalls.some((c) => c.path.endsWith("/facts/adopt")));
  });

  await check("staffing check: the school's own people against its state's rules; others refused", async () => {
    const before = fgCalls.length;
    await refused("tla@a.org", "mywildflower_staffing_check", { school_id: "sch-b", state: "MN" }, NOT_YOURS);
    await refused("tlb@b.org", "mywildflower_staffing_check", { school_id: "sch-a" }, NOT_YOURS);
    assert.equal(fgCalls.length, before);
    const first = await ok("tla@a.org", "mywildflower_staffing_check", { school_id: "sch-a" });
    assert.equal(first.state, "MN");
    assert.equal(first.people[0].name, "TlA");
    assert.equal(first.rules.entry.ratios[0].ratio, "1:10");
    await refused("tla@a.org", "mywildflower_staffing_check", { school_id: "sch-a", staff: [{ person_id: FG_PEOPLE["tlb@b.org"], role: "lead_teacher" }] }, /not among its current people/);
    const r = await ok("tla@a.org", "mywildflower_staffing_check", { school_id: "sch-a", staff: [{ person_id: FG_PEOPLE["tla@a.org"], role: "lead_teacher" }] });
    assert.equal(r.result.results[0].qualifies, true);
    const post = fgCalls.at(-1)!;
    assert.equal(post.path, "/staffing-check");
    assert.equal(post.actingFor, "tla@a.org");
    assert.deepEqual(post.body, { state: "MN", staff: [{ personId: FG_PEOPLE["tla@a.org"], role: "lead_teacher" }] });
  });

  await check("state rules and providers: read only, with sources and links", async () => {
    const tools = (await (await as("tla@a.org")).listTools()).tools;
    for (const name of ["mywildflower_state_rules", "mywildflower_find_providers", "mywildflower_get_school_facts", "mywildflower_staffing_check"]) {
      assert.equal(tools.find((t) => t.name === name)?.annotations?.readOnlyHint, true, name);
    }
    const list = await ok("tla@a.org", "mywildflower_state_rules");
    assert.ok(list.topics.some((t: any) => t.key === "child_care_staffing"));
    assert.ok(list.topics.some((t: any) => t.key === "licensing"));
    const mn = await ok("tla@a.org", "mywildflower_state_rules", { state: "Minnesota", topic: "child_care_staffing" });
    assert.equal(mn.state, "MN");
    assert.deepEqual(mn.sources, ["MN Rule 9503"]);
    await refused("tla@a.org", "mywildflower_state_rules", { state: "Atlantis", topic: "licensing" }, /No such state/);
    await asSystem((q) => q("DELETE FROM provider_cache")).catch(() => {});
    resetProviders();
    const p = await ok("tlb@b.org", "mywildflower_find_providers", { query: "payroll" });
    assert.equal(p.total, 1);
    assert.equal(p.providers[0].link, "https://mw.test/library/provider/00000001-0000-4000-8000-000000000000");
    assert.equal((await ok("tlb@b.org", "mywildflower_find_providers", { query: "plumbing" })).total, 0);
    const text = (await as("tla@a.org")).getInstructions() ?? "";
    assert.match(text, /What a state requires[^\n]*mywildflower_state_rules/);
  });

  // ---------------------------------------------------------------- the board: set up, invitations previewed, decisions only in the app
  let boardId = "";
  let memberId = "";
  await check("starting the board: own school only, once", async () => {
    await refused("tla@a.org", "board_create", { school_id: "sch-b" }, NOT_YOURS);
    const r = await ok("tla@a.org", "board_create", { school_id: "sch-a" });
    assert.equal(r.created, true);
    boardId = r.board.id;
    assert.equal(r.link, `https://mw.test/board/${boardId}`);
    const again = await ok("tla@a.org", "board_create", { school_id: "sch-a" });
    assert.equal(again.created, false);
    assert.equal(again.board.id, boardId);
    const [b] = await asSystem((q) => q("SELECT fg_school_id FROM board_boards WHERE id = $1", [boardId]));
    assert.equal(b.fg_school_id, A_FG);
  });

  await check("adding a board member sends nothing; the invitation is previewed, then sent only with the key", async () => {
    const added = await ok("tla@a.org", "board_member_add", { boardId, email: "dee@a.org", name: "Dee" });
    memberId = added.member.id;
    assert.equal(added.member.status, "prospect");
    assert.equal(mail.length, 0);
    const preview = await ok("tla@a.org", "board_member_invite", { boardId, memberId });
    assert.equal(preview.step, "preview");
    assert.equal(preview.nothingSentYet, true);
    assert.equal(preview.emails[0].to, "dee@a.org");
    assert.match(preview.emails[0].text, /\[one-time sign-in link\]/);
    assert.match(preview.confirmation_key, /^ck_/);
    assert.equal(mail.length, 0);
    await refused("tla@a.org", "board_member_invite", { boardId, memberId, confirmation_key: "ck_madeup" }, /isn't one MyWildflower gave/);
    assert.equal(mail.length, 0);
    const sent = await ok("tla@a.org", "board_member_invite", { boardId, memberId, confirmation_key: preview.confirmation_key });
    assert.equal(sent.step, "sent");
    assert.equal(mail.length, 1);
    assert.equal(mail[0].to, "dee@a.org");
    await refused("tla@a.org", "board_member_invite", { boardId, memberId, confirmation_key: preview.confirmation_key }, /already been used/);
    assert.equal(mail.length, 1);
  });

  await check("a key that expired, is someone else's, or whose record changed since the preview sends nothing", async () => {
    const expired = await ok("tla@a.org", "board_member_invite", { boardId, memberId });
    await asSystem((q) => q("UPDATE connector_confirmations SET expires_at = now() - interval '1 minute' WHERE used_at IS NULL"));
    await refused("tla@a.org", "board_member_invite", { boardId, memberId, confirmation_key: expired.confirmation_key }, /expired/);
    const changed = await ok("tla@a.org", "board_member_invite", { boardId, memberId });
    await ok("tla@a.org", "board_member_update", { boardId, memberId, name: "Dee Director" });
    await refused("tla@a.org", "board_member_invite", { boardId, memberId, confirmation_key: changed.confirmation_key }, /Something changed since the preview/);
    // Someone else holding the key: the server refuses it, whoever presents it.
    const theirs = await ok("tla@a.org", "board_member_invite", { boardId, memberId });
    const now = { action: "board_member_invite", record: `${boardId}:${memberId}`, version: "v", preview: {} };
    await assert.rejects(previewThenSend(uid("tlb@b.org"), theirs.confirmation_key, now, async () => { mail.push({} as Mail); return {}; }), /made for someone else/);
    assert.equal(mail.length, 1);
    // The web app's own Invite button needs no key.
    await sendInvite({ userId: uid("tla@a.org"), email: "tla@a.org", source: "web" }, boardId, memberId, "https://mw.test");
    assert.equal(mail.length, 2);
  });

  await check("no tool approves minutes, adopts a resolution, votes or records a motion's outcome; the service refuses them from Claude", async () => {
    const tools = (await (await as("tla@a.org")).listTools()).tools;
    assert.ok(!tools.some((t) => /approve|adopt|vote|ratif|decide_resolution/.test(t.name)), tools.map((t) => t.name).join(","));
    const agenda = tools.find((t) => t.name === "board_agenda_save")!.inputSchema.properties as Record<string, unknown>;
    for (const k of ["outcome", "movedBy", "secondedBy", "votesYes", "votesNo", "votesAbstain", "recused"]) assert.equal(agenda[k], undefined, k);
    const meetingSave = tools.find((t) => t.name === "board_meeting_save")!.inputSchema.properties as any;
    assert.deepEqual(meetingSave.minutesStatus.enum, ["none", "draft"]);
    const claude = { userId: uid("tla@a.org"), email: "tla@a.org", source: "claude" as const };
    const zero = "00000000-0000-0000-0000-000000000000";
    const BOARD_ONLY = /only in a board meeting/;
    await assert.rejects(boardSvc.castVote(claude, boardId, "agenda", zero, "yes"), BOARD_ONLY);
    await assert.rejects(boardSvc.decideResolution(claude, boardId, zero, { status: "adopted", adoptedOn: "2026-12-15" }), BOARD_ONLY);
    await assert.rejects(boardSvc.saveAgendaItem(claude, boardId, zero, { outcome: "passed" } as any), BOARD_ONLY);
    await assert.rejects(boardSvc.updateMeeting(claude, boardId, zero, { minutesStatus: "approved" }), /approved by the board/);
    await assert.rejects(boardSvc.updateMeeting(claude, boardId, zero, { minutesStatus: "approved" }, { allowApprove: true }), BOARD_ONLY);
  });

  // ---------------------------------------------------------------- the letter of intent, previewed before it is shared
  await check("sharing the letter of intent: preview first, then the key; the web app shares without one", async () => {
    const me = uid("tla@a.org");
    const project = await facilitiesSvc.createProject(me, { name: "Deal A", sample: true }, "web");
    await deal.saveLoi(me, project.id, { body: "Dear landlord, [Landlord legal name]" }, "web");
    await refused("tlb@b.org", "facilities_loi_share", { project_id: project.id }, /No facilities project/);
    const before = mail.length;
    const preview = await ok("tla@a.org", "facilities_loi_share", { project_id: project.id });
    assert.equal(preview.step, "preview");
    assert.ok(JSON.stringify(preview).includes("facilities@wf.test"));
    assert.equal(mail.length, before);
    // A new version since the preview: the key no longer fits.
    await deal.saveLoi(me, project.id, { body: "Dear landlord, Acme LLC" }, "web");
    await refused("tla@a.org", "facilities_loi_share", { project_id: project.id, confirmation_key: preview.confirmation_key }, /Something changed since the preview/);
    assert.equal(mail.length, before);
    const fresh = await ok("tla@a.org", "facilities_loi_share", { project_id: project.id });
    const sent = await ok("tla@a.org", "facilities_loi_share", { project_id: project.id, confirmation_key: fresh.confirmation_key });
    assert.equal(sent.step, "sent");
    assert.equal(mail.length, before + 1);
    assert.equal(mail.at(-1)!.to, "facilities@wf.test");
    await deal.shareLoiWithSupport(me, project.id, "web");
    assert.equal(mail.length, before + 2);
  });

  // ---------------------------------------------------------------- stage gates
  const addMilestone = async (ext: string, title: string) => {
    const { rows: [pr] } = await pool.query(
      "INSERT INTO workflow_instance_processes (external_identifier, workflow_id, title, position, steps_count, dependency_cache) VALUES ($1, 1, $2, 9, 1, 1) RETURNING id", [ext, title]);
    await pool.query("INSERT INTO taggings (tag_id, taggable_type, taggable_id, context) VALUES (3, 'Workflow::Instance::Process', $1, 'phase')", [pr.id]);
    await pool.query("INSERT INTO workflow_instance_steps (external_identifier, process_id, title, position, completion_type) VALUES ($1, $2, 'Do it', 1000, 'one_per_group')", [`st-${ext}`, pr.id]);
    return `st-${ext}`;
  };
  const outbox = async (ext: string) => (await asSystem((q) => q("SELECT * FROM journey_stage_outbox WHERE request_key = $1", [`mywildflower-milestone-${ext}`])))[0];
  const stageCalls = () => fgCalls.filter((c) => c.path.endsWith("/stage"));
  await asSystem((q) => q("DELETE FROM journey_stage_outbox WHERE request_key LIKE 'mywildflower-milestone-pr-g%'"));

  await check("finishing the Visioning Advice Process asks Field Guide to move the school once, by its request key", async () => {
    const step = await addMilestone("pr-g1", "Visioning Advice Process");
    const r = await ok("tla@a.org", "mywildflower_complete_step", { step_id: step });
    assert.equal(r.step.milestone.status, "done");
    const row = await outbox("pr-g1");
    assert.equal(row.stage, "planning");
    assert.equal(row.fg_school_id, A_FG);
    assert.equal(row.acting_for, "tla@a.org");
    assert.equal(row.status, "pending");
    assert.equal(await sendStagePending(), 1);
    const calls = stageCalls();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, `/schools/${A_FG}/stage`);
    assert.equal(calls[0].body.requestKey, "mywildflower-milestone-pr-g1");
    assert.equal(calls[0].key, "mywildflower-milestone-pr-g1");
    assert.equal(calls[0].actingFor, "tla@a.org");
    assert.equal((await outbox("pr-g1")).status, "sent");
    assert.equal((await outbox("pr-g1")).result.moved, true);
    // Nothing more is sent, and completing the step again changes nothing.
    assert.equal(await sendStagePending(), 0);
    assert.equal((await ok("tla@a.org", "mywildflower_complete_step", { step_id: step })).changed, false);
    assert.equal(await sendStagePending(), 0);
    assert.equal(stageCalls().length, 1);
    assert.equal((await asSystem((q) => q("SELECT count(*)::int AS n FROM journey_stage_outbox WHERE request_key = 'mywildflower-milestone-pr-g1'")))[0].n, 1);
  });

  await check("Field Guide down: the milestone still finishes, the request waits and goes later; moved: false is recorded", async () => {
    stageDown = true;
    const step = await addMilestone("pr-g2", "Sign the network membership agreement");
    const r = await ok("tla@a.org", "mywildflower_complete_step", { step_id: step });
    assert.equal(r.step.done, true);
    assert.equal(await sendStagePending(), 0);
    let row = await outbox("pr-g2");
    assert.equal(row.status, "pending");
    assert.equal(row.attempts, 1);
    assert.ok(row.last_error);
    stageDown = false;
    await asSystem((q) => q("UPDATE journey_stage_outbox SET next_attempt_at = now() WHERE id = $1", [row.id]));
    assert.equal(await sendStagePending(), 1);
    row = await outbox("pr-g2");
    assert.equal(row.status, "sent");
    assert.equal(row.stage, "startup");
    assert.equal(row.result.moved, false);
    assert.deepEqual(row.result.missing, ["planningAdviceCompletedOn"]);
  });

  await check("a milestone finishes even when its stage request cannot be written", async () => {
    const step = await addMilestone("pr-g3", "Visioning Advice Process, second round");
    await setup.query("ALTER TABLE platform.journey_stage_outbox RENAME TO journey_stage_outbox_away");
    try {
      const r = await ok("tla@a.org", "mywildflower_complete_step", { step_id: step });
      assert.equal(r.step.done, true);
      assert.equal(r.step.milestone.status, "done");
    } finally {
      await setup.query("ALTER TABLE platform.journey_stage_outbox_away RENAME TO journey_stage_outbox");
    }
    assert.equal(await outbox("pr-g3"), undefined);
    assert.equal((await stepRow(step)).completed, true);
  });

  console.log(`\n${n} checks passed`);
} finally {
  setFieldGuideFetch(null);
  // What this test made in the platform tables, so other tests start clean.
  await asSystem(async (q) => {
    await q("DELETE FROM board_boards WHERE fg_school_id = '11111111-1111-1111-1111-111111111111'");
    await q("DELETE FROM facilities_projects WHERE name = 'Deal A'");
    await q("DELETE FROM journey_stage_outbox WHERE request_key LIKE 'mywildflower-milestone-pr-g%'");
  }).catch((e) => console.error("cleanup:", e.message));
  await setup.query("DROP SCHEMA IF EXISTS mwtools CASCADE").catch(() => {});
  await setup.end();
  await pool.end();
}
process.exit(0);
