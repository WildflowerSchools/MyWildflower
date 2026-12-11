import type { Pool } from "pg";
import { isoDate, isoTime } from "../db";
import { sign } from "../signed";
import type { MwOptions, PersonRow, UserRow } from "../types";
import { featuresFor } from "../features";

const OPS_GUIDE = "Ops Guide";
const RGL = "Regional Entrepreneur";
const FOUNDATION_PARTNER = "foundation partner";
const SCHOOL_STATUSES_SHOWN = ["Open", "Emerging"];

type Q = Pick<Pool, "query">;

export async function tagList(db: Q, taggableType: string, taggableId: number, context: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT tags.name FROM taggings JOIN tags ON tags.id = taggings.tag_id
      WHERE taggings.taggable_type = $1 AND taggings.taggable_id = $2 AND taggings.context = $3
      ORDER BY taggings.id`,
    [taggableType, taggableId, context],
  );
  return rows.map((r) => r.name);
}

export async function personImageUrl(db: Q, person: PersonRow, opts: MwOptions): Promise<string | null> {
  const { rows } = await db.query(
    "SELECT 1 FROM active_storage_attachments WHERE record_type = 'Person' AND record_id = $1 AND name = 'profile_image' LIMIT 1",
    [person.id],
  );
  if (rows.length) {
    const signedId = sign(String(person.id), "person_profile_image", opts.jwtSecret, 3600, opts.now?.());
    return `${opts.apiUrl}/v1/people/${person.external_identifier}/profile_image?signed_id=${encodeURIComponent(signedId)}`;
  }
  return (person.image_url as string) || null;
}

async function loadPerson(db: Q, personId: number | null): Promise<PersonRow | null> {
  if (personId == null) return null;
  const { rows } = await db.query<PersonRow>("SELECT * FROM people WHERE id = $1 AND deleted_at IS NULL", [personId]);
  return rows[0] ?? null;
}

async function ssjSummary(db: Q, person: PersonRow) {
  // The active team first; failing that, the first team the person was ever on.
  const { rows } = await db.query(
    `SELECT t.external_identifier AS team_id, t.expected_start_date, w.external_identifier AS workflow_id, w.current_phase
       FROM ssj_team_members m
       JOIN ssj_teams t ON t.id = m.ssj_team_id AND t.deleted_at IS NULL
       LEFT JOIN workflow_instance_workflows w ON w.id = t.workflow_id AND w.deleted_at IS NULL
      WHERE m.person_id = $1 AND m.deleted_at IS NULL
      ORDER BY (m.status = 'active') DESC, m.id
      LIMIT 1`,
    [person.id],
  );
  const row = rows[0];
  if (!row || !row.workflow_id) return null;
  return {
    currentPhase: row.current_phase,
    expectedStartDate: isoDate(row.expected_start_date),
    workflowId: row.workflow_id,
    teamId: row.team_id,
  };
}

async function schoolsSummary(db: Q, person: PersonRow) {
  const { rows } = await db.query(
    `SELECT sr.id AS sr_id, sr.start_date, sr.end_date, s.id AS school_id, s.external_identifier, s.name, s.status,
            s.affiliated, w.external_identifier AS workflow_id
       FROM school_relationships sr
       LEFT JOIN schools s ON s.id = sr.school_id AND s.deleted_at IS NULL
       LEFT JOIN workflow_instance_workflows w ON w.id = s.workflow_id AND w.deleted_at IS NULL
      WHERE sr.person_id = $1 AND sr.deleted_at IS NULL
      ORDER BY sr.id`,
    [person.id],
  );
  if (rows.length === 0) return null;
  const out = [];
  for (const r of rows) {
    if (!SCHOOL_STATUSES_SHOWN.includes(r.status)) continue;
    const wf = await db.query<{ external_identifier: string }>(
      "SELECT external_identifier FROM workflow_instance_workflows WHERE school_id = $1 AND visible AND deleted_at IS NULL ORDER BY id",
      [r.school_id],
    );
    out.push({
      id: r.external_identifier,
      name: r.name,
      workflowId: r.workflow_id ?? null,
      workflowIds: wf.rows.map((w) => w.external_identifier),
      affiliated: r.affiliated,
      start_date: isoDate(r.start_date),
      end_date: isoDate(r.end_date),
      role_list: await tagList(db, "SchoolRelationship", r.sr_id, "roles"),
    });
  }
  return out;
}

async function personBasic(db: Q, person: PersonRow, opts: MwOptions) {
  const roleList = await tagList(db, "Person", person.id, "roles");
  const phase = await db.query<{ current_phase: string }>(
    `SELECT w.current_phase FROM workflow_instance_workflows w
      WHERE w.deleted_at IS NULL AND w.school_id = (
        SELECT s.id FROM schools s JOIN school_relationships sr ON sr.school_id = s.id
         WHERE sr.person_id = $1 AND sr.deleted_at IS NULL AND s.deleted_at IS NULL ORDER BY s.id LIMIT 1)
      ORDER BY w.id LIMIT 1`,
    [person.id],
  );
  const address = await db.query(
    "SELECT * FROM addresses WHERE addressable_type = 'Person' AND addressable_id = $1 AND deleted_at IS NULL ORDER BY id LIMIT 1",
    [person.id],
  );
  const addr = address.rows[0];
  const resource = {
    id: person.external_identifier,
    type: "personBasic",
    attributes: {
      email: person.email,
      firstName: person.first_name,
      middleName: person.middle_name,
      lastName: person.last_name,
      phone: person.phone ?? null,
      "isOg?": roleList.includes(OPS_GUIDE),
      "isRgl?": roleList.includes(RGL),
      roleList,
      showSsj: person.show_ssj ?? null,
      updatedAt: isoTime(person.updated_at),
      isOnboarded: person.is_onboarded ?? null,
      preferredLanguage: person.preferred_language ?? null,
      active: person.active ?? null,
      endDate: isoDate(person.end_date),
      imageUrl: await personImageUrl(db, person, opts),
      showNetwork: roleList.includes(FOUNDATION_PARTNER) || person.affiliated_at != null,
      ssjPhase: phase.rows[0]?.current_phase ?? null,
    },
    relationships: {
      address: { data: addr ? { id: addr.external_identifier, type: "address" } : null },
    },
  };
  const included = addr
    ? [
        {
          id: addr.external_identifier,
          type: "address",
          attributes: {
            line1: addr.line1, line2: addr.line2, city: addr.city, state: addr.state, zip: addr.zip, country: addr.country,
          },
        },
      ]
    : [];
  return { resource, included };
}

/**
 * The response of V1::UserSerializer with include person, person.address.
 * Not in Rails: "features" lists the beta switches that are on for this user. It is filled only when
 * extra.self says the person asking is this user (others get an empty list).
 */
export async function serializeUser(user: UserRow, opts: MwOptions, extra: { hasPassword?: boolean; self?: boolean } = {}) {
  const db = opts.pool;
  const person = await loadPerson(db, user.person_id);
  const basic = person ? await personBasic(db, person, opts) : null;
  const body = {
    data: {
      id: user.external_identifier,
      type: "user",
      attributes: {
        email: user.email,
        isAdmin: user.is_admin,
        firstName: person?.first_name ?? null,
        lastName: person?.last_name ?? null,
        // Rails reported whether a password was typed in this request, not whether one is stored.
        hasPassword: extra.hasPassword ?? false,
        imageUrl: person ? await personImageUrl(db, person, opts) : null,
        ssj: person ? await ssjSummary(db, person) : null,
        schools: person ? await schoolsSummary(db, person) : null,
        features: extra.self ? await featuresFor(db, user.id) : [],
      },
      relationships: {
        person: { data: person ? { id: person.external_identifier, type: "personBasic" } : null },
      },
    },
    included: basic ? [basic.resource, ...basic.included] : [],
  };
  return { body, person };
}
