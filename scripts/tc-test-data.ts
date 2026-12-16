#!/usr/bin/env -S npx tsx
// Made-up families in a TEST Transparent Classroom school, to try the TC sync end to end (staging only). It uses the
// TC connection the demo school "Cloudflower Montessori (demo)" already has (Families > Settings), and refuses unless
// that TC school's name has "Cloudflower" in it, or you name the TC school exactly with --tc-school.
//
//   npx tsx scripts/tc-test-data.ts                 show what it would make, and the TC school's classrooms (writes nothing)
//   npx tsx scripts/tc-test-data.ts --go            make them
//   npx tsx scripts/tc-test-data.ts --go --classroom 1234   the TC classroom accepted children join (default: the first)
//   --template 55     the application template, when the school has more than one (the dry run lists form templates)
//   --program "Primary (3-6y): Full Day"   the program value (default: the one on the school's latest application)
//   --students 10     instead of the six families, make N children enrolled this year in --classroom (ages 3, 4 and 5)
//
// What TC's API lets it make: online applications (with notifications silenced), and accepting some of them into a
// classroom, which makes the child and parent records in TC. TC's API can't make classrooms, sessions, observations,
// lessons or conference reports, can't set an application to Offered or In Waitlist, and can't delete anything: do those
// by hand in TC. Every made-up name ends in "Testkid" or "Testparent" and every email is @example.org, so they are easy to
// find and remove. What it made is printed and saved to tc-test-data-made.json.

import { writeFileSync } from "node:fs";
import { isStaging } from "../server/staging";

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] ?? "" : null; };
const fail = (m: string): never => { console.error(`Error: ${m}`); process.exit(1); };
if (!isStaging()) fail("MW_STAGING is not set to 1. Run this in the staging Repl only.");
if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set.");
const go = args.includes("--go");

const { asSystem } = await import("../server/platform/db");
const { open } = await import("../server/platform/tc/crypto");
const base = (process.env.TC_API_BASE_URL?.trim() || "https://www.transparentclassroom.com/api/v1").replace(/\/+$/, "");

const link = (await asSystem((q) => q<{ school_key: string; token_enc: string | null; tc_school_id: string; name: string }>(
  `SELECT l.school_key, l.token_enc, l.tc_school_id, s.name FROM tc_links l
     JOIN mywildflower.schools s ON s.external_identifier::text = l.school_key
    WHERE s.name = 'Cloudflower Montessori (demo)' AND s.deleted_at IS NULL`)))[0]
  ?? fail("Cloudflower Montessori (demo) has no Transparent Classroom connection. Connect it in its Families settings first.");
const token = (link.token_enc ? open(link.token_enc) : null)
  ?? fail("Cloudflower's TC connection isn't the school's own token, or can't be read. Connect it again with the school's own sign-in or token.");

async function tc(method: "GET" | "POST", path: string, body?: unknown) {
  const r = await fetch(`${base}/${path}`, {
    method,
    headers: { "X-TransparentClassroomToken": token, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`TC ${method} ${path} said ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// Safety: only a test school.
const schools: any[] = await tc("GET", "schools.json");
const school = schools.find((s) => Number(s.id) === Number(link.tc_school_id)) ?? fail("The connected TC school isn't in the token's list of schools.");
const named = opt("--tc-school");
if (named !== null ? school.name !== named : !/cloudflower/i.test(String(school.name)))
  fail(`The connected TC school is "${school.name}". This only writes to a test school with "Cloudflower" in its name, or the one you name exactly with --tc-school "<name>".`);

const classrooms: any[] = await tc("GET", "classrooms.json");
const sessions: any[] = await tc("GET", "sessions.json").catch(() => []);
const today = new Date().toISOString().slice(0, 10);
const current = sessions.find((s) => s.current) ?? null;
const next = sessions.filter((s) => String(s.start_date ?? "") > today).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))[0] ?? null;
console.log(`TC school: ${school.name} (id ${school.id})`);
console.log(`Classrooms: ${classrooms.map((c) => `${c.name} [${c.level}] id ${c.id}`).join("; ") || "none"}`);
console.log(`Sessions: ${sessions.map((s) => `${s.name}${s.current ? " (current)" : ""} id ${s.id}`).join("; ") || "none"}`);

// What the school's own applications look like: field names (no values, except the program and session), so the made-up
// ones match its form. TC's submit takes the form's field names; a wrong shape can come back as a 500.
const apps: any[] = await tc("GET", "online_applications.json").catch(() => []);
const latest = apps.length ? await tc("GET", `online_applications/${apps[apps.length - 1].id}.json`).catch(() => null) : null;
const flat = (o: any, pre = ""): Record<string, unknown> => Object.entries(o ?? {}).reduce((acc, [k, v]) =>
  (v && typeof v === "object" && !Array.isArray(v) ? { ...acc, ...flat(v, `${pre}${k}.`) } : { ...acc, [`${pre}${k}`]: v }), {} as Record<string, unknown>);
const latestFields = flat(latest?.fields);
console.log(`Applications already there: ${apps.length}. Latest one's fields: ${Object.keys(latestFields).join(", ") || "none to look at"}`);
if (latest) console.log(`  its type: ${latest.type ?? "?"}, program: ${JSON.stringify(latestFields.program ?? null)}, session: ${JSON.stringify(latestFields.session ?? latestFields.session_id ?? null)}`);
const templates: any[] = await tc("GET", "form_templates.json").catch(() => []);
console.log(`Form templates: ${templates.map((t) => `${t.name} id ${t.id}`).join("; ") || "none"}`);
const program = opt("--program") ?? (typeof (latestFields.program ?? latestFields.Program) === "string" ? String(latestFields.program ?? latestFields.Program) : null);
const labels = Object.keys(latestFields).some((k) => /^Child Name\./.test(k));
console.log(`Field style: ${labels ? "the school's labels (Child Name, Parent1 Email, ...)" : "TC's example (child_name, mother_email, ...)"}`);
const templateId = opt("--template");
// Test applications already in TC, by the child's first name. TC's list doesn't always carry names, so read the newest
// applications' details (the test ones are recent).
async function findTestkids() {
  const list: any[] = await tc("GET", "online_applications.json").catch(() => []);
  const found = new Map<string, { id: number; state: string }>();
  const recent = list.filter((a) => a && Number(a.id)).sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 30);
  for (const a of recent) {
    const d = await tc("GET", `online_applications/${Number(a.id)}.json`).catch(() => null);
    const ff = flat(d?.fields);
    const last = String(ff["Child Name.last"] ?? ff["child_name.last"] ?? a.last_name ?? "");
    const first = String(ff["Child Name.first"] ?? ff["child_name.first"] ?? a.first_name ?? "");
    if (last === "Testkid" && first && !found.has(first)) found.set(first, { id: Number(a.id), state: String(d?.state ?? a.state ?? "") });
  }
  return found;
}
const existing = await findTestkids();
const already = new Set(existing.keys());
existing.forEach((v, k) => console.log(`  found in TC: ${k} Testkid, application ${v.id}, ${v.state || "state unknown"}`));

const y = new Date().getFullYear();
// --students N: N children enrolled this year in the classroom instead (ages 3, 4 and 5 in turn, no parents).
const STUDENT_NAMES = ["Hal", "Ivy", "Jun", "Kai", "Liv", "Max", "Nia", "Oli", "Pia", "Rex", "Sol", "Tia", "Uma", "Vic", "Wes"];
const studentCount = Math.min(Number(opt("--students") ?? 0) || 0, STUDENT_NAMES.length);
const STUDENTS = Array.from({ length: studentCount }, (_, i) => ({
  child: [STUDENT_NAMES[i], "Testkid"], born: `${y - 3 - (i % 3)}-0${1 + (i % 6)}-1${i % 9}`, gender: i % 2 ? "Male" : "Female",
  parent: [`${STUDENT_NAMES[i]}parent`, "Testparent"], accept: true, session: current,
}));
const FAMILIES = studentCount ? STUDENTS : [
  { child: ["Ada", "Testkid"], born: `${y - 4}-03-04`, gender: "Female", parent: ["Pat", "Testparent"], accept: true, session: current },
  { child: ["Ben", "Testkid"], born: `${y - 5}-09-12`, gender: "Male", parent: ["Jo", "Testparent"], accept: true, session: current },
  { child: ["Cleo", "Testkid"], born: `${y - 3}-06-20`, gender: "Female", parent: ["Sam", "Testparent"], accept: true, session: current },
  { child: ["Dev", "Testkid"], born: `${y - 4}-11-02`, gender: "Male", parent: ["Lee", "Testparent"], accept: true, session: next ?? current },
  { child: ["Eli", "Testkid"], born: `${y - 3}-01-15`, gender: "Male", parent: ["Kim", "Testparent"], accept: false, session: next ?? current },
  { child: ["Fay", "Testkid"], born: `${y - 3}-08-30`, gender: "Female", parent: ["Ari", "Testparent"], accept: false, session: next ?? current },
];
// Accept into the classroom, and into the application's session when TC takes one (it keeps the child in this year's class).
async function accept(appId: number, session: any) {
  try { return await tc("POST", `online_applications/${appId}/accept_application.json`, { classroom_id: Number(classroomId), ...(session ? { session_id: Number(session.id) } : {}) }); }
  catch (e: any) {
    if (!session || !/ 4\d\d:/.test(String(e.message))) throw e;
    return tc("POST", `online_applications/${appId}/accept_application.json`, { classroom_id: Number(classroomId) });
  }
}
const classroomId = opt("--classroom") ?? (classrooms[0] ? String(classrooms[0].id) : null);
for (const f of FAMILIES) if (already.has(f.child[0])) console.log(`  already in TC, skipped: ${f.child.join(" ")}`); else console.log(`  ${go ? "making" : "would make"}: ${f.child.join(" ")} (born ${f.born}), parent ${f.parent.join(" ")} <${f.parent[0].toLowerCase()}.testparent@example.org>, ${f.accept ? `accepted into classroom ${classroomId ?? "?"}` : "left as Submitted"}${f.session ? `, session ${f.session.name}` : ""}`);
if (!go) { console.log("\nNothing written. Add --go to make them."); process.exit(0); }
if (FAMILIES.some((f) => f.accept) && !classroomId) fail("Make a classroom in TC first (the API can't), then run again.");

const made: any[] = [];
// Test applications already there that should be accepted and aren't yet: accept them now (nothing new is made for them).
for (const f of FAMILIES) {
  const e = existing.get(f.child[0]);
  if (!e) continue;
  const row: any = { application: e.id, child: f.child.join(" "), state: e.state };
  if (f.accept && /submitted|waitlist|offered/i.test(e.state)) {
    try { const r = await accept(e.id, f.session); row.accepted = true; row.childId = r?.child_id ?? r?.child?.id ?? null; }
    catch (err: any) { row.acceptError = err.message; }
  }
  made.push(row);
  console.log(`  already there ${JSON.stringify(row)}`);
}
// Ways templates name the first parent: [first name, last name, email].
const PARENT_STYLES: string[][] = (labels ? ["Parent1", "Parent 1", "Mother", "Parent", "Guardian1", "Guardian 1", "Father"] : ["mother", "parent1", "father", "parent"])
  .map((p) => labels ? [`${p} Name.first`, `${p} Name.last`, `${p} Email`] : [`${p}_name.first`, `${p}_name.last`, `${p}_email`]);
let parentStyle: string[] | null = null;
const save = () => writeFileSync("tc-test-data-made.json", JSON.stringify({ tcSchool: school.name, at: new Date().toISOString(), made }, null, 2));
const mdy = (iso: string) => { const [yy, mm, dd] = iso.split("-").map(Number); return `${mm}/${dd}/${yy}`; };
for (const f of FAMILIES) {
  if (already.has(f.child[0])) continue;
  // In the school's own form's style when its applications use labels ("Child Name"), else in the style of TC's example
  // (session id, dotted name parts). Dates M/D/YYYY.
  const email = `${f.parent[0].toLowerCase()}.testparent@example.org`;
  const child: Record<string, string | number> = labels ? {
    "Child Name.first": f.child[0], "Child Name.last": f.child[1], "Child Birth Date": mdy(f.born), "Child Gender": f.gender,
    ...(program ? { Program: program } : {}), ...(f.session ? { Session: f.session.name } : {}),
  } : {
    "child_name.first": f.child[0], "child_name.last": f.child[1], child_birth_date: mdy(f.born), child_gender: f.gender[0],
    ...(program ? { program } : {}), ...(f.session ? { session: Number(f.session.id) } : {}),
  };
  // TC refuses (422, nothing made) any field name the template doesn't have, and templates name the parent differently.
  // Try each way of naming the parent until TC takes one, then keep using it; with none, make the application without
  // a parent. Any other unknown field is left out and said.
  let app: any;
  let done = false;
  const tries = parentStyle ? (parentStyle.length ? [parentStyle] : []) : PARENT_STYLES;
  let attempts = 0;
  const dropped = new Set<string>();
  for (let i = 0; i <= tries.length && !done && attempts++ < 25; i++) {
    const style = tries[i] ?? null;
    const fields: Record<string, string | number> = { ...child, ...(style ? { [style[0]]: f.parent[0], [style[1]]: f.parent[1], [style[2]]: email } : {}) };
    dropped.forEach((k) => delete fields[k]);
    try {
      app = await tc("POST", "online_applications.json", { fields, silence_notifications: true, ...(templateId ? { template_id: Number(templateId) } : {}) });
      done = true; // TC took it (its reply can be empty): never post this family again
      parentStyle = style ?? [];
      if (dropped.size) console.log(`  left out fields the template doesn't have: ${Array.from(dropped).join(", ")}`);
      if (!style) console.log("  the template takes none of the parent field names tried, so the application has no parent");
    } catch (e: any) {
      const unknown = /Unknown fields: ([^"]+?)\.?"/.exec(String(e.message));
      if (!unknown) { save(); fail(`${e.message}\nStopped at ${f.child.join(" ")}. What was made so far is in tc-test-data-made.json.`); }
      const names = unknown![1].split(/,\s*/);
      const parentOnly = style && names.every((n) => style.includes(n));
      if (!parentOnly) {
        if (names.some((n) => /^child/i.test(n))) { save(); fail(`${e.message}\nTC refuses the child's own fields; send me this output. Stopped at ${f.child.join(" ")}.`); }
        names.filter((n) => !(style ?? []).includes(n)).forEach((n) => dropped.add(n));
        if (names.every((n) => !(style ?? []).includes(n))) i--; // retry the same parent style without the others
      }
      if (i >= tries.length) { save(); fail(`${e.message}\nStopped at ${f.child.join(" ")}.`); }
    }
  }
  if (!done) { save(); fail(`TC took none of the tries for ${f.child.join(" ")}; send me this output.`); }
  let appId = Number(app?.id ?? app?.online_application?.id ?? app?.data?.id) || null;
  if (!appId) {
    console.log(`  TC's reply had no application id (${app === null ? "empty reply" : `keys: ${Object.keys(app ?? {}).join(", ")}`}); looking it up`);
    appId = (await findTestkids()).get(f.child[0])?.id ?? null;
  }
  const row: any = { application: appId, child: `${f.child.join(" ")}` };
  if (f.accept && appId) {
    try { const r = await accept(appId, f.session); row.accepted = true; row.childId = r?.child_id ?? r?.child?.id ?? null; }
    catch (e: any) { row.acceptError = e.message; }
  }
  made.push(row);
  console.log(`  made ${JSON.stringify(row)}`);
}
save();
console.log("\nSaved the list to tc-test-data-made.json. Now press Sync now in Cloudflower's Families settings.");
process.exit(0);
