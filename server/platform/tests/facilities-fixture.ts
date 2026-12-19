// Disposable Postgres only. Run support, calendar and menu first. The school,
// role and search are real database records here. Field Guide is in memory.
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { asSystem } from "../db";
import { setFieldGuideFetch } from "../fieldguide";
import { getProject, startSchoolSearch } from "../facilities/service";
import { storedAnalysis } from "../facilities/storedAnalysis";
import { sampleState } from "@shared/facilities/model";
import type { SearchCandidate, SharedSearch } from "@shared/facilities/sharedSearch";

type Options = {
  name: string; sample?: boolean; schoolKey?: string; addresses?: string[];
  leaders?: string[]; answers?: Record<string, unknown>;
};
type School = Pick<SharedSearch, "window" | "candidates"> & {
  schoolKey: string; id: number; fgId: string; created: boolean; actors: Map<string, string>;
};
const schools = new Map<string, School>();
const projects = new Map<string, School>();
const extraUsers = new Set<number>();
const keys = ["SESSION_SECRET", "FIELD_GUIDE_API_URL", "WFTLS_MYWILDFLOWER_API_TOKEN"];
const settings = new Map<string, string | undefined>();
const windowFor = (sequence: number) => ({ id: randomUUID(), sequence, openedOn: "2031-01-12",
  geographies: ["North"], pursuingLease: true, pursuingPurchase: false });
const candidate = (name: string): SearchCandidate => ({
  id: randomUUID(), name, street: name, city: null, state: null, postalCode: null,
  status: "Considering", selectedLocationId: null, revision: randomUUID(),
});

function install() {
  if (settings.size) return;
  for (const key of keys) settings.set(key, process.env[key]);
  process.env.SESSION_SECRET ||= randomUUID();
  process.env.FIELD_GUIDE_API_URL = "https://facility-fixture.replit.dev";
  process.env.WFTLS_MYWILDFLOWER_API_TOKEN = "fixture";
  setFieldGuideFetch(async (url, init) => {
    const id = new URL(String(url)).pathname.match(/^\/api\/integrations\/mywildflower\/v1\/schools\/([^/]+)\/facilities$/)?.[1];
    const school = id && schools.get(id);
    if (!school) return Response.json({ error: "Unknown fixture" }, { status: 404 });
    const headers = new Headers(init?.headers);
    if (![...school.actors.values()].includes(headers.get("x-acting-for") ?? "")) return Response.json({}, { status: 403 });
    const snapshot = () => ({ window: school.window, candidates: school.candidates });
    if (init?.method === "GET") return Response.json(snapshot());
    assert.equal(init?.method, "POST");
    assert.ok(headers.get("idempotency-key"));
    const body = JSON.parse(String(init?.body));
    if (body.action === "open") {
      school.window ??= windowFor(1);
      return Response.json(snapshot());
    }
    if (body.windowId !== (school.window?.id ?? null)) return Response.json({}, { status: 409 });
    if (body.action === "add") {
      school.window ??= windowFor(1);
      const row = candidate(body.name);
      school.candidates.push({ ...row, street: body.street ?? null, city: body.city ?? null,
        state: body.state ?? null, postalCode: body.postalCode ?? null });
      return Response.json({ ...snapshot(), candidateId: row.id });
    }
    throw new Error("Unexpected Field Guide write in a Facilities fixture");
  });
}

async function setLeader(school: School, userId: string, enabled: boolean) {
  await asSystem(async q => {
    const [login] = await q(`SELECT subject::integer AS id,lower(email) AS email FROM platform_identities
      WHERE user_id=$1 AND provider='email' AND email_verified ORDER BY last_login_at DESC NULLS LAST LIMIT 1`, [userId]);
    assert.ok(login, "Seed a verified platform email identity first");
    const [existing] = await q("SELECT person_id FROM mywildflower.users WHERE id=$1", [login.id]);
    const person = existing?.person_id ?? randomInt(1000000, 9000000);
    if (!existing) {
      await q("INSERT INTO mywildflower.users (id,email,person_id,is_admin) VALUES ($1,$2,$3,false)", [login.id,login.email,person]);
      extraUsers.add(login.id);
    }
    const [rel] = await q("SELECT id FROM mywildflower.school_relationships WHERE person_id=$1 AND school_id=$2", [person,school.id]);
    if (enabled) {
      const { id } = rel ?? (await q("INSERT INTO mywildflower.school_relationships(person_id,school_id) VALUES ($1,$2) RETURNING id", [person,school.id]))[0];
      await q(`INSERT INTO mywildflower.taggings(tag_id,taggable_type,taggable_id,context)
        SELECT 1,'SchoolRelationship',$1,'roles' WHERE NOT EXISTS (SELECT FROM mywildflower.taggings
          WHERE taggable_type='SchoolRelationship' AND taggable_id=$1 AND context='roles' AND tag_id=1)`, [id]);
      school.actors.set(userId, login.email);
    } else {
      await q("DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id=$1 AND context='roles' AND tag_id=1", [rel.id]);
      school.actors.delete(userId);
    }
  });
}

export async function fixtureSchool(userId: string, opts: Options) {
  install();
  const schoolKey = opts.schoolKey ?? "fac-" + randomUUID();
  const { id, fgId, created } = await asSystem(async q => {
    const [existing] = await q("SELECT id, fg_school_id FROM mywildflower.schools WHERE external_identifier=$1", [schoolKey]);
    if (existing) {
      assert.ok(existing.fg_school_id, "Map the existing test school to Field Guide");
      return { id: Number(existing.id), fgId: String(existing.fg_school_id), created: false };
    }
    const id = randomInt(1000000, 9000000), fgId = randomUUID();
    await q("INSERT INTO mywildflower.schools(id,external_identifier,name,fg_school_id) VALUES ($1,$2,$3,$4)", [id,schoolKey,opts.name,fgId]);
    const answers = opts.answers ?? (opts.sample ? {
      kind: "Independent", firstYear: 2031, capacity: 25, enrollmentByYear: [18,22,25,25,25],
      programDetails: [["Primary","25","17000","18","22","25","25","25"]], sqftRent: 1992, rentPerSqft: 18,
      staffTeacherLeaders: 2, staffAssistants: 1, staffBeforeAfter: 0, salaryTL1: 62000, salaryTL2: 62000,
      salaryAssistant: 36000, payrollTaxPct: 20, otherCostPerStudent: 1000,
    } : null);
    if (answers) await q("INSERT INTO plan_exercises(school_key,answers) VALUES ($1,$2)", [schoolKey,JSON.stringify(answers)]);
    return { id, fgId, created: true };
  });
  const addresses = opts.addresses ?? (opts.sample ? sampleState().spaces.map(sp => sp.address).filter(Boolean) : []);
  const school: School = { schoolKey, id, fgId, created, actors: new Map(), window: windowFor(1), candidates: addresses.map(candidate) };
  schools.set(fgId, school);
  for (const uid of new Set([userId, ...opts.leaders ?? []])) await setLeader(school, uid, true);
  return school;
}

export async function facilityProject(userId: string, opts: Options) {
  const school = await fixtureSchool(userId, opts);
  const project = await startSchoolSearch(userId, school.schoolKey);
  projects.set(project.id, school);
  if (!opts.sample) return project;
  // Only the property analysis and licensing evidence are private. Never
  // copy a sample school's facts or an address into the project state.
  const sample = sampleState();
  sample.prework2.jurisdiction = "Minneapolis, MN";
  const { prework2, spaces, lease } = storedAnalysis(sample);
  await asSystem(q => q("UPDATE facilities_projects SET state=state || $2::jsonb WHERE id=$1",
    [project.id, JSON.stringify({ prework2, spaces, lease })]));
  return getProject(userId, project.id);
}

function fixture(id: string) {
  const school = projects.get(id);
  assert.ok(school, "Create the analysis with facilityProject first");
  return school;
}
export const addFixtureLeader = (id: string, uid: string) => setLeader(fixture(id), uid, true);
export const removeFixtureLeader = (id: string, uid: string) => setLeader(fixture(id), uid, false);
export function addFixtureCandidate(id: string, address: string) {
  const listing = candidate(address);
  fixture(id).candidates.push(listing);
  return listing;
}
export function closeFixtureSearch(id: string) {
  const s = fixture(id);
  s.window = null;
  s.candidates = [];
}

export async function cleanupFacilities() {
  setFieldGuideFetch(null);
  for (const [key, value] of settings) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  settings.clear();
  await asSystem(async q => {
    for (const school of schools.values()) {
      if (!school.created) {
        for (const [id, site] of projects) if (site === school) await q("DELETE FROM facilities_projects WHERE id=$1", [id]);
        continue;
      }
      await q("DELETE FROM plan_versions WHERE school_key=$1", [school.schoolKey]);
      await q("DELETE FROM plan_exercises WHERE school_key=$1", [school.schoolKey]);
      await q("DELETE FROM facilities_projects WHERE school_key=$1", [school.schoolKey]);
      await q(`DELETE FROM mywildflower.taggings WHERE taggable_type='SchoolRelationship' AND taggable_id IN
        (SELECT id FROM mywildflower.school_relationships WHERE school_id=$1)`, [school.id]);
      await q("DELETE FROM mywildflower.school_relationships WHERE school_id=$1", [school.id]);
      await q("DELETE FROM mywildflower.schools WHERE id=$1 AND external_identifier=$2", [school.id,school.schoolKey]);
    }
    for (const id of extraUsers) await q("DELETE FROM mywildflower.users WHERE id=$1", [id]);
  });
  schools.clear();
  projects.clear();
  extraUsers.clear();
}
