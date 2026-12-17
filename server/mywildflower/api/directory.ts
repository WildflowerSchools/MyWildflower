/**
 * Changing a directory person or school, as one function each, so the REST routes (routes/writes.ts) and the
 * assistant connector (connector-actions.ts) apply the same rules: who may change the record, the protected email
 * addresses, and telling the host what changed (it sends the facts Field Guide keeps to Field Guide).
 */
import { mayActForSchool, NOT_YOUR_SCHOOL } from "./access";
import { newCtx, type Row } from "./jsonapi";
import * as rec from "./records";
import { personByExt, schoolByExt } from "./store";
import type { MwOptions, UserRow } from "./types";
import { attach } from "./routes/files";

/** A change the rules refuse, answered with this status and JSON body. */
export class Refused extends Error {
  constructor(public status: number, public body: Record<string, unknown>) {
    super(String(body.error ?? body.message ?? (Array.isArray(body.errors) ? body.errors.join(", ") : "Refused")));
  }
}

const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const pick = (src: Row, keys: string[]): Row => Object.fromEntries(keys.filter((k) => k in src).map((k) => [k, src[k]]));

/** Tell the host a directory row was saved (it sends Field Guide's facts there). A failure there never fails the save. */
async function directoryEdited(opts: MwOptions, table: "people" | "schools", before: Row, after: Row, actingFor: string) {
  if (!opts.onDirectoryEdited || !after) return;
  try {
    await opts.onDirectoryEdited({ table, before, after, actingFor });
  } catch (err) {
    console.error("[mw] onDirectoryEdited failed", err);
  }
}

/**
 * Person#update as the signed-in user: their own record, or anyone's for an administrator. Only an administrator may
 * move someone to an address in a protected domain or one on the staff list. Answers the saved row.
 */
export async function updatePersonAs(opts: MwOptions, me: UserRow, personId: string, params: Row): Promise<Row> {
  const person = await personByExt(newCtx(opts), String(personId));
  if (!person) throw new Refused(404, { message: "Record not found" });
  if (me.person_id !== person.id && !me.is_admin) throw new Refused(401, { status: 401, message: "Must be signed in" });
  // Nobody checks that a person owns a new address, so only an admin may move someone to an
  // address in a domain the host app treats as proof of who they are (for example staff).
  const newEmail = String(obj(params).email ?? "").trim().toLowerCase();
  const domain = newEmail.split("@")[1] ?? "";
  const changingEmail = !me.is_admin && newEmail && newEmail !== String(person.email ?? "").toLowerCase();
  if (changingEmail && (opts.protectedEmailDomains ?? []).includes(domain)) {
    throw new Refused(422, { errors: [`Email at ${domain} can only be set by an administrator`] });
  }
  // An address on the Wildflower staff list makes its owner staff, so the same applies to it.
  if (changingEmail && opts.isStaff && (await opts.isStaff(newEmail))) {
    throw new Refused(422, { errors: ["This email can only be set by an administrator"] });
  }
  let after: Row;
  try {
    after = await rec.transaction(opts, async (db) => {
      const saved = await rec.updatePerson(db, opts, person, obj(params));
      await attach(db, opts, "Person", person.id, "profile_image", obj(params).profile_image);
      return saved;
    });
  } catch (err) {
    if (err instanceof rec.Invalid) throw new Refused(422, { errors: err.messages });
    throw err;
  }
  await directoryEdited(opts, "people", person, after, me.email);
  return after;
}

/** The school columns a person who may act for the school can change (PUT /v1/schools/:id). */
export const SCHOOL_COLUMNS = [
  "name", "about", "opened_on", "status", "expected_start_date", "governance_type", "max_enrollment",
  "num_classrooms", "charter_string", "directory_visible", "affiliated", "affiliation_date",
  // the school's public contact details; Field Guide keeps these too (platform/directory/sync.ts)
  "website", "phone", "email", "facebook", "instagram", "about_es",
];

/** School#update as the signed-in user, who must be someone who may act for the school (access.ts). Answers the saved row. */
const BLANK_IS_NULL = ["opened_on", "expected_start_date", "max_enrollment", "num_classrooms"];

export async function updateSchoolAs(opts: MwOptions, me: UserRow | undefined, schoolId: string, params: Row): Promise<Row> {
  const school = await schoolByExt(newCtx(opts), String(schoolId));
  if (!school) throw new Refused(404, { message: "Record not found" });
  if (!(await mayActForSchool(opts, me, school.id))) throw new Refused(403, NOT_YOUR_SCHOOL);
  const p = obj(params);
  const after = await rec.transaction(opts, async (db) => {
    // A form sends a date or number it left blank as "", which the database refuses for those columns
    // ("Failed to update school details" when the opening date was empty). Blank means not set.
    const changes = pick(p, SCHOOL_COLUMNS);
    for (const col of BLANK_IS_NULL) if (typeof changes[col] === "string" && !changes[col].trim()) changes[col] = null;
    const saved = await rec.update(db, opts, "schools", school.id, changes);
    if (Array.isArray(p.ages_served_list)) await rec.setTags(db, opts, "School", school.id, "ages_served", p.ages_served_list);
    if (p.address_attributes) await rec.saveAddress(db, opts, "School", school.id, obj(p.address_attributes));
    await attach(db, opts, "School", school.id, "logo_image", p.logo_image);
    await attach(db, opts, "School", school.id, "banner_image", p.banner_image);
    return saved;
  });
  await directoryEdited(opts, "schools", school, after, me?.email ?? "");
  return after;
}
