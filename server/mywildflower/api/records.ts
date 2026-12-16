/** Writes to the legacy tables, keeping the side effects the Rails models had. */
import type { PoolClient } from "pg";
import { externalIdentifier, friendlyToken } from "./auth/password";
import { newJti } from "./auth/jwt";
import { ts } from "./db";
import type { Row } from "./jsonapi";
import type { MwOptions, UserRow } from "./types";

export type Db = Pick<PoolClient, "query">;

/** A failed validation, reported to the caller as HTTP 422. */
export class Invalid extends Error {
  constructor(public messages: string[]) {
    super(messages.join(", "));
  }
}

export async function transaction<T>(opts: MwOptions, fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await opts.pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export const nowOf = (opts: MwOptions) => opts.now?.() ?? new Date();
export const today = (opts: MwOptions) => nowOf(opts).toISOString().slice(0, 10);

const TABLE = /^[a-z_]+$/;

export async function newExternalId(db: Db, table: string): Promise<string> {
  if (!TABLE.test(table)) throw new Error("bad table");
  for (;;) {
    const id = externalIdentifier();
    if (!(await db.query(`SELECT 1 FROM ${table} WHERE external_identifier = $1`, [id])).rows.length) return id;
  }
}

/** UPDATE with only the given columns, bumping updated_at. Returns the new row. */
export async function update(db: Db, opts: MwOptions, table: string, id: number, changes: Row): Promise<Row> {
  if (!TABLE.test(table)) throw new Error("bad table");
  const cols = Object.keys(changes).filter((c) => TABLE.test(c));
  const sets = cols.map((c, i) => `"${c}" = $${i + 2}`);
  sets.push(`updated_at = $${cols.length + 2}`);
  const { rows } = await db.query(`UPDATE ${table} SET ${sets.join(", ")} WHERE id = $1 RETURNING *`, [
    id, ...cols.map((c) => changes[c]), ts(nowOf(opts)),
  ]);
  return rows[0];
}

export async function insert(db: Db, opts: MwOptions, table: string, values: Row, stamps = true): Promise<Row> {
  if (!TABLE.test(table)) throw new Error("bad table");
  const row = stamps ? { ...values, created_at: ts(nowOf(opts)), updated_at: ts(nowOf(opts)) } : values;
  const cols = Object.keys(row).filter((c) => TABLE.test(c));
  const { rows } = await db.query(
    `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    cols.map((c) => row[c]),
  );
  return rows[0];
}

export const touch = (db: Db, opts: MwOptions, table: string, id: number) => update(db, opts, table, id, {});

// ---- tags (acts-as-taggable-on) ----

async function findOrCreateTag(db: Db, opts: MwOptions, name: string): Promise<number> {
  const found = await db.query("SELECT id FROM tags WHERE lower(name) = lower($1) ORDER BY id LIMIT 1", [name]);
  if (found.rows[0]) return found.rows[0].id;
  return (await insert(db, opts, "tags", { name })).id;
}

export async function tagNames(db: Db, type: string, id: number, context: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT t.name FROM taggings tg JOIN tags t ON t.id = tg.tag_id
      WHERE tg.taggable_type = $1 AND tg.taggable_id = $2 AND tg.context = $3 ORDER BY tg.id`,
    [type, id, context],
  );
  return rows.map((r) => r.name);
}

export async function addTag(db: Db, opts: MwOptions, type: string, id: number, context: string, name: string) {
  const clean = name.trim();
  if (!clean) return;
  const have = (await tagNames(db, type, id, context)).map((n) => n.toLowerCase());
  if (have.includes(clean.toLowerCase())) return;
  const tagId = await findOrCreateTag(db, opts, clean);
  await db.query(
    "INSERT INTO taggings (tag_id, taggable_type, taggable_id, context, created_at) VALUES ($1, $2, $3, $4, $5)",
    [tagId, type, id, context, ts(nowOf(opts))],
  );
  await db.query("UPDATE tags SET taggings_count = coalesce(taggings_count, 0) + 1 WHERE id = $1", [tagId]);
}

/** Replace a record's whole tag list in one context. */
export async function setTags(db: Db, opts: MwOptions, type: string, id: number, context: string, names: string[]) {
  const wanted: string[] = [];
  for (const n of names.map((v) => String(v).trim()).filter(Boolean)) {
    if (!wanted.some((w) => w.toLowerCase() === n.toLowerCase())) wanted.push(n);
  }
  const { rows } = await db.query(
    `SELECT tg.id, tg.tag_id, t.name FROM taggings tg JOIN tags t ON t.id = tg.tag_id
      WHERE tg.taggable_type = $1 AND tg.taggable_id = $2 AND tg.context = $3`,
    [type, id, context],
  );
  const keep = new Set(wanted.map((n) => n.toLowerCase()));
  for (const r of rows) {
    if (keep.has(r.name.toLowerCase())) continue;
    await db.query("DELETE FROM taggings WHERE id = $1", [r.id]);
    await db.query("UPDATE tags SET taggings_count = greatest(coalesce(taggings_count, 0) - 1, 0) WHERE id = $1", [r.tag_id]);
  }
  for (const n of wanted) await addTag(db, opts, type, id, context, n);
}

// ---- addresses ----

/** accepts_nested_attributes_for :address, update_only: true */
export async function saveAddress(db: Db, opts: MwOptions, type: "Person" | "School", ownerId: number, attrs: Row) {
  const changes: Row = {};
  for (const k of ["city", "state"]) if (k in attrs) changes[k] = attrs[k];
  if (!Object.keys(changes).length) return;
  const { rows } = await db.query(
    "SELECT id FROM addresses WHERE addressable_type = $1 AND addressable_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1",
    [type, ownerId],
  );
  if (rows[0]) await update(db, opts, "addresses", rows[0].id, changes);
  else {
    await insert(db, opts, "addresses", {
      ...changes, addressable_type: type, addressable_id: ownerId, external_identifier: await newExternalId(db, "addresses"),
    });
  }
}

// ---- users ----

export async function userOfPerson(db: Db, personId: number): Promise<UserRow | null> {
  return (await db.query("SELECT * FROM users WHERE person_id = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1", [personId])).rows[0] ?? null;
}

export async function findOrCreateUser(db: Db, opts: MwOptions, person: Row): Promise<UserRow> {
  const existing = await userOfPerson(db, person.id);
  if (existing) return existing;
  if (!person.email) throw new Invalid(["Email can't be blank"]);
  const taken = await db.query("SELECT 1 FROM users WHERE email = $1", [person.email]);
  if (taken.rows.length) throw new Invalid(["Email has already been taken"]);
  return (await insert(db, opts, "users", {
    email: person.email, encrypted_password: "", person_id: person.id,
    external_identifier: await newExternalId(db, "users"), jti: newJti(),
  })) as UserRow;
}

/**
 * A removed account an administrator can bring back by adding the person again: the newest deleted sign-in with this
 * email, and its person (or, without one, a deleted person with this email). Null when the email has a live sign-in
 * (then adding is refused as before) or nothing removed to bring back.
 */
export async function removedAccount(db: Db, email: unknown): Promise<{ user: UserRow | null; person: Row | null } | null> {
  const clean = String(email ?? "").trim().toLowerCase();
  if (!clean) return null;
  const live = await db.query("SELECT 1 FROM users WHERE lower(email) = $1 AND deleted_at IS NULL", [clean]);
  if (live.rows.length) return null;
  const user: UserRow | null = (await db.query(
    "SELECT * FROM users WHERE lower(email) = $1 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC LIMIT 1", [clean],
  )).rows[0] ?? null;
  // The person keeps only if no other live sign-in uses it.
  const free = "NOT EXISTS (SELECT 1 FROM users u WHERE u.person_id = people.id AND u.deleted_at IS NULL)";
  let person: Row | null = null;
  if (user?.person_id != null) {
    person = (await db.query(`SELECT * FROM people WHERE id = $1 AND ${free}`, [user.person_id])).rows[0] ?? null;
  }
  if (!person) {
    person = (await db.query(
      `SELECT * FROM people WHERE lower(email) = $1 AND deleted_at IS NOT NULL AND ${free} ORDER BY deleted_at DESC, id DESC LIMIT 1`, [clean],
    )).rows[0] ?? null;
  }
  return user || person ? { user, person } : null;
}

/**
 * Adding a person whose account was removed: brings back their person (undeleted, with the new details) and their
 * sign-in (undeleted, on that person, with this email), instead of refusing the email as taken.
 */
export async function restoreAccount(db: Db, opts: MwOptions, found: { user: UserRow | null; person: Row | null }, params: Row): Promise<{ person: Row; user: UserRow }> {
  let person: Row;
  if (found.person) {
    const back = found.person.deleted_at ? await update(db, opts, "people", found.person.id, { deleted_at: null }) : found.person;
    person = await updatePerson(db, opts, back, params);
  } else {
    person = await createPerson(db, opts, params);
  }
  let user: UserRow;
  if (found.user) {
    user = (await db.query(
      "UPDATE users SET deleted_at = NULL, person_id = $2, email = $3, updated_at = $4 WHERE id = $1 RETURNING *",
      [found.user.id, person.id, person.email, ts(nowOf(opts))],
    )).rows[0];
  } else {
    user = await findOrCreateUser(db, opts, person);
  }
  return { person, user };
}

/** Users::GenerateToken: a fresh emailed-link token. */
export async function newEmailToken(db: Db, opts: MwOptions, user: UserRow): Promise<UserRow> {
  const { rows } = await db.query(
    "UPDATE users SET authentication_token = $2, authentication_token_created_at = $3, updated_at = $3 WHERE id = $1 RETURNING *",
    [user.id, friendlyToken(), ts(nowOf(opts))],
  );
  return rows[0];
}

/** Soft-delete the account (Rails user.destroy! with acts_as_paranoid) and tell the host app. */
export async function removeUser(db: Db, opts: MwOptions, user: UserRow) {
  await db.query("UPDATE users SET deleted_at = $2, updated_at = $2 WHERE id = $1", [user.id, ts(nowOf(opts))]);
}

// ---- people ----

const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export async function validatePersonEmail(db: Db, email: unknown, exceptId?: number): Promise<string> {
  const clean = String(email ?? "").trim().toLowerCase();
  const errors: string[] = [];
  if (!clean) errors.push("Email can't be blank");
  if (!EMAIL.test(clean)) errors.push("Email must be a valid email address");
  if (clean && (await db.query("SELECT 1 FROM people WHERE email = $1 AND id IS DISTINCT FROM $2", [clean, exceptId ?? null])).rows.length) {
    errors.push("Email has already been taken");
  }
  if (errors.length) throw new Invalid(errors);
  return clean;
}

/** person.name in Rails: first, middle and last joined by single spaces, blanks included. */
export const personName = (p: Row) => `${p.first_name ?? ""} ${p.middle_name ?? ""} ${p.last_name ?? ""}`;
/** user.name in Rails: first and last, trimmed. */
export const userName = (p: Row | null) => (p ? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() : "");

export const PERSON_TAG_LISTS: Record<string, string> = {
  race_ethnicity_list: "race_ethnicity",
  montessori_certified_level_list: "montessori_certified_levels",
  classroom_age_list: "classroom_age",
  role_list: "roles",
};

const PERSON_COLUMNS = [
  "first_name", "last_name", "email", "primary_language", "primary_language_other", "preferred_language",
  "race_ethnicity_other", "lgbtqia", "gender", "gender_other", "pronouns", "pronouns_other", "household_income",
  "montessori_certified", "montessori_certified_year", "phone", "about", "active", "is_onboarded",
];

/** Person#update! with the parameters the Rails controller permitted. */
export async function updatePerson(db: Db, opts: MwOptions, person: Row, params: Row): Promise<Row> {
  const changes: Row = {};
  for (const c of PERSON_COLUMNS) if (c in params) changes[c] = params[c];
  if ("email" in changes) changes.email = await validatePersonEmail(db, changes.email, person.id);
  const updated = await update(db, opts, "people", person.id, changes);
  for (const [param, context] of Object.entries(PERSON_TAG_LISTS)) {
    if (Array.isArray(params[param])) await setTags(db, opts, "Person", person.id, context, params[param]);
  }
  if (params.address_attributes && typeof params.address_attributes === "object") {
    await saveAddress(db, opts, "Person", person.id, params.address_attributes);
  }
  if (updated.email !== person.email) {
    await db.query("UPDATE users SET email = $2, updated_at = $3 WHERE person_id = $1 AND deleted_at IS NULL", [
      person.id, updated.email, ts(nowOf(opts)),
    ]);
  }
  // Finishing onboarding starts the person's pending school relationships and team memberships.
  if (updated.is_onboarded && !person.is_onboarded) {
    await db.query(
      "UPDATE school_relationships SET start_date = $2, updated_at = $3 WHERE person_id = $1 AND start_date IS NULL AND end_date IS NULL AND deleted_at IS NULL",
      [person.id, today(opts), ts(nowOf(opts))],
    );
    await db.query("UPDATE ssj_team_members SET status = 'active' WHERE person_id = $1 AND status = 'invited' AND deleted_at IS NULL", [person.id]);
  }
  return updated;
}

export async function createPerson(db: Db, opts: MwOptions, params: Row): Promise<Row> {
  const email = await validatePersonEmail(db, params.email);
  const person = await insert(db, opts, "people", { email, external_identifier: await newExternalId(db, "people") });
  return updatePerson(db, opts, person, { ...params, email });
}

/** Unfinished task assignments of a person, optionally only within some workflows. */
export async function dropIncompleteAssignments(db: Db, personId: number, workflowIds?: number[]) {
  if (workflowIds) {
    await db.query(
      `DELETE FROM workflow_instance_step_assignments sa USING workflow_instance_steps st, workflow_instance_processes pr
        WHERE sa.step_id = st.id AND st.process_id = pr.id AND sa.assignee_id = $1 AND sa.completed_at IS NULL
          AND pr.workflow_id = ANY($2)`,
      [personId, workflowIds],
    );
  } else {
    await db.query("DELETE FROM workflow_instance_step_assignments WHERE assignee_id = $1 AND completed_at IS NULL", [personId]);
  }
}

// ---- school relationships ----

/** after_save :add_role_to_person */
export async function copyRolesToPerson(db: Db, opts: MwOptions, sr: Row) {
  for (const role of await tagNames(db, "SchoolRelationship", sr.id, "roles")) {
    await addTag(db, opts, "Person", sr.person_id, "roles", role);
  }
}

export async function touchRelationshipOwners(db: Db, opts: MwOptions, sr: Row) {
  if (sr.school_id != null) await touch(db, opts, "schools", sr.school_id);
  if (sr.person_id != null) await touch(db, opts, "people", sr.person_id);
}

export async function createRelationship(db: Db, opts: MwOptions, school: Row, person: Row, attrs: Row = {}): Promise<Row> {
  const sr = await insert(db, opts, "school_relationships", {
    ...attrs, school_id: school.id, person_id: person.id,
    external_identifier: await newExternalId(db, "school_relationships"),
    name: `${personName(person)} - ${school.name}`,
  });
  await touchRelationshipOwners(db, opts, sr);
  return sr;
}

/** School::RemovePartner */
export async function removePartner(db: Db, opts: MwOptions, person: Row, school: Row, endDate?: string | null): Promise<UserRow | null> {
  const { rows } = await db.query(
    "SELECT * FROM school_relationships WHERE school_id = $1 AND person_id = $2 AND deleted_at IS NULL ORDER BY id LIMIT 1",
    [school.id, person.id],
  );
  if (!rows[0]) throw new Error(`Partner ${person.email} not associated to school ${school.name}`);
  const end = endDate || today(opts);
  const sr = await update(db, opts, "school_relationships", rows[0].id, { end_date: end });
  await touchRelationshipOwners(db, opts, sr);
  const workflows = await db.query("SELECT id FROM workflow_instance_workflows WHERE school_id = $1 AND deleted_at IS NULL", [school.id]);
  await dropIncompleteAssignments(db, person.id, workflows.rows.map((w) => w.id));
  const active = await db.query(
    "SELECT 1 FROM school_relationships WHERE person_id = $1 AND start_date IS NOT NULL AND end_date IS NULL AND deleted_at IS NULL LIMIT 1",
    [person.id],
  );
  if (active.rows.length) return null;
  await update(db, opts, "people", person.id, { active: false, end_date: end });
  const user = await userOfPerson(db, person.id);
  if (user) await removeUser(db, opts, user);
  return user;
}
