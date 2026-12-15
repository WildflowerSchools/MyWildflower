// Your Schools from Field Guide's support assignments (server/mywildflower/api/supported.ts), with a stand-in Field Guide
// and a stand-in database: no network, no Postgres. Run: npx tsx server/platform/tests/your-schools.test.ts
import assert from "node:assert/strict";
import { phaseOf, supportedSchools, type FieldGuideCall } from "../../mywildflower/api/supported";

const ME = "11111111-1111-1111-1111-111111111111";
const S = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const support = (n: number, current: boolean, type = "Ops Guide") =>
  ({ id: `a${n}`, schoolId: S(n), type, subType: null, startDate: "2025-01-01", endDate: current ? null : "2025-06-30", isPrimary: n === 1, current });
const fgSchool = (n: number, status: string, stage: string | null, legacy: string | null, extra: object = {}) =>
  ({ id: S(n), legacyAirtableId: legacy, name: `School ${n}`, status, stage, city: "Minneapolis", state: "MN", openedOn: null, projectedOpenOn: null, ...extra });

const calls: Array<{ method: string; path: string; body?: any }> = [];
const fieldGuide: FieldGuideCall = async (method, path, opts) => {
  calls.push({ method, path, body: opts?.body });
  if (path === "/directory/match") return { people: [{ ref: "me", id: ME, how: "email" }], schools: [] } as any;
  if (path.startsWith("/directory/people")) {
    return { people: [{ id: ME, inDirectory: true, supports: [support(1, true), support(2, true, "Open Schools Support"), support(3, false), support(4, true), support(5, true)] }] } as any;
  }
  if (path.startsWith("/directory/schools")) {
    return { schools: [
      fgSchool(1, "emerging", "planning", "recAAA"),
      fgSchool(2, "open", "year_1", null, { openedOn: "2025-08-25" }),
      fgSchool(4, "paused", "startup", "recNOTHERE"),
      fgSchool(5, "emerging", "visioning", "recEEE", { archived: true }),
    ], next: null } as any;
  }
  throw new Error(`unexpected ${method} ${path}`);
};

const pool = (person: Record<string, unknown> | null) => ({
  query: async (sql: string, args: any[]) => {
    if (/FROM people p/.test(sql)) return { rows: person ? [person] : [] };
    if (/FROM schools s/.test(sql)) {
      const [fgIds, legacy] = args as [string[], string[]];
      const all = [
        { external_identifier: "aaaa-1111", fg_school_id: null, airtable_id: "recAAA" },
        { external_identifier: "bbbb-2222", fg_school_id: S(2), airtable_id: null },
      ];
      return { rows: all.filter((r) => (r.fg_school_id && fgIds.includes(r.fg_school_id)) || (r.airtable_id && legacy.includes(r.airtable_id))) };
    }
    throw new Error(`unexpected query ${sql}`);
  },
}) as any;

// Not linked yet: matched through Field Guide by Airtable id and email.
let r = await supportedSchools({ pool: pool({ fg_person_id: null, airtable_id: "recPERSON", email: "og@wildflowerschools.org" }), fieldGuide }, { personId: 7, email: "OG@wildflowerschools.org " });
assert.deepEqual(calls[0], { method: "POST", path: "/directory/match", body: { people: [{ ref: "me", legacyAirtableId: "recPERSON", email: "og@wildflowerschools.org" }], schools: [] } });
assert.equal(calls[1].path, `/directory/people?ids=${ME}`);
assert.ok(!calls[2].path.includes(S(3)), "an ended assignment is not asked about");
assert.equal(r.inFieldGuide, true);
assert.deepEqual(r.schools.map((s) => [s.name, s.phase, s.id, s.link]), [
  ["School 1", "Planning", "aaaa-1111", "/school/aaaa-1111"],
  ["School 2", "Open", "bbbb-2222", "/school/bbbb-2222"],
  ["School 4", "Paused", null, null],
]);
assert.deepEqual(r.schools[0].support, [{ type: "Ops Guide", subType: null, isPrimary: true, startDate: "2025-01-01" }]);
assert.equal(r.schools[1].support[0].type, "Open Schools Support");
assert.equal(r.schools[0].location, "Minneapolis, MN");
console.log("ok current support assignments, all statuses, linked to dashboards");

// Already linked (people.fg_person_id): no match call.
calls.length = 0;
r = await supportedSchools({ pool: pool({ fg_person_id: ME, airtable_id: null, email: null }), fieldGuide }, { personId: 7, email: null });
assert.equal(calls[0].path, `/directory/people?ids=${ME}`);
assert.equal(r.schools.length, 3);
console.log("ok linked person skips the match");

// No person, or Field Guide doesn't know them.
assert.deepEqual(await supportedSchools({ pool: pool(null), fieldGuide }, { personId: null, email: "x@y.org" }), { inFieldGuide: false, schools: [] });
const nobody: FieldGuideCall = async (_m, path) => (path === "/directory/match" ? { people: [{ ref: "me", id: null, how: "none" }] } : { people: [] }) as any;
assert.deepEqual(await supportedSchools({ pool: pool({ fg_person_id: null, airtable_id: null, email: "tl@school.org" }), fieldGuide: nobody }, { personId: 9, email: "tl@school.org" }), { inFieldGuide: false, schools: [] });
console.log("ok no Field Guide person");

assert.equal(phaseOf("emerging", null), "Visioning");
assert.equal(phaseOf("emerging", "startup"), "Startup");
assert.equal(phaseOf("closing", "year_1"), "Closing");
assert.equal(phaseOf("disaffiliated", null), "Other");
console.log("ok phases");
