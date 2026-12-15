/** The V1 serializers of the Rails app, attribute for attribute. */
import type { Ctx, Row, Serializer } from "../jsonapi";
import { OMIT, serialize } from "../jsonapi";
import { sign } from "../signed";
import * as store from "../store";
import { ROLES } from "../store";

const cols = (...names: string[]): Record<string, true> => Object.fromEntries(names.map((n) => [n, true as const]));

export async function personImageUrl(row: Row, ctx: Ctx): Promise<string | null> {
  if (await store.attachment(ctx, "Person", row.id, "profile_image")) {
    const signedId = sign(String(row.id), "person_profile_image", ctx.opts.jwtSecret, 3600, ctx.opts.now?.());
    return `${ctx.opts.apiUrl}/v1/people/${row.external_identifier}/profile_image?signed_id=${encodeURIComponent(signedId)}`;
  }
  return row.image_url || null;
}

/** Link to an uploaded school image, served by this API in place of Rails' blob redirect. */
async function schoolImageUrl(row: Row, ctx: Ctx, attachmentName: string, column: string): Promise<string | null> {
  const blob = await store.attachment(ctx, "School", row.id, attachmentName);
  if (blob) {
    const signedId = sign(String(blob.id), "blob", ctx.opts.jwtSecret, 7 * 86400, ctx.opts.now?.());
    return `${ctx.opts.apiUrl}/blobs/${encodeURIComponent(signedId)}/${encodeURIComponent(blob.filename)}`;
  }
  return row[column] || null;
}

const personRoles = (row: Row, ctx: Ctx) => store.tagList(ctx, "Person", row.id, "roles");
const isOg = async (row: Row, ctx: Ctx) => (await personRoles(row, ctx)).includes(ROLES.OPS_GUIDE);
const isRgl = async (row: Row, ctx: Ctx) => (await personRoles(row, ctx)).includes(ROLES.RGL);

export const AddressSerializer: Serializer = {
  type: "address",
  attributes: cols("line1", "line2", "city", "state", "zip", "country"),
};

export const PersonCardSerializer: Serializer = {
  type: "personCard",
  attributes: { ...cols("email", "first_name", "last_name", "phone"), image_url: personImageUrl },
};

export const PersonSearchSerializer: Serializer = {
  type: "personSearch",
  attributes: {
    ...cols("email", "first_name", "last_name"),
    image_url: personImageUrl,
    role_list: personRoles,
    montessori_certified_level_list: (r, c) => store.tagList(c, "Person", r.id, "montessori_certified_levels"),
    location: (r, c) => store.location(c, "Person", r.id),
  },
};

export const SchoolSearchSerializer: Serializer = {
  type: "schoolSearch",
  attributes: {
    name: true,
    location: (r, c) => store.location(c, "School", r.id),
    charter_string: true,
    ages_served_list: (r, c) => store.tagList(c, "School", r.id, "ages_served"),
    hero_image_url: (r, c) => schoolImageUrl(r, c, "banner_image", "hero_image_url"),
    logo_url: (r, c) => schoolImageUrl(r, c, "logo_image", "logo_url"),
  },
};

export const PersonBasicSerializer: Serializer = {
  type: "personBasic",
  attributes: {
    ...cols("email", "first_name", "middle_name", "last_name", "phone"),
    "is_og?": isOg,
    "is_rgl?": isRgl,
    role_list: personRoles,
    ...cols("show_ssj", "updated_at", "is_onboarded", "preferred_language", "active", "end_date"),
    image_url: personImageUrl,
    show_network: async (r, c) => (await personRoles(r, c)).includes(store.FOUNDATION_PARTNER) || r.affiliated_at != null,
    ssj_phase: async (r, c) => {
      const school = (await store.schoolsOfPerson(c, r.id)).sort((a, b) => a.id - b.id)[0];
      return school ? ((await store.workflowsOfSchool(c, school.id))[0]?.current_phase ?? null) : null;
    },
  },
  relationships: {
    address: { kind: "one", serializer: () => AddressSerializer, get: (r, c) => store.addressOf(c, "Person", r.id) },
  },
};

const noSchoolParam = (_r: Row, c: Ctx) => c.params.school_id == null;

/**
 * Household income goes only to the person themself and to administrators (Matt, Dec 14 2026: "the only thing I want
 * hidden from others is home address and current income. everything else should be visible to others"). The home
 * address is not in this table: it lives in Field Guide and only its owner reads it (directory/own.ts).
 * ctx.params.viewer is the signed-in user's person id, and viewerIsAdmin whether they are an administrator.
 */
const ownOnly = (column: string) => (r: Row, c: Ctx) => (seesOwn(r, c) ? r[column] : OMIT);
const seesOwn = (r: Row, c: Ctx) => Boolean(c.params.viewerIsAdmin) || (c.params.viewer != null && Number(c.params.viewer) === Number(r.id));

export const PersonSerializer: Serializer = {
  type: "person",
  attributes: {
    ...cols(
      "email", "first_name", "middle_name", "last_name", "phone", "journey_state", "preferred_language",
      "personal_email", "about", "primary_language", "updated_at", "race_ethnicity_other", "lgbtqia", "gender",
      "pronouns", "primary_language_other", "gender_other", "pronouns_other",
      "montessori_certified", "montessori_certified_year", "start_date", "end_date", "active", "is_onboarded",
    ),
    household_income: ownOnly("household_income"),
    "is_og?": isOg,
    "is_rgl?": isRgl,
    role_list: personRoles,
    race_ethnicity_list: (r, c) => store.tagList(c, "Person", r.id, "race_ethnicity"),
    montessori_certified_level_list: (r, c) => store.tagList(c, "Person", r.id, "montessori_certified_levels"),
    classroom_age_list: (r, c) => store.tagList(c, "Person", r.id, "classroom_age"),
    location: (r, c) => store.location(c, "Person", r.id),
    image_url: personImageUrl,
  },
  relationships: {
    schools: {
      kind: "many", serializer: () => SchoolSearchSerializer, if: noSchoolParam,
      get: (r, c) => store.schoolsOfPerson(c, r.id, Boolean(c.params.network)),
    },
    school_relationships: {
      kind: "many", serializer: () => SchoolRelationshipSerializer, if: noSchoolParam,
      get: (r, c) => store.relationshipsOfPerson(c, r.id, Boolean(c.params.network)),
    },
    address: { kind: "one", serializer: () => AddressSerializer, get: (r, c) => store.addressOf(c, "Person", r.id) },
  },
};

export const SchoolRelationshipSerializer: Serializer = {
  type: "schoolRelationship",
  attributes: {
    ...cols("name", "description"),
    role_list: (r, c) => store.tagList(c, "SchoolRelationship", r.id, "roles"),
    ...cols("start_date", "end_date", "title"),
  },
  relationships: {
    school: { kind: "one", serializer: () => SchoolSerializer, get: (r, c) => store.schoolById(c, r.school_id) },
    person: { kind: "one", serializer: () => PersonSerializer, get: (r, c) => store.personById(c, r.person_id) },
  },
};

/** Rails embedded whole serializer objects here, which came out as {"data": {...}}. */
const cards = (roles: string[], state: "active" | "invited") => async (r: Row, c: Ctx) => {
  const people = await store.schoolPeopleWithRole(c, r.id, roles, state);
  return Promise.all(people.map((p) => serialize(PersonCardSerializer, p, c)));
};

export const SchoolSerializer: Serializer = {
  type: "school",
  attributes: {
    ...cols(
      "name", "short_name", "website", "phone", "email", "governance_type", "calendar", "max_enrollment",
      "facebook", "instagram", "status", "timezone", "domain", "hero_image2_url", "about", "about_es",
      "affiliation_date", "affiliated", "closed_on", "num_classrooms", "charter_string", "opened_on",
      "updated_at", "expected_start_date", "facility_type", "directory_visible",
    ),
    tuition_assistance_type_list: (r, c) => store.tagList(c, "School", r.id, "tuition_assistance_types"),
    ages_served_list: (r, c) => store.tagList(c, "School", r.id, "ages_served"),
    ops_guides: cards([ROLES.OPS_GUIDE], "active"),
    rgls: cards([ROLES.RGL], "active"),
    active_partners: cards([ROLES.TL, ROLES.ETL], "active"),
    invited_partners: cards([ROLES.TL, ROLES.ETL], "invited"),
    has_partner: async (r, c) => (await store.partnerCount(c, r.id)) > 1,
    location: (r, c) => store.location(c, "School", r.id),
    hero_image_url: (r, c) => schoolImageUrl(r, c, "banner_image", "hero_image_url"),
    logo_url: (r, c) => schoolImageUrl(r, c, "logo_image", "logo_url"),
    workflow_ids: async (r, c) =>
      (await store.workflowsOfSchool(c, r.id)).filter((w) => w.visible).map((w) => w.external_identifier),
    current_phase: async (r, c) => (await store.workflowsOfSchool(c, r.id))[0]?.current_phase ?? null,
  },
  relationships: {
    school_relationships: {
      kind: "many", serializer: () => SchoolRelationshipSerializer, get: (r, c) => store.relationshipsOfSchool(c, r.id),
    },
    people: { kind: "many", serializer: () => PersonSerializer, get: (r, c) => store.peopleOfSchool(c, r.id) },
    sister_schools: { kind: "many", serializer: () => SchoolSerializer, get: (r, c) => store.sisterSchools(c, r) },
    address: { kind: "one", serializer: () => AddressSerializer, get: (r, c) => store.addressOf(c, "School", r.id) },
  },
};
