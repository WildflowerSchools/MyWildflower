// Demo data for the STAGING copy: two made-up schools, so every new part of the app can be tried without touching
// a real school's records. Used by scripts/demo-data.ts (Shell) and POST /api/staging/demo-data (Admin > Demo data).
//
//   Cloudflower Montessori (demo)   an open school: open school checklist, school profile, an adopted annual plan
//                                   and scenarios, gifts, enrollment, a board with members, meetings, a resolution
//                                   and actions, and Support@ requests (one of them for Ask a bookkeeper).
//   Sprout House (demo)             a school in its Startup Journey: the journey with its first steps done, a
//                                   half-finished school profile, and a facilities project.
//
// The person named is a teacher leader at both. Everyone else is made up, with @example.org addresses. Making the demo
// again first removes the one made before. Only in staging; no email is sent while it runs, and nothing goes to Field
// Guide, Google Drive or SignWell (so School documents and signing requests aren't part of it).

import { isStaging } from "../../staging";
import { createPool } from "../../mywildflower/api/db";
import * as rec from "../../mywildflower/api/records";
import { ROLES } from "../../mywildflower/api/store";
import { createWorkflowForSchool } from "../../mywildflower/api/workflow/create";
import { completeStep, unmetPrerequisites } from "../../mywildflower/api/workflow/actions";
import { asSystem } from "../db";
import * as mail from "../mail";
import * as plan from "../plan/service";
import * as gifts from "../plan/gifts";
import * as enrollment from "../enrollment/service";
import * as tuition from "../enrollment/tuition";
import * as support from "../support/service";
import * as staff from "../staff/service";
import * as filings from "../filings/service";
import * as worksheets from "../worksheets/service";
import * as roles from "../staff/roles";
import * as board from "../board/service";
import { fieldGuide, fieldGuideConfigured } from "../fieldguide";
import * as facilities from "../facilities/service";

export class DemoError extends Error {}
export interface DemoResult { done: string[]; problems: string[]; schools: { id: string; name: string }[] }

let running = false;

export async function makeDemo(emailIn: string, { remove = false }: { remove?: boolean } = {}): Promise<DemoResult> {
  if (!isStaging()) throw new DemoError("Demo data is only for the staging copy.");
  if (running) throw new DemoError("Demo data is already being made. Try again in a minute.");
  running = true;
  const before = mail.sendMail;
  mail.setMailer(async () => {}); // no email from demo data, even to the staging allowlist
  const pool = createPool(process.env.DATABASE_URL!, "mywildflower");
  try {
    return await build(pool, emailIn.trim().toLowerCase(), remove);
  } finally {
    mail.setMailer(before);
    running = false;
    await pool.end().catch(() => {});
  }
}

async function build(pool: import("pg").Pool, email: string, removeOnly: boolean): Promise<DemoResult> {
  const done: string[] = [];
  const problems: string[] = [];
  let open: any, startup: any;
  const fgMisses: string[] = [];
  const OPEN = "Cloudflower Montessori (demo)";
  const STARTUP = "Sprout House (demo)";
  const OLDER_DEMO = "Cloudflower Montessori";
  const BOARD_NAME = `${OPEN} board`;
  const STARTUP_BOARD_NAME = `${STARTUP} board`;
  const opts = { pool, frontendUrl: "", apiUrl: "", jwtSecret: "demo", sendMail: async () => {} } as any;
  async function part(name: string, fn: () => Promise<string | void>) {
    try { const r = await fn(); done.push(r ? `${name}: ${r}` : name); } catch (e: any) { problems.push(`${name}: ${e?.message ?? e}`); }
  }
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const daysFromNow = (n: number) => iso(new Date(Date.now() + n * 86_400_000));
  const thisFall = (() => { const d = new Date(); return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; })();


  // ---------- the person ----------
  const me = (await pool.query("SELECT p.*, u.id AS user_id FROM people p LEFT JOIN users u ON u.person_id = p.id AND u.deleted_at IS NULL WHERE lower(p.email) = $1 AND p.deleted_at IS NULL ORDER BY u.id NULLS LAST, p.id LIMIT 1", [email])).rows[0];
  if (!me) throw new DemoError(`No MyWildflower person with the email ${email}.`);
  const [platformUser] = await asSystem((q) => q<{ id: string }>(
    `SELECT u.id FROM users u WHERE lower(u.email) = $1
     UNION SELECT i.user_id FROM platform_identities i WHERE i.provider = 'email' AND i.subject = $2::text LIMIT 1`, [email, String(me.user_id ?? "")]));
  if (!platformUser) throw new DemoError("Sign in to the staging app once first, so it knows you, then try again.");
  const who = { userId: platformUser.id, email, name: [me.first_name, me.last_name].filter(Boolean).join(" ") || null };
  const actor = { ...who, source: "web" as const };

  // ---------- take away the old demo ----------
  async function removeDemo() {
    // Also the older made-up "Cloudflower Montessori" from before this tool, so there is only one Cloudflower.
    const old = (await pool.query("SELECT id, external_identifier FROM schools WHERE name IN ($1, $2, $3) AND deleted_at IS NULL", [OPEN, STARTUP, OLDER_DEMO])).rows;
    const keys = old.map((s) => String(s.external_identifier));
    await asSystem(async (q) => {
      for (const t of ["plan_gifts", "plan_versions", "plan_exercises", "enrollment_children", "enrollment_settings", "support_requests", "staff_members", "staff_candidates", "staff_settings", "school_roles", "school_roles_settings", "school_filings", "school_filing_settings", "enrollment_snapshots"]) {
        await q(`DELETE FROM ${t} WHERE school_key = ANY($1)`, [keys]);
      }
      // Approved minutes lock a meeting's agenda and votes; reopen them first so the whole board can go.
      // The demo board, and the older made-up "Cloudflower" test board (no school, no Field Guide link).
      const boards = "SELECT id FROM board_boards WHERE name = ANY($1) OR (name = 'Cloudflower' AND school_name = 'Cloudflower' AND fg_school_id IS NULL)";
      await q(`UPDATE board_meetings SET minutes_status = 'draft' WHERE minutes_status = 'approved' AND board_id IN (${boards})`, [[BOARD_NAME, STARTUP_BOARD_NAME]]);
      await q(`DELETE FROM board_boards WHERE id IN (${boards})`, [[BOARD_NAME, STARTUP_BOARD_NAME]]);
      await q("DELETE FROM facilities_projects WHERE name = $1", [`${STARTUP}: space search`]).catch(() => {});
    });
    const ids = old.map((s) => s.id);
    if (ids.length) {
      await pool.query("UPDATE workflow_instance_workflows SET deleted_at = now() WHERE school_id = ANY($1) AND deleted_at IS NULL", [ids]);
      await pool.query("UPDATE school_relationships SET deleted_at = now() WHERE school_id = ANY($1) AND deleted_at IS NULL", [ids]);
      await pool.query("UPDATE schools SET deleted_at = now() WHERE id = ANY($1)", [ids]);
    }
    await pool.query("UPDATE people SET deleted_at = now() WHERE email LIKE '%.demo@example.org' AND deleted_at IS NULL");
    return old.length;
  }
  await part("removed earlier demo schools", async () => String(await removeDemo()));
  if (removeOnly) return result();

  // ---------- schools, people and journeys (MyWildflower's own tables) ----------
  async function definition(recurring: boolean) {
    const r = await pool.query(
      `SELECT d.id FROM workflow_definition_workflows d
        WHERE d.deleted_at IS NULL AND d.recurring IS ${recurring ? "TRUE" : "NOT TRUE"} AND d.published_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM workflow_definition_workflows n WHERE n.previous_version_id = d.id AND n.deleted_at IS NULL)
          AND EXISTS (SELECT 1 FROM workflow_instance_workflows w WHERE w.definition_id = d.id AND w.deleted_at IS NULL)
        ORDER BY (SELECT count(*) FROM workflow_instance_workflows w WHERE w.definition_id = d.id AND w.deleted_at IS NULL) DESC LIMIT 1`);
    if (!r.rows[0]) throw new Error(`no published ${recurring ? "open school checklist" : "startup journey"} definition found`);
    return r.rows[0].id as number;
  }
  // The two IDs are fixed fixtures from Field Guide scripts/dev-demo/mywildflower-demo-schools.sql.
  // Set the link on the newly created school itself, even when the development
  // workspace is asleep. Never derive a shared search from a board or a name.
  const demoIds = { open: "d3e30000-0000-4000-8000-0000000000c1", startup: "d3e30000-0000-4000-8000-0000000000c2" };
  async function makeSchool(name: string, status: string, fgSchoolId: string) {
    const school = await rec.transaction(opts, async (db) => rec.insert(db, opts, "schools", {
      name, status, affiliated: true, governance_type: "Non-Profit", external_identifier: await rec.newExternalId(db, "schools"),
    }));
    await pool.query("UPDATE schools SET fg_school_id = $2 WHERE id = $1 AND fg_school_id IS NULL", [school.id, fgSchoolId]);
    await rec.transaction(opts, (db) => rec.saveAddress(db, opts, "School", school.id, { city: "Minneapolis", state: "MN", zip: "55406", country: "United States" })).catch(() => {});
    return school;
  }
  async function relate(school: any, person: any, role: string, start: string) {
    await rec.transaction(opts, async (db) => {
      const sr = await rec.createRelationship(db, opts, school, person, { start_date: start });
      await rec.addTag(db, opts, "SchoolRelationship", sr.id, "roles", role);
    });
  }
  async function fakePerson(first: string, last: string) {
    const email = `${first.toLowerCase()}.${last.toLowerCase()}.demo@example.org`;
    // An earlier run's made-up person is put back rather than made again (people's email is unique, deleted or not).
    const again = (await pool.query("UPDATE people SET deleted_at = NULL, active = true WHERE email = $1 RETURNING *", [email])).rows[0];
    if (again) return again;
    return rec.transaction(opts, async (db) => rec.insert(db, opts, "people", {
      first_name: first, last_name: last, email, active: true, external_identifier: await rec.newExternalId(db, "people"),
    }));
  }
  // A new workflow is hidden until shown; the school's home page and menu only list shown ones.
  async function showWorkflow(id: number) {
    await pool.query("UPDATE workflow_instance_workflows SET visible = true WHERE id = $1", [id]);
  }
  async function completeFirstProcesses(workflowId: number, count: number) {
    // Milestones are done in an order the journey allows: each pass finishes the ones whose prerequisites are done.
    const procs = (await pool.query("SELECT id FROM workflow_instance_processes WHERE workflow_id = $1 AND deleted_at IS NULL ORDER BY position, id", [workflowId])).rows;
    let steps = 0, done = 0;
    const finished = new Set<number>();
    for (let pass = 0; pass < 10 && done < count; pass++) {
      const before = done;
      for (const p of procs) {
        if (done >= count || finished.has(p.id)) continue;
        if ((await rec.transaction(opts, (db) => unmetPrerequisites(db, p.id))).length) continue;
        const s = (await pool.query("SELECT * FROM workflow_instance_steps WHERE process_id = $1 AND deleted_at IS NULL ORDER BY position", [p.id])).rows;
        for (const step of s) { await rec.transaction(opts, (db) => completeStep(db, opts, step, me.id)); steps++; }
        finished.add(p.id); done++;
      }
      if (done === before) break;
    }
    return steps;
  }

  await part("schools", async () => {
    open = await makeSchool(OPEN, "Open", demoIds.open);
    startup = await makeSchool(STARTUP, "Emerging", demoIds.startup);
    return `${open.external_identifier}, ${startup.external_identifier}`;
  });
  if (!open || !startup) return result();
  const OPEN_KEY = String(open.external_identifier), START_KEY = String(startup.external_identifier);

  await part("people", async () => {
    await relate(open, me, ROLES.TL, `${thisFall - 2}-07-01`);
    await relate(startup, me, ROLES.ETL, daysFromNow(-120));
    const co = await fakePerson("Rosa", "Lindqvist");
    await relate(open, co, ROLES.TL, `${thisFall - 2}-07-01`);
    const partner = await fakePerson("Amara", "Okafor");
    await relate(startup, partner, ROLES.ETL, daysFromNow(-120));
    return "you + 1 made-up teacher leader at each school";
  });
  await part("open school checklist", async () => {
    const def = await definition(true);
    const r = await rec.transaction(opts, (db) => createWorkflowForSchool(db, opts, def, OPEN_KEY));
    await showWorkflow(r.workflow.id);
    const items = (await pool.query("SELECT id FROM workflow_instance_processes WHERE workflow_id = $1 AND deleted_at IS NULL AND due_date < now() ORDER BY due_date LIMIT 12", [r.workflow.id])).rows;
    let steps = 0;
    for (const p of items.slice(0, 8)) {
      for (const step of (await pool.query("SELECT * FROM workflow_instance_steps WHERE process_id = $1 AND deleted_at IS NULL", [p.id])).rows) {
        await rec.transaction(opts, (db) => completeStep(db, opts, step, me.id)); steps++;
      }
    }
    return `${steps} steps done on past-due items; the rest open`;
  });
  await part("startup journey", async () => {
    const def = await definition(false);
    const r = await rec.transaction(opts, (db) => createWorkflowForSchool(db, opts, def, START_KEY));
    await showWorkflow(r.workflow.id);
    return `${await completeFirstProcesses(r.workflow.id, 6)} steps done in the first milestones`;
  });

  // ---------- the open school: profile, plan, gifts ----------
  const openProfile = {
    kind: "Independent", program: "Primary class: 3 to 6 years", capacity: 24, firstYear: thisFall - 2, enrollmentByYear: [14, 20, 24, 24, 24],
    dayHours: "8:30 to 3:00, Monday to Friday", beforeCare: "7:30 to 8:30, about a third of students", afterCare: "3:00 to 5:30, about half of students",
    programOptions: "Five full days, or five mornings (8:30 to 12:00) for the youngest. About 4 children on mornings.", vacationCare: "Four weeks of summer camp in June, about 12 children.",
    ratios: "1 adult to 10 children, never more than 20 in the room", staffTeacherLeaders: 2, staffAssistants: 1, staffBeforeAfter: 1,
    staffSchedule: "Teacher leaders 8:00 to 4:00. Assistant 8:30 to 3:30. Before and after care staff 7:30 to 8:30 and 3:00 to 5:30.",
    staffByYear: [["Teacher leaders", 1.5, 2, 2, 2], ["Assistants", 0.5, 1, 1, 1], ["Before and after care staff", 0.5, 0.5, 0.75, 0.75]],
    salaryTL1: 52000, salaryTL2: 52000,
    salaryThoughts: "Same pay for both teacher leaders, with a step each year.", salaryAssistant: 36000, hourlyRate: 19,
    mixFull: 55, mixModerate: 25, mixReduced: 20, hudLowIncome: 87000, subsidyPerStudent: 9000,
    subsidies: "About a quarter of families use the state's child care assistance program; payments arrive monthly.",
    tuitionFull: 15600, tuitionModerate: 11000, tuitionReduced: 6500, feeBefore: 1800, feeAfter: 3600, feeSummer: 900,
    sqftIndoor: 35, sqftOutdoor: 75, rentPerSqft: 18, rentMonthsBefore: 2,
    payrollTaxPct: 14, otherCostPerStudent: 2400, startupCosts: 45000,
  };
  let adoptedId: string | null = null;
  await part("founding plan (open school)", async () => { await plan.saveExercises(who, OPEN_KEY, { answers: openProfile, schoolName: OPEN }); return `${Object.keys(openProfile).length} answers`; });
  await part("annual plan", async () => {
    const v = await plan.createVersion(who, { schoolKey: OPEN_KEY, schoolName: OPEN, fiscalYear: thisFall, from: "exercises", name: `${thisFall}-${String((thisFall + 1) % 100).padStart(2, "0")} budget` });
    await plan.recordDecision(who, v.id, { scope: "budget", decision: "approved", approvedOn: `${thisFall}-06-12`, note: "Approved at the June board meeting" });
    adoptedId = v.id;
    const next = await plan.createVersion(who, { from: v.id, fiscalYear: thisFall + 1, name: "Next year: add a summer program" });
    await plan.createVersion(who, { from: next.id, name: "Next year: second assistant" });
    return "this year's budget adopted, two scenarios for next year";
  });
  await part("gifts", async () => {
    const list = [
      [`${thisFall}-09-15`, "The Halvorsen family", "individual", "Fall appeal", 500, false, ""],
      [`${thisFall}-10-02`, "Lake Street Community Fund", "institution", "", 5000, true, "Outdoor classroom"],
      [`${thisFall}-10-20`, "Priya and Sam Patel", "individual", "Fall appeal", 250, false, ""],
      [`${thisFall}-11-10`, "Anonymous", "individual", "Give to the Max Day", 1200, false, ""],
      [`${thisFall}-11-14`, "Minnehaha Rotary", "institution", "Give to the Max Day", 1500, false, ""],
      [`${thisFall}-12-01`, "Grandparents' circle", "individual", "Year-end", 800, false, ""],
    ] as const;
    for (const [receivedOn, fromName, source, campaign, amount, restricted, restriction] of list) {
      await gifts.addGift(who, OPEN_KEY, { fiscalYear: thisFall, receivedOn, fromName, source, campaign, amount, restricted, restriction });
    }
    return `${list.length} gifts`;
  });

  // ---------- enrollment ----------
  await part("enrollment", async () => {
    const label = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    const now = label(thisFall), next = label(thisFall + 1);
    const PROGRAM = "Primary class: 3 to 6 years"; // the same name as the annual plan's program
    await enrollment.saveSettings(who, OPEN_KEY, {
      schoolName: OPEN, admissions: "mywildflower", accepting: true, sessions: [now, next], programs: [PROGRAM],
      intro: "Thanks for your interest in Cloudflower! Tell us about your child and we'll be in touch about a visit.",
    });
    // Next fall's families, at every stage.
    const kids = [
      ["Juniper A.", "inquiry", "Lena Ahmed"], ["Theo B.", "inquiry", "Marcus Brown"], ["Ivy C.", "visit", "Dana Chen"],
      ["Milo D.", "applied", "Grace Diaz"], ["Nora E.", "accepted", "Femi Eze"], ["Otis F.", "waitlist", "Hannah Fox"],
      ["Wren G.", "enrolled", "Luis Garcia"], ["Ada H.", "declined", "Kim Ho"],
    ] as const;
    for (const [child, stage, parent] of kids) {
      const first = parent.split(" ")[0].toLowerCase();
      await enrollment.addChild(who, OPEN_KEY, {
        childName: child, stage, program: PROGRAM, session: next,
        birthday: `${thisFall - 2}-0${(child.length % 9) + 1}-15`, heardFrom: "A friend",
        guardian1: { name: parent, email: `${first}.demo@example.org`, phone: "612-555-0100" },
        ...(stage === "visit" ? { visitOn: daysFromNow(5) } : {}),
        ...(stage === "enrolled" ? { startOn: `${thisFall + 1}-09-02` } : {}),
      });
    }
    // This year's enrolled children: 21 of the plan's 24 seats.
    const firsts = ["Ari", "Bea", "Cal", "Dov", "Eli", "Fay", "Gus", "Hal", "Isa", "Jo", "Kai", "Lou", "Mae", "Ned", "Oz", "Pia", "Quin", "Rae", "Sol", "Tia", "Uma"];
    // Two pairs of siblings share a parent, so the Families pages show a family with two children.
    const sibling: Record<number, number> = { 10: 1, 17: 4 };
    for (let i = 0; i < firsts.length; i++) {
      const f = firsts[i], g = firsts[sibling[i] ?? i];
      const c = await enrollment.addChild(who, OPEN_KEY, {
        childName: `${f} ${String.fromCharCode(65 + (i % 26))}.`, stage: "enrolled", program: PROGRAM, session: now,
        // Ages 3 to 5 this fall, so the oldest third age out next year; a few families are less sure about coming back.
        birthday: `${thisFall - 3 - (i % 3)}-0${(i % 9) + 1}-10`, startOn: `${thisFall}-09-03`,
        reenrollPct: [100, 75, 100, 100, 50, 100, 25, 100, 75, 100][i % 10],
        guardian1: { name: `Parent of ${g}`, email: `parent.${g.toLowerCase()}.demo@example.org` },
      });
      // This year's tuition against the plan: most full, some at the two reduced levels, one set amount.
      const level = i === 8 ? "custom" : i % 7 === 0 ? "reduced" : i % 4 === 0 ? "moderate" : "full";
      await tuition.saveTuition(who, c.id, { schoolYear: now, level, annual: level === "custom" ? 9000 : null });
    }
    await tuition.saveBilling(who, OPEN_KEY, { schoolYear: now, installments: 10, firstDue: `${thisFall}-08-01`, dueDay: 1, deposit: 500, lateFee: 25, lateAfterDays: 10, siblingPct: 10 });
    // Last week's pipeline, so the home page's Enrollment card shows what changed since then.
    await asSystem((q) => q(`INSERT INTO enrollment_snapshots (school_key, year_label, taken_on, numbers) VALUES ($1, $2, current_date - 7, $3::jsonb)
      ON CONFLICT (school_key, year_label, taken_on) DO UPDATE SET numbers = EXCLUDED.numbers`,
      [OPEN_KEY, next, JSON.stringify({ inquiry: 1, visit: 1, applied: 0, accepted: 1, waitlist: 1, enrolledNext: 0 })]));
    return `${kids.length} families for next fall at every stage, and ${firsts.length} enrolled this year with tuition set`;

  });

  // ---------- staff ----------
  await part("staff", async () => {
    const people = [
      ["Rosa Lindqvist", "Teacher leader, lead guide", "current", `${thisFall - 3}-08-15`, "40"],
      ["Malik Osei", "Assistant guide", "current", `${thisFall - 1}-08-20`, "35"],
      ["June Park", "Assistant guide", "current", `${thisFall}-08-18`, "25"],
      ["Tess Moreau", "Aftercare", "current", `${thisFall}-09-02`, "15"],
      ["Owen Hart", "Assistant guide", "former", `${thisFall - 3}-08-15`, null],
    ] as const;
    const ids: string[] = [];
    for (const [name, role, status, startOn, hours] of people) {
      const r = await staff.addStaff(who, OPEN_KEY, { name, role, status, startOn, hours, endOn: status === "former" ? `${thisFall}-06-10` : null });
      ids.push(r.id);
    }
    await staff.savePayroll(who, OPEN_KEY, { system: "gusto" });
    const room = "Primary class: 3 to 6 years";
    const cells: Record<string, string[]> = {};
    for (const d of staff.DAYS) {
      cells[`${room}|morning|${d}`] = [ids[0], ids[1]];
      cells[`${room}|afternoon|${d}`] = d === "fri" ? [ids[2], ids[3]] : [ids[1], ids[2], ids[3]];
    }
    await staff.saveSchedule(who, OPEN_KEY, {
      classrooms: [room],
      shifts: [{ key: "morning", label: "Morning", start: "07:30", end: "12:30" }, { key: "afternoon", label: "Afternoon", start: "12:30", end: "17:30" }],
      cells,
    });
    const applicants = [
      ["Ines Duarte", "Assistant guide", "applied", "Job board"], ["Ben Ko", "Assistant guide", "screening", "Referral"],
      ["Sasha Ruiz", "Lead guide (next fall)", "interview", "Montessori training center"], ["Lee Adams", "Aftercare", "references", "A parent"],
    ] as const;
    for (const [name, role, stage, source] of applicants) {
      await staff.addCandidate(who, OPEN_KEY, {
        name, role, stage, source, ...(stage === "interview" ? { interviewOn: daysFromNow(3) } : {}),
        ...(stage === "references" ? { refs: [{ name: "Former director", relationship: "Supervisor", done: true }, { name: "Co-teacher", relationship: "Colleague", done: false }] } : {}),
      });
    }
    return `${people.length} staff, a weekly schedule, Gusto for payroll, and ${applicants.length} applicants`;
  });

  // ---------- roles ----------
  await part("roles", async () => {
    // You and Rosa divide the roles; you join the staff list for that.
    const list = (await staff.listStaff(who, OPEN_KEY)).staff;
    const rosa = list.find((x) => x.name === "Rosa Lindqvist")!;
    const malik = list.find((x) => x.name === "Malik Osei");
    const you = await staff.addStaff(who, OPEN_KEY, { name: who.name || email, role: "Teacher leader, lead guide", startOn: `${thisFall - 2}-08-15`, hours: "40" });
    const { added } = await roles.addRoles(who, OPEN_KEY, { fromCatalog: roles.ROLE_NAMES });
    await roles.saveSettings(who, OPEN_KEY, { people: [you.id, rosa.id], reviewedOn: `${thisFall}-08-12`, reviewNotes: "Roles retreat before the year started." });
    // What each of you said: you lean to money and families, Rosa to the building and the classroom side.
    const wish: Record<string, [string, string]> = {
      "Admissions and enrollment": ["want", "glad"], Finance: ["want", "rather_not"], Fundraising: ["glad", "grow"], "Family engagement": ["want", "glad"],
      Facility: ["rather_not", "want"], Licensing: ["glad", "want"], "Health and safety": ["glad", "want"], "Curriculum and program": ["glad", "want"],
      "People and HR": ["grow", "glad"], Board: ["want", "glad"], "Communications and marketing": ["grow", "glad"], Technology: ["rather_not", "glad"],
    };
    for (const r of added) {
      const w = wish[r.name];
      if (!w) continue;
      await roles.setPref(who, OPEN_KEY, r.id, { personKey: you.id, rating: w[0] });
      await roles.setPref(who, OPEN_KEY, r.id, { personKey: rosa.id, rating: w[1] });
    }
    const { suggestions } = await roles.suggestHolders(who, OPEN_KEY, {});
    // Leave two roles open, so "Suggest holders" has something to do.
    const leaveOpen = new Set(["Food", "Student support"]);
    const chosen = suggestions.filter((x) => !leaveOpen.has(x.role));
    await roles.assign(who, OPEN_KEY, { assignments: chosen.map((x) => ({ roleId: x.roleId, personKey: x.person.key })) });
    // Held since the August retreat, not since the moment the demo was made.
    for (const x of chosen) await roles.saveRole(who, OPEN_KEY, x.roleId, { heldSince: `${thisFall}-08-12` });
    const by = new Map(added.map((r) => [r.name, r.id]));
    await roles.saveRole(who, OPEN_KEY, by.get("Admissions and enrollment")!, { supporters: [rosa.id], involve: "Copies Rosa on every family email; we decide admissions together at Tuesday's meeting." });
    await roles.saveRole(who, OPEN_KEY, by.get("Finance")!, { supporters: [rosa.id], involve: "Monthly cash flow check-in with Rosa; asks her advice before any spending over $1,000.", heldSince: `${thisFall - 2}-08-15` });
    if (malik) await roles.saveRole(who, OPEN_KEY, by.get("Health and safety")!, { supporters: [malik.id], involve: "Malik restocks first aid kits; fire drills on the calendar each month." });
    return `${added.length} roles from Wildflower's list, wishes from you and Rosa, holders set, 2 left open`;
  });

  // ---------- Support@ ----------
  await part("filings", async () => {
    // The open school has filed everything it needed; the startup school is incorporated and waiting on its EIN.
    const y = thisFall - 3;
    const open: Array<[string, Record<string, unknown>]> = [
      ["incorporation", { status: "approved", filedOn: `${y - 1}-11-04`, approvedOn: `${y - 1}-11-09`, number: "DEMO-INC-4471" }],
      ["ein", { status: "approved", filedOn: `${y - 1}-11-16`, approvedOn: `${y - 1}-11-16`, number: "00-0000000" }],
      ["exemption", { status: "approved", route: "group", filedOn: `${y}-01-12`, approvedOn: `${y}-03-02`, note: "Added to the Wildflower group exemption." }],
      ["charity", { status: "approved", filedOn: `${y}-03-20`, approvedOn: `${y}-04-02`, number: "DEMO-CH-118", expiresOn: `${thisFall + 1}-06-30` }],
      ["employer", { status: "approved", filedOn: `${y}-06-01`, approvedOn: `${y}-06-15`, number: "WH 0000000 / UI 0000000" }],
      ["license", { status: "approved", filedOn: `${y}-04-10`, approvedOn: `${y}-08-01`, number: "DEMO-LIC-2290", expiresOn: `${thisFall + 1}-07-31` }],
      ["subsidy", { status: "approved", filedOn: `${y}-08-05`, approvedOn: `${y}-09-01`, number: "DEMO-PROV-31" }],
      ["prek", { status: "not_needed", note: "The city's pre-K program doesn't fund toddler and primary programs like ours." }],
    ];
    // Wildflower confirmed both names (no incorporation before that). Set directly: the demo's runner may not be on the support team.
    for (const [key, schoolName, confirmed] of [[OPEN_KEY, OPEN, `${y - 1}-10-20`], [START_KEY, STARTUP, `${thisFall}-09-15`]] as const) {
      const w = await worksheets.start(who, { schoolKey: key, schoolName, kind: "name-proposal" });
      await asSystem((q) => q("UPDATE platform.school_worksheets SET answers = answers || $2::jsonb, status = 'done', confirmed_name = $3, confirmed_on = $4, confirmed_by = $5 WHERE id = $1",
        [w.worksheet.id, JSON.stringify({ finalName: schoolName }), schoolName, confirmed, email]));
    }
    await filings.setState(who, OPEN_KEY, { state: "MN" });
    for (const [k, r] of open) await filings.recordFiling(who, OPEN_KEY, k, r);
    await filings.setState(who, START_KEY, { state: "MN" });
    await filings.saveAnswers(who, START_KEY, "incorporation", { answers: { registeredAgent: "Ada Demo, 100 Demo Street, Saint Paul MN" } });
    await filings.recordFiling(who, START_KEY, "incorporation", { status: "approved", filedOn: `${thisFall}-10-01`, approvedOn: `${thisFall}-10-03`, number: "DEMO-INC-9902" });
    await filings.recordFiling(who, START_KEY, "ein", { status: "preparing" });
    return `${open.length} for the open school, 2 for the startup school`;
  });
  await part("Support@ requests", async () => {
    const a = await support.createRequest(who, { schoolKey: OPEN_KEY, schoolName: OPEN, topic: "bookkeeping", title: "How do we record a restricted grant?", body: "We got $5,000 from the Lake Street Community Fund for our outdoor classroom. Which account does it go in, and how do we show it's restricted?" });
    await support.createRequest(who, { schoolKey: OPEN_KEY, schoolName: OPEN, topic: "facilities", title: "Landlord wants to raise rent 12%", body: "Our lease renews in June and the landlord proposed a 12% increase. Is that normal, and how should we respond?" });
    await support.createRequest(who, { schoolKey: START_KEY, schoolName: STARTUP, topic: "startup", title: "Which comes first: EIN or incorporation?", body: "We're about to file. Do we need our articles of incorporation before applying for an EIN?" });
    return `3 requests (one is Ask a bookkeeper: ${a.id.slice(0, 8)})`;
  });

  // ---------- board ----------
  await part("board", async () => {
    // A board is its school's: it takes the school's Field Guide id (made directly; the database adds its creator as a manager).
    const school = await demoSchoolId(OPEN, demoIds.open);
    const [row] = await asSystem((q) => q<{ id: string }>(
      "INSERT INTO board_boards (name, school_name, creator_email, creator_name, created_by, fg_school_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [BOARD_NAME, OPEN, email, who.name, who.userId, school.id]));
    const boardId = row.id;

    // School facts come from Field Guide when the school is there.
    const facts = school.inFieldGuide ? {} : { state: "MN", stage: "open", firstSchoolYear: thisFall - 2, fiscalYearStartMonth: 7 };
    await board.updateBoard(actor, boardId, { ...facts, kind: "independent", quorumNumber: 3, termYears: 2, minDirectors: 3, maxDirectors: 9, timeZone: "America/Chicago" });
    const members = [
      ["Rosa Lindqvist", "rosa.lindqvist.demo@example.org", "teacher_leader", null],
      ["Helen Park", "helen.park.demo@example.org", "director", "chair"],
      ["David Osei", "david.osei.demo@example.org", "director", "treasurer"],
      ["Maria Santos", "maria.santos.demo@example.org", "director", "secretary"],
      ["Tom Becker", "tom.becker.demo@example.org", "director", null],
    ] as const;
    for (const [name, mail, kind, officer] of members) {
      await board.addMember(actor, boardId, { name, email: mail, kind, officer, voting: true, status: "active", access: kind === "teacher_leader" ? "manage" : "view", termStart: `${thisFall - 1}-07-01`, termEnd: `${thisFall + 1}-06-30` }).catch((e: any) => { if (!/already/i.test(e.message)) throw e; });
    }
    await board.planSchoolYear(actor, boardId, thisFall).catch(() => {});
    const past: any = await board.createMeeting(actor, boardId, { title: "November board meeting", meetsOn: daysFromNow(-25), startTime: "18:30", location: "School, main room", kind: "regular", defaultAgenda: true });
    const pastId = past.id ?? past.meeting?.id;
    await board.updateMeeting(actor, boardId, pastId, { status: "held", minutesStatus: "approved", minutes: "Quorum present (4 of 5). Approved October minutes. Reviewed the fall appeal ($2,950 so far) and enrollment for next year (8 families in the pipeline). Treasurer reported the books reconciled through October.", booksReconciledThrough: daysFromNow(-45) }, { allowApprove: true }).catch(() => {});
    const nextM: any = await board.createMeeting(actor, boardId, { title: "January board meeting", meetsOn: daysFromNow(30), startTime: "18:30", location: "School, main room", kind: "regular", defaultAgenda: true });
    const nextId = nextM.id ?? nextM.meeting?.id;
    await board.saveResolution(actor, boardId, { title: "Adopt next year's tuition schedule", body: "Resolved, that the board adopts the tuition schedule for next school year as presented: full tuition $16,100, moderately reduced $11,400, significantly reduced $6,800.", method: "meeting", meetingId: nextId });
    await board.saveAction(actor, boardId, { title: "Send the year-end appeal letter", owner: "Helen Park", dueOn: daysFromNow(7) });
    await board.saveAction(actor, boardId, { title: "Get two quotes for liability insurance renewal", owner: "David Osei", dueOn: daysFromNow(40) });
    return "5 members, a past meeting with approved minutes, an upcoming one with a resolution, 2 actions";
  });

  // ---------- the startup school ----------
  await part("founding plan (startup school)", async () => {
    const answers = { kind: "Independent", program: "Toddler community: 12/15 months to 3 years", capacity: 12, firstYear: thisFall + 1, enrollmentByYear: [8, 12, 12], dayHours: "8:00 to 4:00", ratios: "1 adult to 4 toddlers", tuitionFull: 21000 };
    await plan.saveExercises(who, START_KEY, { answers, schoolName: STARTUP });
    return `${Object.keys(answers).length} answers (half done)`;
  });
  await part("board (startup school)", async () => {
    // MyWildflower finds a school's Field Guide record through its board, so the startup school gets one too (no
    // members or meetings yet); without it, its Startup Journey milestones and filings never reach Field Guide.
    const school = await demoSchoolId(STARTUP, demoIds.startup);
    const [row] = await asSystem((q) => q<{ id: string }>(
      "INSERT INTO board_boards (name, school_name, creator_email, creator_name, created_by, fg_school_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [STARTUP_BOARD_NAME, STARTUP, email, who.name, who.userId, school.id]));

    const facts = school.inFieldGuide ? {} : { state: "MN", stage: "new", firstSchoolYear: thisFall + 1, fiscalYearStartMonth: 7 };
    await board.updateBoard(actor, row.id, { ...facts, kind: "independent", timeZone: "America/Chicago" });
    return "made, with you as manager";
  });
  await part("facilities project", async () => {
    const p: any = await facilities.createProject(who.userId, { name: `${STARTUP}: space search`, sample: true, schoolName: STARTUP }, "web");
    return p?.id ? "made from the toolkit's sample" : "made";
  });

  // ---------- Field Guide ----------
  // Staging's Field Guide is the Field Guide development workspace (docs/staging.md), which keeps two demo schools of
  // the same names; each demo board is that school's board (its id is the school's). Only reads are sent here.
  if (fieldGuideConfigured() && fgMisses.length) problems.push(`The Field Guide demo for ${fgMisses.join(" or ")} was unavailable. Its development ID is reserved for the school and board.`);

  return result();

  /** Check availability for the sample board facts without changing the identity. */
  async function demoSchoolId(name: string, id: string): Promise<{ id: string; inFieldGuide: boolean }> {
    if (fieldGuideConfigured()) {
      try {
        const found = await fieldGuide<{ schools: Array<{ id: string; name: string }> }>("GET", `/schools?q=${encodeURIComponent(name)}`);
        const match = (found?.schools ?? []).filter((x) => x.name === name && x.id === id);
        if (match.length === 1) return { id: match[0].id, inFieldGuide: true };
      } catch { /* treated as not found */ }
      fgMisses.push(name);
    }
    return { id, inFieldGuide: false };
  }

  function result(): DemoResult {
    return { done, problems, schools: open && startup ? [{ id: String(open.external_identifier), name: OPEN }, { id: String(startup.external_identifier), name: STARTUP }] : [] };
  }
}
