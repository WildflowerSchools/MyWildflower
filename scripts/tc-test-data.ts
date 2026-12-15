#!/usr/bin/env -S npx tsx
// Made-up families in a TEST Transparent Classroom school, to try the TC sync end to end (staging only). It uses the
// TC connection the demo school "Cloudflower Montessori (demo)" already has (Families > Settings), and refuses unless
// that TC school's name has "Cloudflower" in it, or you name the TC school exactly with --tc-school.
//
//   npx tsx scripts/tc-test-data.ts                 show what it would make, and the TC school's classrooms (writes nothing)
//   npx tsx scripts/tc-test-data.ts --go            make them
//   npx tsx scripts/tc-test-data.ts --go --classroom 1234   the TC classroom accepted children join (default: the first)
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

const y = new Date().getFullYear();
const FAMILIES = [
  { child: ["Ada", "Testkid"], born: `${y - 4}-03-04`, gender: "Female", parent: ["Pat", "Testparent"], accept: true, session: current },
  { child: ["Ben", "Testkid"], born: `${y - 5}-09-12`, gender: "Male", parent: ["Jo", "Testparent"], accept: true, session: current },
  { child: ["Cleo", "Testkid"], born: `${y - 3}-06-20`, gender: "Female", parent: ["Sam", "Testparent"], accept: true, session: current },
  { child: ["Dev", "Testkid"], born: `${y - 4}-11-02`, gender: "Male", parent: ["Lee", "Testparent"], accept: true, session: next ?? current },
  { child: ["Eli", "Testkid"], born: `${y - 3}-01-15`, gender: "Male", parent: ["Kim", "Testparent"], accept: false, session: next ?? current },
  { child: ["Fay", "Testkid"], born: `${y - 3}-08-30`, gender: "Female", parent: ["Ari", "Testparent"], accept: false, session: next ?? current },
];
const classroomId = opt("--classroom") ?? (classrooms[0] ? String(classrooms[0].id) : null);
for (const f of FAMILIES) console.log(`  ${go ? "making" : "would make"}: ${f.child.join(" ")} (born ${f.born}), parent ${f.parent.join(" ")} <${f.parent[0].toLowerCase()}.testparent@example.org>, ${f.accept ? `accepted into classroom ${classroomId ?? "?"}` : "left as Submitted"}${f.session ? `, session ${f.session.name}` : ""}`);
if (!go) { console.log("\nNothing written. Add --go to make them."); process.exit(0); }
if (FAMILIES.some((f) => f.accept) && !classroomId) fail("Make a classroom in TC first (the API can't), then run again.");

const made: any[] = [];
for (const f of FAMILIES) {
  const fields: Record<string, string> = {
    "child_name.first": f.child[0], "child_name.last": f.child[1], child_birth_date: f.born, child_gender: f.gender,
    "mother_name.first": f.parent[0], "mother_name.last": f.parent[1], mother_email: `${f.parent[0].toLowerCase()}.testparent@example.org`,
    program: "Primary", ...(f.session ? { session_id: String(f.session.id) } : {}),
  };
  const app = await tc("POST", "online_applications.json", { fields, silence_notifications: true });
  const row: any = { application: app?.id ?? null, child: `${f.child.join(" ")}` };
  if (f.accept && app?.id) {
    try { row.childId = (await tc("POST", `online_applications/${app.id}/accept_application.json`, { classroom_id: Number(classroomId) }))?.child_id ?? null; }
    catch (e: any) { row.acceptError = e.message; }
  }
  made.push(row);
  console.log(`  made ${JSON.stringify(row)}`);
}
writeFileSync("tc-test-data-made.json", JSON.stringify({ tcSchool: school.name, at: new Date().toISOString(), made }, null, 2));
console.log("\nSaved the list to tc-test-data-made.json. Now press Sync now in Cloudflower's Families settings.");
process.exit(0);
