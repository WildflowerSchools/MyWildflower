import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  decimal,
  jsonb,
  index,
  unique,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// ============================================================================
// ENUMS (replacing former reference tables: genders, raceEthnicities, languages)
// ============================================================================

export const userTypeEnum = pgEnum("user_type", [
  "network_staff",
  "school_user",
  "family",
]);

export const adultFamilyRoleEnum = pgEnum("adult_family_role", [
  "parent",
  "guardian",
  "grandparent",
  "stepparent",
  "other",
]);

export const adultSchoolAffiliationRoleEnum = pgEnum("adult_school_affiliation_role", [
  "teacher_leader",
  "staff",
  "board_member",
  "foundation_partner",
]);

export const phoneTypeEnum = pgEnum("phone_type", [
  "mobile",
  "landline",
  "work",
  "other",
]);

export const addressTypeEnum = pgEnum("address_type", [
  "home",
  "work",
  "mailing",
  "other",
]);

export const documentOwnerTypeEnum = pgEnum("document_owner_type", [
  "person",
  "child",
  "family",
  "school",
  "classroom",
  "enrollment",
]);

export const genderEnum = pgEnum("gender", [
  "female",
  "male",
  "non_binary",
  "prefer_not_to_say",
  "other",
]);

export const raceEthnicityEnum = pgEnum("race_ethnicity", [
  "american_indian_alaska_native",
  "asian",
  "black_african_american",
  "hispanic_latino",
  "middle_eastern_north_african",
  "native_hawaiian_pacific_islander",
  "white",
  "multiracial",
  "prefer_not_to_say",
  "other",
]);

export const languageEnum = pgEnum("language", [
  "en", "es", "fr", "zh", "ar", "vi", "ko", "tl", "ru", "pt",
  "de", "it", "ja", "hi", "ur", "sw", "am", "so", "ht", "other",
]);

export const classroomLevelEnum = pgEnum("classroom_level", [
  "infant", "toddler", "primary", "lower_elem",
  "upper_elem", "junior_high", "high_school",
]);

export const permissionLevelEnum = pgEnum("permission_level", [
  "sysadmin",
  "partner",
  "educator",
  "family",
  "guardian",
]);

export const entityTypeEnum = pgEnum("entity_type", [
  "independent",
  "charter_single",
  "charter_multi",
  "partner",
]);

export const membershipStatusEnum = pgEnum("membership_status", [
  "member",
  "affiliated_non_member",
  "pre_member",
  "lapsed_member",
]);

export const statusEnum = pgEnum("status", ["active", "closed", "paused"]);

// ============================================================================
// SESSIONS (required by Replit Auth)
// ============================================================================

export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// ============================================================================
// IDENTITY: people (universal person), users (auth), contact info
// `people` is the canonical identity row for every adult and child in the
// network. `users` adds login credentials on top of a person.
// ============================================================================

export const people = pgTable("people", {
  id: uuid("id").primaryKey().defaultRandom(),
  airtableId: varchar("airtable_id", { length: 50 }).unique(), // for Airtable migration

  firstName: varchar("first_name", { length: 100 }).notNull(),
  middleName: varchar("middle_name", { length: 100 }),
  lastName: varchar("last_name", { length: 100 }).notNull(),
  nickname: varchar("nickname", { length: 100 }),
  prefix: varchar("prefix", { length: 20 }),
  suffix: varchar("suffix", { length: 20 }),
  dateOfBirth: timestamp("date_of_birth"),
  profileImageUrl: varchar("profile_image_url", { length: 255 }),

  // Demographics
  gender: genderEnum("gender"),
  genderOther: varchar("gender_other", { length: 100 }),
  raceEthnicities: raceEthnicityEnum("race_ethnicities").array(),
  raceEthnicityOther: varchar("race_ethnicity_other", { length: 100 }),
  primaryLanguages: languageEnum("primary_languages").array(),
  primaryLanguageOther: varchar("primary_language_other", { length: 100 }),

  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: uuid("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" })
    .unique(),
  email: varchar("email", { length: 255 }).unique(), // primary login email
  userType: userTypeEnum("user_type").notNull().default("school_user"),

  // Account state
  isActive: boolean("is_active").notNull().default(true),
  lastLogin: timestamp("last_login"),
  preferences: jsonb("preferences"), // UI/locale/notification prefs

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const emailAddresses = pgTable("email_addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: uuid("person_id")
    .references(() => people.id, { onDelete: "cascade" })
    .notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  type: varchar("type", {
    enum: ["personal", "work_twf", "work_wf_school", "work_non_wf"],
  }).notNull(),
  isPrimary: boolean("is_primary").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const phoneNumbers = pgTable("phone_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: uuid("person_id").references(() => people.id, { onDelete: "cascade" }),
  familyId: uuid("family_id"), // forward declared; FK added via relations
  phone: varchar("phone", { length: 40 }).notNull(),
  type: phoneTypeEnum("type").notNull().default("mobile"),
  isPrimary: boolean("is_primary").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const addresses = pgTable("addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: uuid("person_id").references(() => people.id, { onDelete: "cascade" }),
  familyId: uuid("family_id"), // forward declared
  street: varchar("street", { length: 255 }),
  city: varchar("city", { length: 80 }),
  state: varchar("state", { length: 2 }),
  zip: varchar("zip", { length: 10 }),
  country: varchar("country", { length: 2 }).default("US"),
  type: addressTypeEnum("type").notNull().default("home"),
  isPrimary: boolean("is_primary").default(false).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// AUTH PERMISSIONS: app-wide capability levels, scoped to school or legal entity
// One user may hold multiple permission rows across different schools.
// ============================================================================

export const userPermissions = pgTable(
  "user_permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    level: permissionLevelEnum("level").notNull(),
    // Scope: at least one of these is set (null = network-wide, only valid for sysadmin/partner)
    schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
    legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id, { onDelete: "cascade" }),
    active: boolean("active").notNull().default(true),
    startDate: timestamp("start_date").defaultNow(),
    endDate: timestamp("end_date"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    userActiveIdx: index("user_perm_user_active_idx").on(table.userId, table.active),
  }),
);

// ============================================================================
// ORG STRUCTURE: legal entities, schools
// ============================================================================

export const legalEntities = pgTable("legal_entities", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 200 }).notNull(),
  entityType: entityTypeEnum("entity_type"),
  membershipStatus: membershipStatusEnum("membership_status"),
  ein: varchar("ein", { length: 20 }),
  nonprofitStatusSource: varchar("nonprofit_status_source", {
    enum: ["direct", "group_exemption"],
  }),
  address: text("address"),
  status: statusEnum("status"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const schoolTypeEnum = pgEnum("school_type", ["independent", "charter"]);

export const schools = pgTable("schools", {
  id: uuid("id").primaryKey().defaultRandom(),
  airtableId: varchar("airtable_id", { length: 50 }).unique(),
  legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id),
  name: varchar("name", { length: 200 }).notNull(),
  shortName: varchar("short_name", { length: 50 }),
  msgDisplayName: varchar("msg_display_name", { length: 50 }), // for channel naming
  slug: varchar("slug", { length: 100 }).unique(),
  schoolType: schoolTypeEnum("school_type").notNull().default("independent"),
  address: text("address"),
  city: varchar("city", { length: 80 }),
  state: varchar("state", { length: 2 }),
  zip: varchar("zip", { length: 10 }),
  phone: varchar("phone", { length: 40 }),
  email: varchar("email", { length: 255 }),
  website: varchar("website", { length: 255 }),
  logoUrl: varchar("logo_url", { length: 500 }),
  timezone: varchar("timezone", { length: 50 }).default("America/New_York"),
  settings: jsonb("settings"), // billing policies, enrollment settings, etc.
  status: statusEnum("status"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// STAFF ROLES: school-staff job definitions (e.g. "Treasurer", "Logo Design")
// These describe responsibilities at a school, not auth permissions.
// ============================================================================

export const staffRoles = pgTable("staff_roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 200 }).notNull(), // hierarchical name
  displayName: varchar("display_name", { length: 100 }).notNull(),
  simpleName: varchar("simple_name", { length: 100 }),
  description: text("description"),
  parentRoleId: uuid("parent_role_id"), // self-reference for hierarchy
  level: integer("level").notNull().default(1), // 1=top, 2=sub, 3=specific
  networkDefault: boolean("network_default").notNull().default(false),
  schoolId: uuid("school_id"), // null = network-wide
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const staffRoleResponsibilities = pgTable("staff_role_responsibilities", {
  id: uuid("id").primaryKey().defaultRandom(),
  staffRoleId: uuid("staff_role_id").references(() => staffRoles.id, {
    onDelete: "cascade",
  }),
  schoolId: uuid("school_id"),
  responsibility: text("responsibility").notNull(),
  frequency: varchar("frequency", { length: 100 }),
  purpose: text("purpose"),
  roleHolder: varchar("role_holder", { length: 100 }),
  sortOrder: integer("sort_order").default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const staffRoleAssignments = pgTable("staff_role_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  staffRoleId: uuid("staff_role_id")
    .notNull()
    .references(() => staffRoles.id),
  schoolId: uuid("school_id").references(() => schools.id),
  classroomId: uuid("classroom_id").references(() => classrooms.id),
  classroomYearId: uuid("classroom_year_id").references(() => classroomYears.id),
  legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id),
  active: boolean("active").notNull().default(true),
  startDate: timestamp("start_date").defaultNow(),
  endDate: timestamp("end_date"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Survey + final assignment workflow for staff role allocation discussions
export const staffRoleSurveys = pgTable(
  "staff_role_surveys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    staffRoleId: uuid("staff_role_id")
      .notNull()
      .references(() => staffRoles.id, { onDelete: "cascade" }),
    schoolId: uuid("school_id")
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    schoolYearId: uuid("school_year_id").references(() => schoolYears.id),
    skillExperienceRating: integer("skill_experience_rating").notNull(), // 1-10
    enthusiasmRating: integer("enthusiasm_rating").notNull(), // 1-10
    growthInterest: boolean("growth_interest").notNull(),
    surveyDate: timestamp("survey_date").defaultNow(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    uniqueResponse: unique().on(
      table.userId,
      table.staffRoleId,
      table.schoolId,
      table.schoolYearId,
    ),
  }),
);

// ============================================================================
// CALENDAR: school years, closures
// ============================================================================

export const schoolYears = pgTable("school_years", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id").references(() => schools.id),
  name: varchar("name", { length: 50 }).notNull(),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  isActive: boolean("is_active").notNull().default(false),
  networkDefault: boolean("network_default").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const calendarClosures = pgTable("calendar_closures", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  schoolYearId: uuid("school_year_id").references(() => schoolYears.id, {
    onDelete: "cascade",
  }),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  duration: integer("duration").default(1),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  networkDefault: boolean("network_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// ============================================================================
// CLASSROOMS + SCHEDULES (programOfferings merged into classroomSchedules)
// ============================================================================

export const classrooms = pgTable("classrooms", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id").notNull().references(() => schools.id),
  name: varchar("name", { length: 100 }).notNull(),
  level: classroomLevelEnum("level").notNull(),
  capacity: integer("capacity"),
  programType: varchar("program_type", {
    enum: ["continuous", "school_year"],
  })
    .notNull()
    .default("school_year"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Unified classroom schedule: serves as both schedule template (network default)
// and concrete program offering (e.g. "Full Day", "Before Care", "After Care")
export const classroomSchedules = pgTable("classroom_schedules", {
  id: uuid("id").primaryKey().defaultRandom(),
  classroomId: uuid("classroom_id").references(() => classrooms.id, {
    onDelete: "cascade",
  }), // null for network defaults
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  schoolYearId: uuid("school_year_id").references(() => schoolYears.id),

  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  level: classroomLevelEnum("level"), // for network templates
  networkDefault: boolean("network_default").notNull().default(false),

  // Dates (optional for continuous programs and network templates)
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),

  // Day-of-week availability
  mondayOpen: boolean("monday_open").notNull().default(false),
  tuesdayOpen: boolean("tuesday_open").notNull().default(false),
  wednesdayOpen: boolean("wednesday_open").notNull().default(false),
  thursdayOpen: boolean("thursday_open").notNull().default(false),
  fridayOpen: boolean("friday_open").notNull().default(false),
  saturdayOpen: boolean("saturday_open").notNull().default(false),
  sundayOpen: boolean("sunday_open").notNull().default(false),
  startTime: varchar("start_time", { length: 8 }), // HH:MM:SS
  endTime: varchar("end_time", { length: 8 }),

  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// TUITION: sliding scale + tuition plans
// ============================================================================

export const slidingScalePolicies = pgTable("sliding_scale_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id")
    .notNull()
    .references(() => schools.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const slidingScaleRules = pgTable("sliding_scale_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  policyId: uuid("policy_id")
    .notNull()
    .references(() => slidingScalePolicies.id, { onDelete: "cascade" }),
  minIncome: decimal("min_income", { precision: 12, scale: 2 }).notNull(),
  maxIncome: decimal("max_income", { precision: 12, scale: 2 }),
  discountPercentage: decimal("discount_percentage", { precision: 5, scale: 2 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const tuitionPlans = pgTable("tuition_plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  classroomId: uuid("classroom_id")
    .notNull()
    .references(() => classrooms.id, { onDelete: "cascade" }),
  classroomScheduleId: uuid("classroom_schedule_id")
    .notNull()
    .references(() => classroomSchedules.id, { onDelete: "cascade" }),
  schoolYearId: uuid("school_year_id").references(() => schoolYears.id),
  slidingScalePolicyId: uuid("sliding_scale_policy_id").references(
    () => slidingScalePolicies.id,
  ),
  name: varchar("name", { length: 100 }).notNull(),
  fullPrice: decimal("full_price", { precision: 10, scale: 2 }).notNull(),
  billingFrequency: varchar("billing_frequency", {
    enum: ["weekly", "monthly", "annually"],
  })
    .notNull()
    .default("monthly"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// FAMILIES: families, guardians, children, profiles
// ============================================================================

export const families = pgTable("families", {
  id: uuid("id").primaryKey().defaultRandom(),
  airtableId: varchar("airtable_id", { length: 50 }).unique(),
  name: varchar("name", { length: 200 }),
  lastName: varchar("last_name", { length: 100 }), // for channel naming
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Adult family member = an adult person's role in a specific family.
// Replaces the legacy `guardians` table per spec v2.1.
// Contact info (phone/address) lives on the person or family.
export const adultFamilyMembers = pgTable("adult_family_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  familyId: uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "cascade" }),
  personId: uuid("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" }),
  roleInFamily: adultFamilyRoleEnum("role_in_family").notNull().default("parent"),
  isPrimaryContact: boolean("is_primary_contact").notNull().default(false),
  canPickup: boolean("can_pickup").notNull().default(true),
  receivesBilling: boolean("receives_billing").notNull().default(true),
  receivesCommunications: boolean("receives_communications").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Adult school affiliation = an adult person's affiliation with a school over time.
// Spec v2.1 — answers "is this person currently part of this school?"
// Job-specific responsibilities live in staff_role_assignments.
export const adultSchoolAffiliations = pgTable("adult_school_affiliations", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: uuid("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id")
    .notNull()
    .references(() => schools.id, { onDelete: "cascade" }),
  role: adultSchoolAffiliationRoleEnum("role").notNull(),
  startDate: timestamp("start_date").defaultNow(),
  endDate: timestamp("end_date"),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const children = pgTable("children", {
  id: uuid("id").primaryKey().defaultRandom(),
  airtableId: varchar("airtable_id", { length: 50 }).unique(),
  personId: uuid("person_id")
    .notNull()
    .references(() => people.id, { onDelete: "cascade" })
    .unique(),
  schoolId: uuid("school_id").references(() => schools.id),
  familyId: uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "cascade" }),

  // Quick-access medical summaries; full detail in childHealthProfiles.
  allergies: jsonb("allergies"),
  dietaryRestrictions: jsonb("dietary_restrictions"),
  medicalInfo: jsonb("medical_info"),

  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const childHealthProfiles = pgTable("child_health_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),

  pediatricianName: varchar("pediatrician_name", { length: 255 }),
  pediatricianPhone: varchar("pediatrician_phone", { length: 20 }),
  pediatricianAddress: text("pediatrician_address"),

  preferredHospital: varchar("preferred_hospital", { length: 255 }),
  hospitalAddress: text("hospital_address"),
  hospitalPhone: varchar("hospital_phone", { length: 20 }),

  allergies: text("allergies"),
  medications: text("medications"),
  medicalConditions: text("medical_conditions"),
  dietaryRestrictions: text("dietary_restrictions"),

  emergencyContact1Name: varchar("emergency_contact_1_name", { length: 255 }),
  emergencyContact1Phone: varchar("emergency_contact_1_phone", { length: 20 }),
  emergencyContact1Relationship: varchar("emergency_contact_1_relationship", { length: 100 }),
  emergencyContact2Name: varchar("emergency_contact_2_name", { length: 255 }),
  emergencyContact2Phone: varchar("emergency_contact_2_phone", { length: 20 }),
  emergencyContact2Relationship: varchar("emergency_contact_2_relationship", { length: 100 }),

  bloodType: varchar("blood_type", { length: 10 }),
  insuranceProvider: varchar("insurance_provider", { length: 255 }),
  insurancePolicyNumber: varchar("insurance_policy_number", { length: 100 }),
  insuranceGroupNumber: varchar("insurance_group_number", { length: 100 }),

  specialNeeds: text("special_needs"),
  accommodationsRequired: text("accommodations_required"),

  lastUpdated: timestamp("last_updated").defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const childLearningProfiles = pgTable("child_learning_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),

  learningDiagnoses: text("learning_diagnoses"),
  developmentalDelays: text("developmental_delays"),
  cognitiveAssessments: text("cognitive_assessments"),
  speechLanguageNeeds: text("speech_language_needs"),
  occupationalTherapyNeeds: text("occupational_therapy_needs"),
  physicalTherapyNeeds: text("physical_therapy_needs"),

  hasIEP: boolean("has_iep").notNull().default(false),
  iepStartDate: timestamp("iep_start_date"),
  iepEndDate: timestamp("iep_end_date"),
  iepGoals: text("iep_goals"),
  iepAccommodations: text("iep_accommodations"),
  iepServices: text("iep_services"),

  has504Plan: boolean("has_504_plan").notNull().default(false),
  plan504StartDate: timestamp("plan_504_start_date"),
  plan504EndDate: timestamp("plan_504_end_date"),
  plan504Accommodations: text("plan_504_accommodations"),

  behaviorPlan: text("behavior_plan"),
  socialEmotionalNeeds: text("social_emotional_needs"),
  sensoryNeeds: text("sensory_needs"),
  communicationNeeds: text("communication_needs"),

  classroomAccommodations: text("classroom_accommodations"),
  assistiveTechnology: text("assistive_technology"),
  supportServices: text("support_services"),

  lastEvaluationDate: timestamp("last_evaluation_date"),
  nextEvaluationDue: timestamp("next_evaluation_due"),
  evaluatingPsychologist: varchar("evaluating_psychologist", { length: 255 }),
  caseManager: varchar("case_manager", { length: 255 }),
  caseManagerContact: varchar("case_manager_contact", { length: 100 }),

  transitionPlan: text("transition_plan"),
  postSecondaryGoals: text("post_secondary_goals"),

  parentConcerns: text("parent_concerns"),
  teacherObservations: text("teacher_observations"),
  strengthsInterests: text("strengths_interests"),
  additionalNotes: text("additional_notes"),

  lastUpdated: timestamp("last_updated").defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const transportationProfiles = pgTable("transportation_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),

  authorizedPickupPersons: text("authorized_pickup_persons"), // JSON
  primaryTransportation: varchar("primary_transportation", {
    enum: ["parent_pickup", "bus", "walking", "other"],
  })
    .notNull()
    .default("parent_pickup"),
  transportationNotes: text("transportation_notes"),

  emergencyPickupContact1Name: varchar("emergency_pickup_contact_1_name", { length: 255 }),
  emergencyPickupContact1Phone: varchar("emergency_pickup_contact_1_phone", { length: 20 }),
  emergencyPickupContact1Relationship: varchar("emergency_pickup_contact_1_relationship", { length: 100 }),
  emergencyPickupContact2Name: varchar("emergency_pickup_contact_2_name", { length: 255 }),
  emergencyPickupContact2Phone: varchar("emergency_pickup_contact_2_phone", { length: 20 }),
  emergencyPickupContact2Relationship: varchar("emergency_pickup_contact_2_relationship", { length: 100 }),

  fieldTripPermission: boolean("field_trip_permission").notNull().default(false),
  photoMediaConsent: boolean("photo_media_consent").notNull().default(false),
  photoMediaConsentDetails: text("photo_media_consent_details"),

  lastUpdated: timestamp("last_updated").defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const communicationPreferences = pgTable("communication_preferences", {
  id: uuid("id").primaryKey().defaultRandom(),
  adultFamilyMemberId: uuid("adult_family_member_id")
    .notNull()
    .references(() => adultFamilyMembers.id, { onDelete: "cascade" }),

  receiveBillingNotifications: boolean("receive_billing_notifications").notNull().default(true),
  billingPreferredMethod: varchar("billing_preferred_method", {
    enum: ["email", "text", "both"],
  })
    .notNull()
    .default("email"),

  receiveInvoices: boolean("receive_invoices").notNull().default(true),
  invoicePreferredMethod: varchar("invoice_preferred_method", {
    enum: ["email", "text", "both"],
  })
    .notNull()
    .default("email"),

  receiveRegularUpdates: boolean("receive_regular_updates").notNull().default(true),
  regularUpdatesPreferredMethod: varchar("regular_updates_preferred_method", {
    enum: ["email", "text", "both"],
  })
    .notNull()
    .default("email"),
  regularUpdatesFrequency: varchar("regular_updates_frequency", {
    enum: ["daily", "weekly", "as_needed"],
  })
    .notNull()
    .default("weekly"),

  receiveSignificantUpdates: boolean("receive_significant_updates").notNull().default(true),
  significantUpdatesPreferredMethod: varchar("significant_updates_preferred_method", {
    enum: ["email", "text", "phone", "all"],
  })
    .notNull()
    .default("phone"),

  receiveClassroomUpdates: boolean("receive_classroom_updates").notNull().default(true),
  classroomUpdatesPreferredMethod: varchar("classroom_updates_preferred_method", {
    enum: ["email", "text", "both"],
  })
    .notNull()
    .default("email"),
  classroomUpdatesFrequency: varchar("classroom_updates_frequency", {
    enum: ["weekly", "monthly", "quarterly"],
  })
    .notNull()
    .default("monthly"),

  receiveConferenceReminders: boolean("receive_conference_reminders").notNull().default(true),
  conferenceReminderPreferredMethod: varchar("conference_reminder_preferred_method", {
    enum: ["email", "text", "both"],
  })
    .notNull()
    .default("email"),

  lastConfirmedDate: timestamp("last_confirmed_date"),
  confirmedBy: uuid("confirmed_by").references(() => users.id),
  needsReconfirmation: boolean("needs_reconfirmation").notNull().default(false),

  lastUpdated: timestamp("last_updated").defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const incomeVerifications = pgTable("income_verifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  familyId: uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "cascade" }),
  schoolYearId: uuid("school_year_id")
    .notNull()
    .references(() => schoolYears.id),

  grossAnnualIncome: decimal("gross_annual_income", { precision: 10, scale: 2 }),
  incomeVerificationMethod: varchar("income_verification_method", {
    enum: [
      "tax_return", "pay_stubs", "employer_letter",
      "bank_statements", "self_employment", "other",
    ],
  }),

  documentationSubmitted: boolean("documentation_submitted").notNull().default(false),
  documentationDate: timestamp("documentation_date"),
  documentationNotes: text("documentation_notes"),

  verificationStatus: varchar("verification_status", {
    enum: ["pending", "approved", "denied", "needs_more_info"],
  })
    .notNull()
    .default("pending"),
  verifiedBy: uuid("verified_by").references(() => users.id),
  verificationDate: timestamp("verification_date"),
  verificationNotes: text("verification_notes"),

  approvedDiscountPercentage: decimal("approved_discount_percentage", { precision: 5, scale: 2 }),
  effectiveStartDate: timestamp("effective_start_date"),
  effectiveEndDate: timestamp("effective_end_date"),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const childDocuments = pgTable("child_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),
  documentType: varchar("document_type", {
    enum: [
      "medical_records", "immunization_records", "birth_certificate",
      "custody_agreement", "emergency_contact_form", "allergy_information",
      "medication_authorization", "physical_exam", "dental_exam",
      "vision_hearing_screening", "tuberculosis_test", "lead_screening",
    ],
  }).notNull(),
  documentName: varchar("document_name", { length: 255 }).notNull(),
  filePath: varchar("file_path", { length: 500 }),
  fileUrl: varchar("file_url", { length: 500 }),
  mimeType: varchar("mime_type", { length: 100 }),
  fileSize: integer("file_size"),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  isRequired: boolean("is_required").notNull().default(true),
  isSubmitted: boolean("is_submitted").notNull().default(false),
  submittedDate: timestamp("submitted_date"),
  expirationDate: timestamp("expiration_date"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// TEMPORAL ENROLLMENT: classroomYears, guideAssignments, enrollments
// ============================================================================

export const classroomYears = pgTable(
  "classroom_years",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    classroomId: uuid("classroom_id")
      .notNull()
      .references(() => classrooms.id),
    schoolYearId: uuid("school_year_id")
      .notNull()
      .references(() => schoolYears.id),
    schoolId: uuid("school_id")
      .notNull()
      .references(() => schools.id),

    startDate: timestamp("start_date"), // overrides school year if set
    endDate: timestamp("end_date"),

    maxCapacity: integer("max_capacity"),
    ageRangeMin: decimal("age_range_min", { precision: 3, scale: 1 }),
    ageRangeMax: decimal("age_range_max", { precision: 3, scale: 1 }),

    isActive: boolean("is_active").notNull().default(true),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    uniqueClassroomYear: unique().on(table.classroomId, table.schoolYearId),
  }),
);

export const guideAssignments = pgTable("guide_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  classroomYearId: uuid("classroom_year_id")
    .notNull()
    .references(() => classroomYears.id, { onDelete: "cascade" }),
  roleType: varchar("role_type", {
    enum: ["lead_guide", "assistant_guide", "specialist", "substitute"],
  }).notNull(),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    childId: uuid("child_id")
      .notNull()
      .references(() => children.id),
    classroomYearId: uuid("classroom_year_id")
      .notNull()
      .references(() => classroomYears.id),
    familyId: uuid("family_id")
      .notNull()
      .references(() => families.id),

    status: varchar("status", {
      enum: ["prospective", "enrolled", "graduated", "withdrawn", "transferred"],
    }).notNull(),

    startDate: timestamp("start_date"),
    endDate: timestamp("end_date"),

    tuitionAmount: decimal("tuition_amount", { precision: 10, scale: 2 }),
    tuitionFrequency: varchar("tuition_frequency", {
      enum: ["monthly", "quarterly", "annually", "weekly"],
    }).default("monthly"),
    financialAidAmount: decimal("financial_aid_amount", { precision: 10, scale: 2 }),
    finalTuitionAmount: decimal("final_tuition_amount", { precision: 10, scale: 2 }),

    notes: text("notes"),
    enrolledBy: uuid("enrolled_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    uniqueChildClassroomYear: unique().on(table.childId, table.classroomYearId),
  }),
);

export const enrollmentDocuments = pgTable("enrollment_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  enrollmentId: uuid("enrollment_id")
    .notNull()
    .references(() => enrollments.id, { onDelete: "cascade" }),
  documentType: varchar("document_type", {
    enum: [
      "enrollment_contract", "tuition_agreement", "photo_release",
      "media_consent", "pickup_authorization", "transportation_waiver",
      "field_trip_permission", "technology_agreement",
    ],
  }).notNull(),
  documentName: varchar("document_name", { length: 255 }).notNull(),
  filePath: varchar("file_path", { length: 500 }),
  fileUrl: varchar("file_url", { length: 500 }),
  mimeType: varchar("mime_type", { length: 100 }),
  fileSize: integer("file_size"),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  isRequired: boolean("is_required").notNull().default(true),
  isSubmitted: boolean("is_submitted").notNull().default(false),
  submittedDate: timestamp("submitted_date"),
  expirationDate: timestamp("expiration_date"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// ATTENDANCE (unified — old attendanceRecords dropped)
// ============================================================================

export const attendance = pgTable(
  "attendance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    classroomId: uuid("classroom_id").references(() => classrooms.id), // denormalized for fast classroom queries
    date: timestamp("date").notNull(),
    status: varchar("status", {
      enum: ["present", "absent", "late", "early_departure", "excused"],
    })
      .notNull()
      .default("present"),
    checkInTime: timestamp("check_in_time"),
    checkOutTime: timestamp("check_out_time"),
    method: varchar("method", {
      enum: ["teacher", "family_tablet", "qr_code"],
    })
      .notNull()
      .default("teacher"),
    recordedById: uuid("recorded_by_id").references(() => users.id),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    uniqueEnrollmentDate: unique().on(table.enrollmentId, table.date),
  }),
);

// ============================================================================
// LESSONS & OBSERVATIONS (student* references corrected to children)
// ============================================================================

export const lessons = pgTable("lessons", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  curriculumArea: varchar("curriculum_area", {
    enum: [
      "practical_life", "sensorial", "language", "mathematics",
      "cultural", "art", "music", "movement",
    ],
  }).notNull(),
  ageGroup: classroomLevelEnum("age_group").notNull(),
  sequence: integer("sequence"),
  prerequisites: uuid("prerequisite_ids").array(),
  materials: text("materials"),
  presentation: text("presentation"),
  variations: text("variations"),
  extensions: text("extensions"),
  networkDefault: boolean("network_default").default(false),
  schoolId: uuid("school_id").references(() => schools.id),
  createdById: uuid("created_by_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const lessonObservations = pgTable("lesson_observations", {
  id: uuid("id").primaryKey().defaultRandom(),
  lessonId: uuid("lesson_id")
    .notNull()
    .references(() => lessons.id),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id),
  classroomId: uuid("classroom_id")
    .notNull()
    .references(() => classrooms.id),
  observationType: varchar("observation_type", {
    enum: ["presentation", "practice", "mastery", "interest"],
  }).notNull(),
  observationDate: timestamp("observation_date").notNull(),
  observedById: uuid("observed_by_id")
    .notNull()
    .references(() => users.id),
  notes: text("notes"),
  studentResponse: varchar("student_response", {
    enum: ["eager", "interested", "neutral", "resistant", "not_ready"],
  }),
  skillLevel: varchar("skill_level", {
    enum: ["introduced", "developing", "proficient", "mastered"],
  }),
  nextSteps: text("next_steps"),
  followUpDate: timestamp("follow_up_date"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const studentYearGroups = pgTable(
  "student_year_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    childId: uuid("child_id")
      .notNull()
      .references(() => children.id),
    classroomId: uuid("classroom_id")
      .notNull()
      .references(() => classrooms.id),
    schoolYearId: uuid("school_year_id")
      .notNull()
      .references(() => schoolYears.id),
    yearGroup: varchar("year_group", {
      enum: ["first_year", "second_year", "third_year", "fourth_year", "fifth_year", "sixth_year"],
    }).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    uniqueChildYear: unique().on(table.childId, table.classroomId, table.schoolYearId),
  }),
);

export const assessments = pgTable("assessments", {
  id: uuid("id").primaryKey().defaultRandom(),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id),
  assessorId: uuid("assessor_id")
    .notNull()
    .references(() => users.id),
  type: varchar("type", {
    enum: ["observation", "portfolio", "standardized", "developmental"],
  }).notNull(),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  results: jsonb("results"),
  assessmentDate: timestamp("assessment_date").notNull(),
  isPublished: boolean("is_published").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// BILLING, INVOICES, PAYMENTS, BUDGETS
// ============================================================================

export const billingSetups = pgTable("billing_setups", {
  id: uuid("id").primaryKey().defaultRandom(),
  familyId: uuid("family_id")
    .notNull()
    .references(() => families.id, { onDelete: "cascade" }),
  billingSchedule: varchar("billing_schedule", {
    enum: ["monthly", "yearly"],
  })
    .notNull()
    .default("monthly"),
  autopayEnabled: boolean("autopay_enabled").notNull().default(false),
  paymentMethod: varchar("payment_method", {
    enum: ["bank_account", "credit_card", "manual"],
  })
    .notNull()
    .default("manual"),
  billRecipientName: varchar("bill_recipient_name", { length: 100 }),
  billRecipientEmail: varchar("bill_recipient_email", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const invoices = pgTable("invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  familyId: uuid("family_id")
    .notNull()
    .references(() => families.id),
  billingSetupId: uuid("billing_setup_id").references(() => billingSetups.id),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  dueDate: timestamp("due_date").notNull(),
  status: varchar("status", { enum: ["pending", "paid", "overdue"] }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  paymentDate: timestamp("payment_date").notNull(),
  paymentMethod: varchar("payment_method", {
    enum: ["bank_account", "credit_card", "manual"],
  }),
  status: varchar("status", { enum: ["pending", "completed", "failed"] }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const budgets = pgTable("budgets", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id")
    .notNull()
    .references(() => schools.id),
  schoolYearId: uuid("school_year_id")
    .notNull()
    .references(() => schoolYears.id),
  totalBudget: decimal("total_budget", { precision: 12, scale: 2 }),
  budgetNotes: text("budget_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const defaultBudgetCategories = pgTable("default_budget_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  type: varchar("type", { length: 50 }),
  description: text("description"),
  isVisibleInAddRevenue: boolean("is_visible_in_add_revenue").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// SUBSIDIES: public subsidy programs + CCAP tracking
// ============================================================================

export const publicSubsidyPrograms = pgTable("public_subsidy_programs", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id")
    .notNull()
    .references(() => schools.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", {
    enum: ["charter", "childcare_subsidy", "esa", "scholarship", "universal_preschool"],
  }).notNull(),
  description: text("description"),
  agencyName: varchar("agency_name", { length: 255 }),
  isActive: boolean("is_active").notNull().default(true),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  applicationDeadline: timestamp("application_deadline"),
  renewalPeriod: varchar("renewal_period", {
    enum: ["monthly", "quarterly", "annually", "per_school_year"],
  }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const subsidyRates = pgTable("subsidy_rates", {
  id: uuid("id").primaryKey().defaultRandom(),
  programId: uuid("program_id")
    .notNull()
    .references(() => publicSubsidyPrograms.id, { onDelete: "cascade" }),
  minAgeMonths: integer("min_age_months"),
  maxAgeMonths: integer("max_age_months"),
  gradeLevel: varchar("grade_level", {
    enum: ["pk3", "pk4", "k", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
  }),
  programYear: varchar("program_year", { enum: ["pk3", "pk4"] }),
  childType: varchar("child_type", {
    enum: ["baseline", "special_education", "low_income", "high_risk", "refugee", "foster_care", "homeless"],
  })
    .notNull()
    .default("baseline"),
  baseAmount: decimal("base_amount", { precision: 10, scale: 2 }).notNull(),
  billingFrequency: varchar("billing_frequency", {
    enum: ["monthly", "quarterly", "annually", "per_school_year"],
  }).notNull(),
  incomeEligibilityMin: decimal("income_eligibility_min", { precision: 12, scale: 2 }),
  incomeEligibilityMax: decimal("income_eligibility_max", { precision: 12, scale: 2 }),
  incomePhaseOutStart: decimal("income_phase_out_start", { precision: 12, scale: 2 }),
  incomePhaseOutEnd: decimal("income_phase_out_end", { precision: 12, scale: 2 }),
  phaseOutType: varchar("phase_out_type", {
    enum: ["linear", "stepped", "cliff"],
  }).default("linear"),
  baseFamilySize: integer("base_family_size").default(4),
  familySizeAdjustment: decimal("family_size_adjustment", { precision: 5, scale: 4 }).default("0.1000"),
  isActive: boolean("is_active").notNull().default(true),
  effectiveDate: timestamp("effective_date").notNull(),
  expirationDate: timestamp("expiration_date"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const ccapProviderRates = pgTable("ccap_provider_rates", {
  id: uuid("id").primaryKey().defaultRandom(),
  state: varchar("state", { length: 2 }).notNull(),
  county: varchar("county", { length: 100 }).notNull(),
  providerType: varchar("provider_type", {
    enum: ["center", "family_child_care", "group_family_child_care", "school_age_only"],
  }).notNull(),
  qualityRating: integer("quality_rating"),
  ageCategory: varchar("age_category", {
    enum: ["infant", "toddler", "preschool", "school_age"],
  }).notNull(),
  dailyRate: decimal("daily_rate", { precision: 10, scale: 2 }).notNull(),
  weeklyRate: decimal("weekly_rate", { precision: 10, scale: 2 }),
  monthlyRate: decimal("monthly_rate", { precision: 10, scale: 2 }),
  partTimeDailyRate: decimal("part_time_daily_rate", { precision: 10, scale: 2 }),
  partTimeWeeklyRate: decimal("part_time_weekly_rate", { precision: 10, scale: 2 }),
  registrationFee: decimal("registration_fee", { precision: 10, scale: 2 }),
  effectiveDate: timestamp("effective_date").notNull(),
  expirationDate: timestamp("expiration_date"),
  isActive: boolean("is_active").notNull().default(true),
  sourceDocument: varchar("source_document", { length: 255 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const ccapCopaymentSchedules = pgTable("ccap_copayment_schedules", {
  id: uuid("id").primaryKey().defaultRandom(),
  state: varchar("state", { length: 2 }).notNull(),
  county: varchar("county", { length: 100 }),
  familySize: integer("family_size").notNull(),
  incomeRangeMin: decimal("income_range_min", { precision: 12, scale: 2 }).notNull(),
  incomeRangeMax: decimal("income_range_max", { precision: 12, scale: 2 }),
  copaymentAmount: decimal("copayment_amount", { precision: 10, scale: 2 }).notNull(),
  copaymentPercentage: decimal("copayment_percentage", { precision: 5, scale: 2 }),
  additionalChildAdjustment: decimal("additional_child_adjustment", { precision: 10, scale: 2 }),
  maxFamilyCopayment: decimal("max_family_copayment", { precision: 10, scale: 2 }),
  effectiveDate: timestamp("effective_date").notNull(),
  expirationDate: timestamp("expiration_date"),
  isActive: boolean("is_active").notNull().default(true),
  sourceDocument: varchar("source_document", { length: 255 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const ccapStateConfigurations = pgTable("ccap_state_configurations", {
  id: uuid("id").primaryKey().defaultRandom(),
  state: varchar("state", { length: 2 }).notNull().unique(),
  stateName: varchar("state_name", { length: 100 }).notNull(),
  programName: varchar("program_name", { length: 255 }).notNull(),
  adminAgency: varchar("admin_agency", { length: 255 }).notNull(),
  incomeCalculationMethod: varchar("income_calculation_method", {
    enum: ["gross", "net", "adjusted_gross"],
  })
    .notNull()
    .default("gross"),
  fplPercentageLimit: integer("fpl_percentage_limit").notNull().default(185),
  hasQualityRatingSystem: boolean("has_quality_rating_system").notNull().default(false),
  qualityRatingName: varchar("quality_rating_name", { length: 100 }),
  maxQualityRating: integer("max_quality_rating").default(4),
  rateStructureType: varchar("rate_structure_type", {
    enum: ["statewide", "county", "region", "zip_code"],
  })
    .notNull()
    .default("county"),
  copaymentStructureType: varchar("copayment_structure_type", {
    enum: ["statewide", "county", "sliding_scale"],
  })
    .notNull()
    .default("sliding_scale"),
  allowsRegistrationFees: boolean("allows_registration_fees").notNull().default(true),
  maxAnnualRegistrationFee: decimal("max_annual_registration_fee", { precision: 10, scale: 2 }),
  websiteUrl: varchar("website_url", { length: 500 }),
  contactPhone: varchar("contact_phone", { length: 20 }),
  contactEmail: varchar("contact_email", { length: 255 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const childSubsidyAssignments = pgTable("child_subsidy_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  childId: uuid("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),
  programId: uuid("program_id")
    .notNull()
    .references(() => publicSubsidyPrograms.id, { onDelete: "cascade" }),
  rateId: uuid("rate_id")
    .notNull()
    .references(() => subsidyRates.id, { onDelete: "cascade" }),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date"),
  applicationDate: timestamp("application_date"),
  approvalDate: timestamp("approval_date"),
  applicationStatus: varchar("application_status", {
    enum: ["pending", "approved", "denied", "expired", "suspended", "under_review"],
  })
    .notNull()
    .default("pending"),
  approvedAmount: decimal("approved_amount", { precision: 10, scale: 2 }),
  familyIncomeAtApplication: decimal("family_income_at_application", { precision: 12, scale: 2 }),
  familySizeAtApplication: integer("family_size_at_application"),
  externalId: varchar("external_id", { length: 100 }),
  lastVerificationDate: timestamp("last_verification_date"),
  nextVerificationDue: timestamp("next_verification_due"),
  complianceNotes: text("compliance_notes"),
  caseworkerName: varchar("caseworker_name", { length: 255 }),
  caseworkerPhone: varchar("caseworker_phone", { length: 20 }),
  caseworkerEmail: varchar("caseworker_email", { length: 255 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// MESSAGING: channels, members, messages, templates
// ============================================================================

export const channels = pgTable(
  "channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    type: varchar("type", {
      enum: [
        "public", "semi_public", "private", "board", "advisory", "dm",
        "task_comments", "family_enrollment", "classroom_year", "school_wide",
      ],
    }).notNull(),
    scope: varchar("scope", {
      enum: ["network", "school", "classroom", "family", "enrollment"],
    })
      .notNull()
      .default("school"),

    schoolId: uuid("school_id").references(() => schools.id),
    classroomId: uuid("classroom_id").references(() => classrooms.id),
    classroomYearId: uuid("classroom_year_id").references(() => classroomYears.id),
    familyId: uuid("family_id").references(() => families.id),
    enrollmentId: uuid("enrollment_id").references(() => enrollments.id),
    legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id),
    taskId: uuid("task_id"), // FK declared via tasks.commentChannelId; circular avoided

    isArchived: boolean("is_archived").notNull().default(false),
    canDelete: boolean("can_delete").notNull().default(true),
    canArchive: boolean("can_archive").notNull().default(true),

    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    uniqueFamilyEnrollment: unique().on(table.familyId, table.enrollmentId),
  }),
);

export const channelMembers = pgTable("channel_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  channelId: uuid("channel_id")
    .references(() => channels.id, { onDelete: "cascade" })
    .notNull(),
  userId: uuid("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  joinedAt: timestamp("joined_at").defaultNow(),
  lastReadAt: timestamp("last_read_at"),
});

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  channelId: uuid("channel_id")
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  senderId: uuid("sender_id")
    .notNull()
    .references(() => users.id),
  content: text("content").notNull(),
  attachments: jsonb("attachments"),
  sentAt: timestamp("sent_at").defaultNow(),
  readBy: jsonb("read_by"),
  threadId: uuid("thread_id"),
  isPinned: boolean("is_pinned"),
  isUrgent: boolean("is_urgent"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const channelTemplates = pgTable("channel_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  type: varchar("type", {
    enum: ["public", "semi_public", "private", "board", "advisory", "dm", "task_comments"],
  }).notNull(),
  scope: varchar("scope", { enum: ["network", "school", "classroom"] }).notNull(),
  namePattern: varchar("name_pattern", { length: 200 }).notNull(),
  isRequired: boolean("is_required").notNull().default(true),
  autoCreate: boolean("auto_create").notNull().default(true),
  triggerEvent: varchar("trigger_event", {
    enum: ["school_created", "classroom_created", "always_exists"],
  }).notNull(),
  classroomLevel: classroomLevelEnum("classroom_level"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// TASKS
// ============================================================================

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  assignedToId: uuid("assigned_to_id").references(() => users.id),
  dueDate: timestamp("due_date"),
  priority: varchar("priority", {
    enum: ["low", "medium", "high", "urgent"],
  }).default("medium"),
  status: varchar("status", {
    enum: ["open", "in_progress", "completed", "overdue", "canceled"],
  }).default("open"),
  createdById: uuid("created_by_id").references(() => users.id),
  commentChannelId: uuid("comment_channel_id").references(() => channels.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// KNOWLEDGE BASE
// ============================================================================

export const knowledgePosts = pgTable("knowledge_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 255 }),
  body: text("body"),
  authorId: uuid("author_id").references(() => users.id),
  isPublished: boolean("is_published").default(false),
  visibility: varchar("visibility", { enum: ["public", "school", "private"] }),
  schoolId: uuid("school_id").references(() => schools.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const knowledgeTags = pgTable("knowledge_tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const knowledgePostTags = pgTable("knowledge_post_tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => knowledgePosts.id, { onDelete: "cascade" }),
  tagId: uuid("tag_id")
    .notNull()
    .references(() => knowledgeTags.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const knowledgeQuestions = pgTable("knowledge_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => knowledgePosts.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  question: text("question").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const knowledgeAnswers = pgTable("knowledge_answers", {
  id: uuid("id").primaryKey().defaultRandom(),
  questionId: uuid("question_id")
    .notNull()
    .references(() => knowledgeQuestions.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  answer: text("answer").notNull(),
  isAccepted: boolean("is_accepted").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const knowledgeRatings = pgTable("knowledge_ratings", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => knowledgePosts.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  rating: integer("rating").notNull(), // 1-5
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const knowledgeLikes = pgTable("knowledge_likes", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => knowledgePosts.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

export const knowledgeViews = pgTable("knowledge_views", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => knowledgePosts.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id),
  viewedAt: timestamp("viewed_at").defaultNow(),
});

// ============================================================================
// ONBOARDING
// ============================================================================

export const onboardingChecklists = pgTable("onboarding_checklists", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 200 }).notNull(),
  description: text("description"),
  type: varchar("type", { enum: ["network", "school", "role"] }).notNull(),
  schoolId: uuid("school_id").references(() => schools.id),
  staffRoleId: uuid("staff_role_id").references(() => staffRoles.id),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const onboardingItems = pgTable("onboarding_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  checklistId: uuid("checklist_id")
    .notNull()
    .references(() => onboardingChecklists.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  order: integer("order").notNull(),
  isRequired: boolean("is_required").notNull().default(true),
  dueInDays: integer("due_in_days"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const onboardingCompletions = pgTable("onboarding_completions", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id")
    .notNull()
    .references(() => onboardingItems.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id),
  familyId: uuid("family_id").references(() => families.id),
  completedAt: timestamp("completed_at").defaultNow(),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ============================================================================
// TEMPLATES & POLICIES
// ============================================================================

export const templates = pgTable("templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 200 }).notNull(),
  description: text("description"),
  type: varchar("type", { enum: ["email", "document", "form", "policy"] }).notNull(),
  content: text("content").notNull(),
  schoolId: uuid("school_id").references(() => schools.id),
  legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id),
  isActive: boolean("is_active").notNull().default(true),
  createdById: uuid("created_by_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const policyDocuments = pgTable("policy_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  content: text("content"),
  fileUrl: varchar("file_url", { length: 255 }),
  version: varchar("version", { length: 20 }),
  schoolId: uuid("school_id").references(() => schools.id),
  legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id),
  isActive: boolean("is_active").notNull().default(true),
  approvedAt: timestamp("approved_at"),
  approvedById: uuid("approved_by_id").references(() => users.id),
  createdById: uuid("created_by_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// GOVERNANCE: board meetings, resolutions, votes
// ============================================================================

export const boardMeetings = pgTable("board_meetings", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  meetingDate: timestamp("meeting_date").notNull(),
  location: varchar("location", { length: 255 }),
  agenda: text("agenda"),
  minutes: text("minutes"),
  legalEntityId: uuid("legal_entity_id")
    .notNull()
    .references(() => legalEntities.id),
  status: varchar("status", {
    enum: ["scheduled", "in_progress", "completed", "cancelled"],
  })
    .notNull()
    .default("scheduled"),
  createdById: uuid("created_by_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const boardResolutions = pgTable("board_resolutions", {
  id: uuid("id").primaryKey().defaultRandom(),
  meetingId: uuid("meeting_id").references(() => boardMeetings.id),
  policyDocumentId: uuid("policy_document_id").references(() => policyDocuments.id),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  resolutionText: text("resolution_text").notNull(),
  votesFor: integer("votes_for").default(0),
  votesAgainst: integer("votes_against").default(0),
  votesAbstain: integer("votes_abstain").default(0),
  status: varchar("status", {
    enum: ["proposed", "passed", "rejected", "tabled"],
  })
    .notNull()
    .default("proposed"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const boardVotes = pgTable("board_votes", {
  id: uuid("id").primaryKey().defaultRandom(),
  resolutionId: uuid("resolution_id")
    .notNull()
    .references(() => boardResolutions.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  vote: varchar("vote", { enum: ["for", "against", "abstain"] }).notNull(),
  comment: text("comment"),
  votedAt: timestamp("voted_at").defaultNow(),
});

// ============================================================================
// ANALYTICS
// ============================================================================

export const enrollmentProjections = pgTable("enrollment_projections", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id")
    .notNull()
    .references(() => schools.id),
  schoolYearId: uuid("school_year_id")
    .notNull()
    .references(() => schoolYears.id),
  classroomLevel: classroomLevelEnum("classroom_level").notNull(),
  projectedEnrollment: integer("projected_enrollment").notNull(),
  actualEnrollment: integer("actual_enrollment"),
  openSlots: integer("open_slots"),
  waitlistCount: integer("waitlist_count"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const fundraisingAnalytics = pgTable("fundraising_analytics", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id").references(() => schools.id),
  legalEntityId: uuid("legal_entity_id").references(() => legalEntities.id),
  period: varchar("period", { length: 20 }).notNull(),
  totalRaised: decimal("total_raised", { precision: 12, scale: 2 }),
  targetAmount: decimal("target_amount", { precision: 12, scale: 2 }),
  donorCount: integer("donor_count"),
  averageDonation: decimal("average_donation", { precision: 10, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// USER INVITATIONS
// ============================================================================

export const userInvitations = pgTable("user_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull(),
  firstName: varchar("first_name", { length: 100 }),
  lastName: varchar("last_name", { length: 100 }),
  status: varchar("status", {
    enum: ["pending", "accepted", "expired", "cancelled"],
  })
    .notNull()
    .default("pending"),
  token: varchar("token", { length: 255 }).notNull().unique(),
  invitedBy: uuid("invited_by")
    .notNull()
    .references(() => users.id),
  expiresAt: timestamp("expires_at").notNull(),
  acceptedAt: timestamp("accepted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// FOUNDATIONAL: DOCUMENTS, AUDIT LOGS, EMAIL TEMPLATES (spec v2.1)
// ============================================================================

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerType: documentOwnerTypeEnum("owner_type").notNull(),
  ownerId: uuid("owner_id").notNull(),
  category: text("category"),
  title: text("title").notNull(),
  description: text("description"),
  url: text("url").notNull(),
  mimeType: text("mime_type"),
  sizeBytes: integer("size_bytes"),
  uploadedByPersonId: uuid("uploaded_by_person_id").references(() => people.id),
  uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id),
  isArchived: boolean("is_archived").default(false),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: uuid("actor_user_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id"),
  schoolId: uuid("school_id").references(() => schools.id),
  before: jsonb("before"),
  after: jsonb("after"),
  metadata: jsonb("metadata"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
});

export const emailTemplates = pgTable("email_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  schoolId: uuid("school_id").references(() => schools.id),
  key: text("key").notNull(),
  subject: text("subject").notNull(),
  bodyHtml: text("body_html").notNull(),
  bodyText: text("body_text"),
  version: integer("version").default(1).notNull(),
  isActive: boolean("is_active").default(true),
  description: text("description"),
  variables: jsonb("variables"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// ============================================================================
// RELATIONS
// ============================================================================

export const peopleRelations = relations(people, ({ one, many }) => ({
  user: one(users, { fields: [people.id], references: [users.personId] }),
  child: one(children, { fields: [people.id], references: [children.personId] }),
  emailAddresses: many(emailAddresses),
  phoneNumbers: many(phoneNumbers),
  addresses: many(addresses),
  familyMemberships: many(adultFamilyMembers),
  schoolAffiliations: many(adultSchoolAffiliations),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  person: one(people, { fields: [users.personId], references: [people.id] }),
  permissions: many(userPermissions),
  staffRoleAssignments: many(staffRoleAssignments),
  guideAssignments: many(guideAssignments),
  sentMessages: many(messages),
  channelMemberships: many(channelMembers),
  assignedTasks: many(tasks, { relationName: "assignedTasks" }),
  createdTasks: many(tasks, { relationName: "createdTasks" }),
  knowledgePosts: many(knowledgePosts),
}));

export const emailAddressesRelations = relations(emailAddresses, ({ one }) => ({
  person: one(people, { fields: [emailAddresses.personId], references: [people.id] }),
}));

export const phoneNumbersRelations = relations(phoneNumbers, ({ one }) => ({
  person: one(people, { fields: [phoneNumbers.personId], references: [people.id] }),
  family: one(families, { fields: [phoneNumbers.familyId], references: [families.id] }),
}));

export const addressesRelations = relations(addresses, ({ one }) => ({
  person: one(people, { fields: [addresses.personId], references: [people.id] }),
  family: one(families, { fields: [addresses.familyId], references: [families.id] }),
}));

export const adultFamilyMembersRelations = relations(adultFamilyMembers, ({ one }) => ({
  family: one(families, { fields: [adultFamilyMembers.familyId], references: [families.id] }),
  person: one(people, { fields: [adultFamilyMembers.personId], references: [people.id] }),
}));

export const adultSchoolAffiliationsRelations = relations(adultSchoolAffiliations, ({ one }) => ({
  person: one(people, { fields: [adultSchoolAffiliations.personId], references: [people.id] }),
  school: one(schools, { fields: [adultSchoolAffiliations.schoolId], references: [schools.id] }),
}));

export const userPermissionsRelations = relations(userPermissions, ({ one }) => ({
  user: one(users, { fields: [userPermissions.userId], references: [users.id] }),
  school: one(schools, { fields: [userPermissions.schoolId], references: [schools.id] }),
  legalEntity: one(legalEntities, {
    fields: [userPermissions.legalEntityId],
    references: [legalEntities.id],
  }),
}));

export const legalEntitiesRelations = relations(legalEntities, ({ many }) => ({
  schools: many(schools),
  boardMeetings: many(boardMeetings),
  policyDocuments: many(policyDocuments),
}));

export const schoolsRelations = relations(schools, ({ one, many }) => ({
  legalEntity: one(legalEntities, {
    fields: [schools.legalEntityId],
    references: [legalEntities.id],
  }),
  classrooms: many(classrooms),
  schoolYears: many(schoolYears),
  staffRoleAssignments: many(staffRoleAssignments),
  channels: many(channels),
}));

export const staffRolesRelations = relations(staffRoles, ({ many, one }) => ({
  responsibilities: many(staffRoleResponsibilities),
  assignments: many(staffRoleAssignments),
  surveys: many(staffRoleSurveys),
  school: one(schools, { fields: [staffRoles.schoolId], references: [schools.id] }),
}));

export const staffRoleResponsibilitiesRelations = relations(
  staffRoleResponsibilities,
  ({ one }) => ({
    staffRole: one(staffRoles, {
      fields: [staffRoleResponsibilities.staffRoleId],
      references: [staffRoles.id],
    }),
  }),
);

export const staffRoleAssignmentsRelations = relations(staffRoleAssignments, ({ one }) => ({
  user: one(users, { fields: [staffRoleAssignments.userId], references: [users.id] }),
  staffRole: one(staffRoles, {
    fields: [staffRoleAssignments.staffRoleId],
    references: [staffRoles.id],
  }),
  school: one(schools, { fields: [staffRoleAssignments.schoolId], references: [schools.id] }),
  classroom: one(classrooms, {
    fields: [staffRoleAssignments.classroomId],
    references: [classrooms.id],
  }),
  classroomYear: one(classroomYears, {
    fields: [staffRoleAssignments.classroomYearId],
    references: [classroomYears.id],
  }),
  legalEntity: one(legalEntities, {
    fields: [staffRoleAssignments.legalEntityId],
    references: [legalEntities.id],
  }),
}));

export const staffRoleSurveysRelations = relations(staffRoleSurveys, ({ one }) => ({
  user: one(users, { fields: [staffRoleSurveys.userId], references: [users.id] }),
  staffRole: one(staffRoles, {
    fields: [staffRoleSurveys.staffRoleId],
    references: [staffRoles.id],
  }),
  school: one(schools, { fields: [staffRoleSurveys.schoolId], references: [schools.id] }),
  schoolYear: one(schoolYears, {
    fields: [staffRoleSurveys.schoolYearId],
    references: [schoolYears.id],
  }),
}));

export const schoolYearsRelations = relations(schoolYears, ({ one, many }) => ({
  school: one(schools, { fields: [schoolYears.schoolId], references: [schools.id] }),
  closures: many(calendarClosures),
  classroomYears: many(classroomYears),
}));

export const calendarClosuresRelations = relations(calendarClosures, ({ one }) => ({
  school: one(schools, { fields: [calendarClosures.schoolId], references: [schools.id] }),
  schoolYear: one(schoolYears, {
    fields: [calendarClosures.schoolYearId],
    references: [schoolYears.id],
  }),
}));

export const classroomsRelations = relations(classrooms, ({ one, many }) => ({
  school: one(schools, { fields: [classrooms.schoolId], references: [schools.id] }),
  schedules: many(classroomSchedules),
  tuitionPlans: many(tuitionPlans),
  classroomYears: many(classroomYears),
}));

export const classroomSchedulesRelations = relations(classroomSchedules, ({ one, many }) => ({
  classroom: one(classrooms, {
    fields: [classroomSchedules.classroomId],
    references: [classrooms.id],
  }),
  school: one(schools, { fields: [classroomSchedules.schoolId], references: [schools.id] }),
  schoolYear: one(schoolYears, {
    fields: [classroomSchedules.schoolYearId],
    references: [schoolYears.id],
  }),
  tuitionPlans: many(tuitionPlans),
}));

export const slidingScalePoliciesRelations = relations(slidingScalePolicies, ({ one, many }) => ({
  school: one(schools, { fields: [slidingScalePolicies.schoolId], references: [schools.id] }),
  rules: many(slidingScaleRules),
  tuitionPlans: many(tuitionPlans),
}));

export const slidingScaleRulesRelations = relations(slidingScaleRules, ({ one }) => ({
  policy: one(slidingScalePolicies, {
    fields: [slidingScaleRules.policyId],
    references: [slidingScalePolicies.id],
  }),
}));

export const tuitionPlansRelations = relations(tuitionPlans, ({ one }) => ({
  classroom: one(classrooms, { fields: [tuitionPlans.classroomId], references: [classrooms.id] }),
  classroomSchedule: one(classroomSchedules, {
    fields: [tuitionPlans.classroomScheduleId],
    references: [classroomSchedules.id],
  }),
  schoolYear: one(schoolYears, {
    fields: [tuitionPlans.schoolYearId],
    references: [schoolYears.id],
  }),
  slidingScalePolicy: one(slidingScalePolicies, {
    fields: [tuitionPlans.slidingScalePolicyId],
    references: [slidingScalePolicies.id],
  }),
}));

export const familiesRelations = relations(families, ({ many }) => ({
  children: many(children),
  adultMembers: many(adultFamilyMembers),
  phoneNumbers: many(phoneNumbers),
  addresses: many(addresses),
  billingSetups: many(billingSetups),
  invoices: many(invoices),
  incomeVerifications: many(incomeVerifications),
  channels: many(channels),
  enrollments: many(enrollments),
}));

export const childrenRelations = relations(children, ({ one, many }) => ({
  person: one(people, { fields: [children.personId], references: [people.id] }),
  school: one(schools, { fields: [children.schoolId], references: [schools.id] }),
  family: one(families, { fields: [children.familyId], references: [families.id] }),
  enrollments: many(enrollments),
  subsidyAssignments: many(childSubsidyAssignments),
  healthProfile: one(childHealthProfiles),
  learningProfile: one(childLearningProfiles),
  transportationProfile: one(transportationProfiles),
  documents: many(childDocuments),
  observations: many(lessonObservations),
  assessments: many(assessments),
}));

export const childHealthProfilesRelations = relations(childHealthProfiles, ({ one }) => ({
  child: one(children, { fields: [childHealthProfiles.childId], references: [children.id] }),
  updatedByUser: one(users, {
    fields: [childHealthProfiles.updatedBy],
    references: [users.id],
  }),
}));

export const childLearningProfilesRelations = relations(childLearningProfiles, ({ one }) => ({
  child: one(children, {
    fields: [childLearningProfiles.childId],
    references: [children.id],
  }),
  updatedByUser: one(users, {
    fields: [childLearningProfiles.updatedBy],
    references: [users.id],
  }),
}));

export const transportationProfilesRelations = relations(
  transportationProfiles,
  ({ one }) => ({
    child: one(children, {
      fields: [transportationProfiles.childId],
      references: [children.id],
    }),
    updatedByUser: one(users, {
      fields: [transportationProfiles.updatedBy],
      references: [users.id],
    }),
  }),
);

export const communicationPreferencesRelations = relations(
  communicationPreferences,
  ({ one }) => ({
    adultFamilyMember: one(adultFamilyMembers, {
      fields: [communicationPreferences.adultFamilyMemberId],
      references: [adultFamilyMembers.id],
    }),
  }),
);

export const incomeVerificationsRelations = relations(incomeVerifications, ({ one }) => ({
  family: one(families, { fields: [incomeVerifications.familyId], references: [families.id] }),
  schoolYear: one(schoolYears, {
    fields: [incomeVerifications.schoolYearId],
    references: [schoolYears.id],
  }),
}));

export const childDocumentsRelations = relations(childDocuments, ({ one }) => ({
  child: one(children, { fields: [childDocuments.childId], references: [children.id] }),
}));

export const classroomYearsRelations = relations(classroomYears, ({ one, many }) => ({
  classroom: one(classrooms, {
    fields: [classroomYears.classroomId],
    references: [classrooms.id],
  }),
  schoolYear: one(schoolYears, {
    fields: [classroomYears.schoolYearId],
    references: [schoolYears.id],
  }),
  school: one(schools, { fields: [classroomYears.schoolId], references: [schools.id] }),
  enrollments: many(enrollments),
  guideAssignments: many(guideAssignments),
  channels: many(channels),
}));

export const guideAssignmentsRelations = relations(guideAssignments, ({ one }) => ({
  user: one(users, { fields: [guideAssignments.userId], references: [users.id] }),
  classroomYear: one(classroomYears, {
    fields: [guideAssignments.classroomYearId],
    references: [classroomYears.id],
  }),
}));

export const enrollmentsRelations = relations(enrollments, ({ one, many }) => ({
  child: one(children, { fields: [enrollments.childId], references: [children.id] }),
  family: one(families, { fields: [enrollments.familyId], references: [families.id] }),
  classroomYear: one(classroomYears, {
    fields: [enrollments.classroomYearId],
    references: [classroomYears.id],
  }),
  enrolledByUser: one(users, {
    fields: [enrollments.enrolledBy],
    references: [users.id],
  }),
  documents: many(enrollmentDocuments),
  attendance: many(attendance),
  channels: many(channels),
}));

export const enrollmentDocumentsRelations = relations(enrollmentDocuments, ({ one }) => ({
  enrollment: one(enrollments, {
    fields: [enrollmentDocuments.enrollmentId],
    references: [enrollments.id],
  }),
}));

export const attendanceRelations = relations(attendance, ({ one }) => ({
  enrollment: one(enrollments, {
    fields: [attendance.enrollmentId],
    references: [enrollments.id],
  }),
  recordedBy: one(users, { fields: [attendance.recordedById], references: [users.id] }),
}));

export const lessonsRelations = relations(lessons, ({ one, many }) => ({
  school: one(schools, { fields: [lessons.schoolId], references: [schools.id] }),
  createdBy: one(users, { fields: [lessons.createdById], references: [users.id] }),
  observations: many(lessonObservations),
}));

export const lessonObservationsRelations = relations(lessonObservations, ({ one }) => ({
  lesson: one(lessons, { fields: [lessonObservations.lessonId], references: [lessons.id] }),
  child: one(children, {
    fields: [lessonObservations.childId],
    references: [children.id],
  }),
  classroom: one(classrooms, {
    fields: [lessonObservations.classroomId],
    references: [classrooms.id],
  }),
  observedBy: one(users, {
    fields: [lessonObservations.observedById],
    references: [users.id],
  }),
}));

export const studentYearGroupsRelations = relations(studentYearGroups, ({ one }) => ({
  child: one(children, { fields: [studentYearGroups.childId], references: [children.id] }),
  classroom: one(classrooms, {
    fields: [studentYearGroups.classroomId],
    references: [classrooms.id],
  }),
  schoolYear: one(schoolYears, {
    fields: [studentYearGroups.schoolYearId],
    references: [schoolYears.id],
  }),
}));

export const assessmentsRelations = relations(assessments, ({ one }) => ({
  child: one(children, { fields: [assessments.childId], references: [children.id] }),
  assessor: one(users, { fields: [assessments.assessorId], references: [users.id] }),
}));

export const billingSetupsRelations = relations(billingSetups, ({ one, many }) => ({
  family: one(families, { fields: [billingSetups.familyId], references: [families.id] }),
  invoices: many(invoices),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  family: one(families, { fields: [invoices.familyId], references: [families.id] }),
  billingSetup: one(billingSetups, {
    fields: [invoices.billingSetupId],
    references: [billingSetups.id],
  }),
  payments: many(payments),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  invoice: one(invoices, { fields: [payments.invoiceId], references: [invoices.id] }),
}));

export const publicSubsidyProgramsRelations = relations(
  publicSubsidyPrograms,
  ({ one, many }) => ({
    school: one(schools, {
      fields: [publicSubsidyPrograms.schoolId],
      references: [schools.id],
    }),
    rates: many(subsidyRates),
    assignments: many(childSubsidyAssignments),
  }),
);

export const subsidyRatesRelations = relations(subsidyRates, ({ one, many }) => ({
  program: one(publicSubsidyPrograms, {
    fields: [subsidyRates.programId],
    references: [publicSubsidyPrograms.id],
  }),
  assignments: many(childSubsidyAssignments),
}));

export const childSubsidyAssignmentsRelations = relations(
  childSubsidyAssignments,
  ({ one }) => ({
    child: one(children, {
      fields: [childSubsidyAssignments.childId],
      references: [children.id],
    }),
    program: one(publicSubsidyPrograms, {
      fields: [childSubsidyAssignments.programId],
      references: [publicSubsidyPrograms.id],
    }),
    rate: one(subsidyRates, {
      fields: [childSubsidyAssignments.rateId],
      references: [subsidyRates.id],
    }),
  }),
);

export const channelsRelations = relations(channels, ({ many, one }) => ({
  members: many(channelMembers),
  messages: many(messages),
  school: one(schools, { fields: [channels.schoolId], references: [schools.id] }),
  classroom: one(classrooms, {
    fields: [channels.classroomId],
    references: [classrooms.id],
  }),
  classroomYear: one(classroomYears, {
    fields: [channels.classroomYearId],
    references: [classroomYears.id],
  }),
  family: one(families, { fields: [channels.familyId], references: [families.id] }),
  enrollment: one(enrollments, {
    fields: [channels.enrollmentId],
    references: [enrollments.id],
  }),
  legalEntity: one(legalEntities, {
    fields: [channels.legalEntityId],
    references: [legalEntities.id],
  }),
}));

export const channelMembersRelations = relations(channelMembers, ({ one }) => ({
  channel: one(channels, { fields: [channelMembers.channelId], references: [channels.id] }),
  user: one(users, { fields: [channelMembers.userId], references: [users.id] }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  channel: one(channels, { fields: [messages.channelId], references: [channels.id] }),
  sender: one(users, { fields: [messages.senderId], references: [users.id] }),
}));

export const tasksRelations = relations(tasks, ({ one }) => ({
  assignedTo: one(users, {
    fields: [tasks.assignedToId],
    references: [users.id],
    relationName: "assignedTasks",
  }),
  createdBy: one(users, {
    fields: [tasks.createdById],
    references: [users.id],
    relationName: "createdTasks",
  }),
  commentChannel: one(channels, {
    fields: [tasks.commentChannelId],
    references: [channels.id],
  }),
}));

export const knowledgePostsRelations = relations(knowledgePosts, ({ one, many }) => ({
  author: one(users, { fields: [knowledgePosts.authorId], references: [users.id] }),
  school: one(schools, { fields: [knowledgePosts.schoolId], references: [schools.id] }),
  tags: many(knowledgePostTags),
  questions: many(knowledgeQuestions),
  ratings: many(knowledgeRatings),
  likes: many(knowledgeLikes),
  views: many(knowledgeViews),
}));

export const knowledgeTagsRelations = relations(knowledgeTags, ({ many }) => ({
  posts: many(knowledgePostTags),
}));

export const knowledgePostTagsRelations = relations(knowledgePostTags, ({ one }) => ({
  post: one(knowledgePosts, {
    fields: [knowledgePostTags.postId],
    references: [knowledgePosts.id],
  }),
  tag: one(knowledgeTags, {
    fields: [knowledgePostTags.tagId],
    references: [knowledgeTags.id],
  }),
}));

export const knowledgeQuestionsRelations = relations(knowledgeQuestions, ({ one, many }) => ({
  post: one(knowledgePosts, {
    fields: [knowledgeQuestions.postId],
    references: [knowledgePosts.id],
  }),
  user: one(users, { fields: [knowledgeQuestions.userId], references: [users.id] }),
  answers: many(knowledgeAnswers),
}));

export const knowledgeAnswersRelations = relations(knowledgeAnswers, ({ one }) => ({
  question: one(knowledgeQuestions, {
    fields: [knowledgeAnswers.questionId],
    references: [knowledgeQuestions.id],
  }),
  user: one(users, { fields: [knowledgeAnswers.userId], references: [users.id] }),
}));

export const onboardingChecklistsRelations = relations(
  onboardingChecklists,
  ({ one, many }) => ({
    school: one(schools, {
      fields: [onboardingChecklists.schoolId],
      references: [schools.id],
    }),
    staffRole: one(staffRoles, {
      fields: [onboardingChecklists.staffRoleId],
      references: [staffRoles.id],
    }),
    items: many(onboardingItems),
  }),
);

export const onboardingItemsRelations = relations(onboardingItems, ({ one, many }) => ({
  checklist: one(onboardingChecklists, {
    fields: [onboardingItems.checklistId],
    references: [onboardingChecklists.id],
  }),
  completions: many(onboardingCompletions),
}));

export const onboardingCompletionsRelations = relations(onboardingCompletions, ({ one }) => ({
  item: one(onboardingItems, {
    fields: [onboardingCompletions.itemId],
    references: [onboardingItems.id],
  }),
  user: one(users, { fields: [onboardingCompletions.userId], references: [users.id] }),
  family: one(families, {
    fields: [onboardingCompletions.familyId],
    references: [families.id],
  }),
}));

export const templatesRelations = relations(templates, ({ one }) => ({
  school: one(schools, { fields: [templates.schoolId], references: [schools.id] }),
  legalEntity: one(legalEntities, {
    fields: [templates.legalEntityId],
    references: [legalEntities.id],
  }),
  createdBy: one(users, { fields: [templates.createdById], references: [users.id] }),
}));

export const policyDocumentsRelations = relations(policyDocuments, ({ one, many }) => ({
  school: one(schools, { fields: [policyDocuments.schoolId], references: [schools.id] }),
  legalEntity: one(legalEntities, {
    fields: [policyDocuments.legalEntityId],
    references: [legalEntities.id],
  }),
  approvedBy: one(users, {
    fields: [policyDocuments.approvedById],
    references: [users.id],
  }),
  createdBy: one(users, { fields: [policyDocuments.createdById], references: [users.id] }),
  resolutions: many(boardResolutions),
}));

export const boardMeetingsRelations = relations(boardMeetings, ({ one, many }) => ({
  legalEntity: one(legalEntities, {
    fields: [boardMeetings.legalEntityId],
    references: [legalEntities.id],
  }),
  createdBy: one(users, { fields: [boardMeetings.createdById], references: [users.id] }),
  resolutions: many(boardResolutions),
}));

export const boardResolutionsRelations = relations(boardResolutions, ({ one, many }) => ({
  meeting: one(boardMeetings, {
    fields: [boardResolutions.meetingId],
    references: [boardMeetings.id],
  }),
  policyDocument: one(policyDocuments, {
    fields: [boardResolutions.policyDocumentId],
    references: [policyDocuments.id],
  }),
  votes: many(boardVotes),
}));

export const boardVotesRelations = relations(boardVotes, ({ one }) => ({
  resolution: one(boardResolutions, {
    fields: [boardVotes.resolutionId],
    references: [boardResolutions.id],
  }),
  user: one(users, { fields: [boardVotes.userId], references: [users.id] }),
}));

export const enrollmentProjectionsRelations = relations(enrollmentProjections, ({ one }) => ({
  school: one(schools, { fields: [enrollmentProjections.schoolId], references: [schools.id] }),
  schoolYear: one(schoolYears, {
    fields: [enrollmentProjections.schoolYearId],
    references: [schoolYears.id],
  }),
}));

export const fundraisingAnalyticsRelations = relations(fundraisingAnalytics, ({ one }) => ({
  school: one(schools, { fields: [fundraisingAnalytics.schoolId], references: [schools.id] }),
  legalEntity: one(legalEntities, {
    fields: [fundraisingAnalytics.legalEntityId],
    references: [legalEntities.id],
  }),
}));

// ============================================================================
// TYPE EXPORTS
// ============================================================================

export type Person = typeof people.$inferSelect;
export type InsertPerson = typeof people.$inferInsert;
export type User = typeof users.$inferSelect;
export type UserWithPerson = User & { person: Person };
export type UpsertUser = typeof users.$inferInsert;
export type InsertUser = typeof users.$inferInsert;
export type EmailAddress = typeof emailAddresses.$inferSelect;
export type InsertEmailAddress = typeof emailAddresses.$inferInsert;
export type PhoneNumber = typeof phoneNumbers.$inferSelect;
export type InsertPhoneNumber = typeof phoneNumbers.$inferInsert;
export type Address = typeof addresses.$inferSelect;
export type InsertAddress = typeof addresses.$inferInsert;
export type AdultFamilyMember = typeof adultFamilyMembers.$inferSelect;
export type InsertAdultFamilyMember = typeof adultFamilyMembers.$inferInsert;
export type AdultSchoolAffiliation = typeof adultSchoolAffiliations.$inferSelect;
export type InsertAdultSchoolAffiliation = typeof adultSchoolAffiliations.$inferInsert;

export type UserPermission = typeof userPermissions.$inferSelect;
export type InsertUserPermission = typeof userPermissions.$inferInsert;

export type StaffRole = typeof staffRoles.$inferSelect;
export type InsertStaffRole = typeof staffRoles.$inferInsert;
export type StaffRoleResponsibility = typeof staffRoleResponsibilities.$inferSelect;
export type InsertStaffRoleResponsibility = typeof staffRoleResponsibilities.$inferInsert;
export type StaffRoleAssignment = typeof staffRoleAssignments.$inferSelect;
export type InsertStaffRoleAssignment = typeof staffRoleAssignments.$inferInsert;
export type StaffRoleSurvey = typeof staffRoleSurveys.$inferSelect;
export type InsertStaffRoleSurvey = typeof staffRoleSurveys.$inferInsert;

export type LegalEntity = typeof legalEntities.$inferSelect;
export type InsertLegalEntity = typeof legalEntities.$inferInsert;
export type School = typeof schools.$inferSelect;
export type InsertSchool = typeof schools.$inferInsert;
export type SchoolYear = typeof schoolYears.$inferSelect;
export type InsertSchoolYear = typeof schoolYears.$inferInsert;
export type CalendarClosure = typeof calendarClosures.$inferSelect;
export type InsertCalendarClosure = typeof calendarClosures.$inferInsert;
export type Classroom = typeof classrooms.$inferSelect;
export type InsertClassroom = typeof classrooms.$inferInsert;
export type ClassroomSchedule = typeof classroomSchedules.$inferSelect;
export type InsertClassroomSchedule = typeof classroomSchedules.$inferInsert;
export type ClassroomYear = typeof classroomYears.$inferSelect;
export type InsertClassroomYear = typeof classroomYears.$inferInsert;
export type GuideAssignment = typeof guideAssignments.$inferSelect;
export type InsertGuideAssignment = typeof guideAssignments.$inferInsert;
export type Enrollment = typeof enrollments.$inferSelect;
export type InsertEnrollment = typeof enrollments.$inferInsert;
export type EnrollmentDocument = typeof enrollmentDocuments.$inferSelect;
export type InsertEnrollmentDocument = typeof enrollmentDocuments.$inferInsert;
export type Attendance = typeof attendance.$inferSelect;
export type InsertAttendance = typeof attendance.$inferInsert;

export type Family = typeof families.$inferSelect;
export type InsertFamily = typeof families.$inferInsert;
export type Child = typeof children.$inferSelect;
export type InsertChild = typeof children.$inferInsert;
export type ChildWithPerson = Child & { person: Person };
export type ChildHealthProfile = typeof childHealthProfiles.$inferSelect;
export type InsertChildHealthProfile = typeof childHealthProfiles.$inferInsert;
export type ChildLearningProfile = typeof childLearningProfiles.$inferSelect;
export type InsertChildLearningProfile = typeof childLearningProfiles.$inferInsert;
export type TransportationProfile = typeof transportationProfiles.$inferSelect;
export type InsertTransportationProfile = typeof transportationProfiles.$inferInsert;
export type CommunicationPreference = typeof communicationPreferences.$inferSelect;
export type InsertCommunicationPreference = typeof communicationPreferences.$inferInsert;
export type IncomeVerification = typeof incomeVerifications.$inferSelect;
export type InsertIncomeVerification = typeof incomeVerifications.$inferInsert;
export type ChildDocument = typeof childDocuments.$inferSelect;
export type InsertChildDocument = typeof childDocuments.$inferInsert;

export type SlidingScalePolicy = typeof slidingScalePolicies.$inferSelect;
export type InsertSlidingScalePolicy = typeof slidingScalePolicies.$inferInsert;
export type SlidingScaleRule = typeof slidingScaleRules.$inferSelect;
export type InsertSlidingScaleRule = typeof slidingScaleRules.$inferInsert;
export type TuitionPlan = typeof tuitionPlans.$inferSelect;
export type InsertTuitionPlan = typeof tuitionPlans.$inferInsert;

export type BillingSetup = typeof billingSetups.$inferSelect;
export type InsertBillingSetup = typeof billingSetups.$inferInsert;
export type Invoice = typeof invoices.$inferSelect;
export type InsertInvoice = typeof invoices.$inferInsert;
export type Payment = typeof payments.$inferSelect;
export type InsertPayment = typeof payments.$inferInsert;
export type Budget = typeof budgets.$inferSelect;
export type InsertBudget = typeof budgets.$inferInsert;

export type PublicSubsidyProgram = typeof publicSubsidyPrograms.$inferSelect;
export type InsertPublicSubsidyProgram = typeof publicSubsidyPrograms.$inferInsert;
export type SubsidyRate = typeof subsidyRates.$inferSelect;
export type InsertSubsidyRate = typeof subsidyRates.$inferInsert;
export type CcapProviderRate = typeof ccapProviderRates.$inferSelect;
export type InsertCcapProviderRate = typeof ccapProviderRates.$inferInsert;
export type CcapCopaymentSchedule = typeof ccapCopaymentSchedules.$inferSelect;
export type InsertCcapCopaymentSchedule = typeof ccapCopaymentSchedules.$inferInsert;
export type CcapStateConfiguration = typeof ccapStateConfigurations.$inferSelect;
export type InsertCcapStateConfiguration = typeof ccapStateConfigurations.$inferInsert;
export type ChildSubsidyAssignment = typeof childSubsidyAssignments.$inferSelect;
export type InsertChildSubsidyAssignment = typeof childSubsidyAssignments.$inferInsert;

export type Channel = typeof channels.$inferSelect;
export type InsertChannel = typeof channels.$inferInsert;
export type ChannelMember = typeof channelMembers.$inferSelect;
export type InsertChannelMember = typeof channelMembers.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = typeof messages.$inferInsert;
export type ChannelTemplate = typeof channelTemplates.$inferSelect;
export type InsertChannelTemplate = typeof channelTemplates.$inferInsert;

export type Task = typeof tasks.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;

export type KnowledgePost = typeof knowledgePosts.$inferSelect;
export type InsertKnowledgePost = typeof knowledgePosts.$inferInsert;
export type KnowledgeTag = typeof knowledgeTags.$inferSelect;
export type InsertKnowledgeTag = typeof knowledgeTags.$inferInsert;
export type KnowledgeQuestion = typeof knowledgeQuestions.$inferSelect;
export type InsertKnowledgeQuestion = typeof knowledgeQuestions.$inferInsert;
export type KnowledgeAnswer = typeof knowledgeAnswers.$inferSelect;
export type InsertKnowledgeAnswer = typeof knowledgeAnswers.$inferInsert;

export type OnboardingChecklist = typeof onboardingChecklists.$inferSelect;
export type InsertOnboardingChecklist = typeof onboardingChecklists.$inferInsert;
export type OnboardingItem = typeof onboardingItems.$inferSelect;
export type InsertOnboardingItem = typeof onboardingItems.$inferInsert;
export type OnboardingCompletion = typeof onboardingCompletions.$inferSelect;
export type InsertOnboardingCompletion = typeof onboardingCompletions.$inferInsert;

export type Template = typeof templates.$inferSelect;
export type InsertTemplate = typeof templates.$inferInsert;
export type PolicyDocument = typeof policyDocuments.$inferSelect;
export type InsertPolicyDocument = typeof policyDocuments.$inferInsert;

export type BoardMeeting = typeof boardMeetings.$inferSelect;
export type InsertBoardMeeting = typeof boardMeetings.$inferInsert;
export type BoardResolution = typeof boardResolutions.$inferSelect;
export type InsertBoardResolution = typeof boardResolutions.$inferInsert;
export type BoardVote = typeof boardVotes.$inferSelect;
export type InsertBoardVote = typeof boardVotes.$inferInsert;

export type Lesson = typeof lessons.$inferSelect;
export type InsertLesson = typeof lessons.$inferInsert;
export type LessonObservation = typeof lessonObservations.$inferSelect;
export type InsertLessonObservation = typeof lessonObservations.$inferInsert;
export type StudentYearGroup = typeof studentYearGroups.$inferSelect;
export type InsertStudentYearGroup = typeof studentYearGroups.$inferInsert;
export type Assessment = typeof assessments.$inferSelect;
export type InsertAssessment = typeof assessments.$inferInsert;

export type EnrollmentProjection = typeof enrollmentProjections.$inferSelect;
export type InsertEnrollmentProjection = typeof enrollmentProjections.$inferInsert;
export type FundraisingAnalytics = typeof fundraisingAnalytics.$inferSelect;
export type InsertFundraisingAnalytics = typeof fundraisingAnalytics.$inferInsert;

export type UserInvitation = typeof userInvitations.$inferSelect;
export type InsertUserInvitation = typeof userInvitations.$inferInsert;

// ============================================================================
// ZOD INSERT SCHEMAS
// ============================================================================

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertEmailAddressSchema = createInsertSchema(emailAddresses);
export const insertUserPermissionSchema = createInsertSchema(userPermissions);
export const insertStaffRoleSchema = createInsertSchema(staffRoles);
export const insertStaffRoleResponsibilitySchema = createInsertSchema(staffRoleResponsibilities);
export const insertStaffRoleAssignmentSchema = createInsertSchema(staffRoleAssignments);
export const insertStaffRoleSurveySchema = createInsertSchema(staffRoleSurveys);
export const insertLegalEntitySchema = createInsertSchema(legalEntities);
export const insertSchoolSchema = createInsertSchema(schools);
export const insertSchoolYearSchema = createInsertSchema(schoolYears);
export const insertCalendarClosureSchema = createInsertSchema(calendarClosures);
export const insertClassroomSchema = createInsertSchema(classrooms);
export const insertClassroomScheduleSchema = createInsertSchema(classroomSchedules);
export const insertClassroomYearSchema = createInsertSchema(classroomYears);
export const insertGuideAssignmentSchema = createInsertSchema(guideAssignments);
export const insertEnrollmentSchema = createInsertSchema(enrollments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertEnrollmentDocumentSchema = createInsertSchema(enrollmentDocuments);
export const insertAttendanceSchema = createInsertSchema(attendance);
export const insertFamilySchema = createInsertSchema(families);
export const insertAdultFamilyMemberSchema = createInsertSchema(adultFamilyMembers);
export const insertAdultSchoolAffiliationSchema = createInsertSchema(adultSchoolAffiliations);
export const insertPersonSchema = createInsertSchema(people);
export const insertPhoneNumberSchema = createInsertSchema(phoneNumbers);
export const insertAddressSchema = createInsertSchema(addresses);
export const insertDocumentSchema = createInsertSchema(documents).omit({ id: true, createdAt: true, updatedAt: true });
export const insertAuditLogSchema = createInsertSchema(auditLogs).omit({ id: true, occurredAt: true });
export const insertEmailTemplateSchema = createInsertSchema(emailTemplates).omit({ id: true, createdAt: true, updatedAt: true });
export type Document = typeof documents.$inferSelect;
export type InsertDocument = z.infer<typeof insertDocumentSchema>;
export type AuditLog = typeof auditLogs.$inferSelect;
export type InsertAuditLog = z.infer<typeof insertAuditLogSchema>;
export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type InsertEmailTemplate = z.infer<typeof insertEmailTemplateSchema>;
export const insertChildSchema = createInsertSchema(children);
export const insertChildHealthProfileSchema = createInsertSchema(childHealthProfiles);
export const insertChildLearningProfileSchema = createInsertSchema(childLearningProfiles);
export const insertTransportationProfileSchema = createInsertSchema(transportationProfiles);
export const insertCommunicationPreferenceSchema = createInsertSchema(communicationPreferences);
export const insertIncomeVerificationSchema = createInsertSchema(incomeVerifications);
export const insertChildDocumentSchema = createInsertSchema(childDocuments);
export const insertSlidingScalePolicySchema = createInsertSchema(slidingScalePolicies);
export const insertSlidingScaleRuleSchema = createInsertSchema(slidingScaleRules);
export const insertTuitionPlanSchema = createInsertSchema(tuitionPlans);
export const insertBillingSetupSchema = createInsertSchema(billingSetups);
export const insertInvoiceSchema = createInsertSchema(invoices);
export const insertPaymentSchema = createInsertSchema(payments);
export const insertBudgetSchema = createInsertSchema(budgets);
export const insertPublicSubsidyProgramSchema = createInsertSchema(publicSubsidyPrograms);
export const insertSubsidyRateSchema = createInsertSchema(subsidyRates);
export const insertCcapProviderRateSchema = createInsertSchema(ccapProviderRates);
export const insertCcapCopaymentScheduleSchema = createInsertSchema(ccapCopaymentSchedules);
export const insertCcapStateConfigurationSchema = createInsertSchema(ccapStateConfigurations);
export const insertChildSubsidyAssignmentSchema = createInsertSchema(childSubsidyAssignments);
export const insertChannelSchema = createInsertSchema(channels);
export const insertChannelMemberSchema = createInsertSchema(channelMembers);
export const insertMessageSchema = createInsertSchema(messages);
export const insertChannelTemplateSchema = createInsertSchema(channelTemplates);
export const insertTaskSchema = createInsertSchema(tasks);
export const insertKnowledgePostSchema = createInsertSchema(knowledgePosts);
export const insertKnowledgeTagSchema = createInsertSchema(knowledgeTags);
export const insertKnowledgeQuestionSchema = createInsertSchema(knowledgeQuestions);
export const insertKnowledgeAnswerSchema = createInsertSchema(knowledgeAnswers);
export const insertOnboardingChecklistSchema = createInsertSchema(onboardingChecklists);
export const insertOnboardingItemSchema = createInsertSchema(onboardingItems);
export const insertOnboardingCompletionSchema = createInsertSchema(onboardingCompletions);
export const insertTemplateSchema = createInsertSchema(templates);
export const insertPolicyDocumentSchema = createInsertSchema(policyDocuments);
export const insertBoardMeetingSchema = createInsertSchema(boardMeetings);
export const insertBoardResolutionSchema = createInsertSchema(boardResolutions);
export const insertBoardVoteSchema = createInsertSchema(boardVotes);
export const insertLessonSchema = createInsertSchema(lessons);
export const insertLessonObservationSchema = createInsertSchema(lessonObservations);
export const insertStudentYearGroupSchema = createInsertSchema(studentYearGroups);
export const insertAssessmentSchema = createInsertSchema(assessments);
export const insertEnrollmentProjectionSchema = createInsertSchema(enrollmentProjections);
export const insertFundraisingAnalyticsSchema = createInsertSchema(fundraisingAnalytics);
export const insertUserInvitationSchema = createInsertSchema(userInvitations);
