/**
 * GET /v1/search. The Rails app answered this from Elasticsearch; here the same filters
 * run in Postgres. Like the original, it does not require sign-in (the site calls it
 * without a token).
 */
import { Router } from "express";
import { newCtx, serialize } from "../jsonapi";
import { PersonSearchSerializer, SchoolSearchSerializer } from "../serializers";
import type { MwOptions } from "../types";
import { asList, present, railsQuery, wrap } from "./util";

const inContexts = (contexts: string[]) => contexts.map((c) => `'${c}'`).join(",");
const tagText = (type: string, id: string, contexts: string[]) =>
  `(SELECT coalesce(string_agg(t.name, ' '), '') FROM taggings tg JOIN tags t ON t.id = tg.tag_id
     WHERE tg.taggable_type = '${type}' AND tg.taggable_id = ${id} AND tg.context IN (${inContexts(contexts)}))`;
const hasTag = (type: string, id: string, contexts: string[], arg: string) =>
  `EXISTS (SELECT 1 FROM taggings tg JOIN tags t ON t.id = tg.tag_id
     WHERE tg.taggable_type = '${type}' AND tg.taggable_id = ${id} AND tg.context IN (${inContexts(contexts)})
       AND lower(t.name) = ANY(${arg}))`;

const PERSON_TAG_CONTEXTS = [
  "roles", "tl_roles", "foundation_roles", "rse_roles", "og_roles", "languages", "race_ethnicity",
  "montessori_certified_levels", "classroom_age",
];
const PERSON_TEXT = `concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.about, p.email, p.primary_language, p.gender,
  p.gender_other, p.race_ethnicity_other, a.city, a.state, h.name, pd.name,
  (SELECT string_agg(s.name, ' ') FROM schools s JOIN school_relationships sr ON sr.school_id = s.id
    WHERE sr.person_id = p.id AND sr.deleted_at IS NULL AND s.deleted_at IS NULL),
  ${tagText("Person", "p.id", PERSON_TAG_CONTEXTS)})`;

const SCHOOL_TEXT = `concat_ws(' ', s.name, s.short_name, s.website, s.email, s.phone, s.domain, s.governance_type, s.about,
  s.facility_type, s.charter_string, a.city, a.state,
  ${tagText("School", "s.id", ["previous_names", "ages_served", "tuition_assistance_types"])})`;

const like = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export function searchRoutes(opts: MwOptions): Router {
  const router = Router();
  router.get(
    "/",
    wrap(async (req, res) => {
      const query = railsQuery(req);
      const q = query.q === undefined ? "*" : String(query.q).trim();
      const models = String(query.models ?? "");
      const isSchool = ["school", "schools"].includes(models);
      const serializer = isSchool ? SchoolSearchSerializer : PersonSearchSerializer;
      const ctx = newCtx(opts);
      if (q === "") return res.json(await serialize(serializer, [], ctx));

      const filters = {
        ...((query.people_filters as object) ?? {}),
        ...((query.school_filters as object) ?? {}),
      } as Record<string, unknown>;
      const where: string[] = [];
      const args: unknown[] = [];
      const arg = (v: unknown) => `$${args.push(v)}`;
      const list = (key: string) => asList(filters[key]).map((v) => v.toLowerCase());
      const text = isSchool ? SCHOOL_TEXT : PERSON_TEXT;
      const name = isSchool ? "s.name" : "concat_ws(' ', p.first_name, p.last_name)";
      let rank = "(SELECT 0)";
      if (q !== "*") {
        for (const term of q.split(/\s+/)) where.push(`${text} ILIKE ${arg(`%${like(term)}%`)}`);
        rank = `(CASE WHEN ${name} ILIKE ${arg(`${like(q)}%`)} THEN 0 WHEN ${name} ILIKE ${arg(`%${like(q)}%`)} THEN 1 ELSE 2 END)`;
      }

      if (isSchool) {
        where.push("s.deleted_at IS NULL", "s.directory_visible IS TRUE");
        if (list("address_state").length) where.push(`lower(a.state) = ANY(${arg(list("address_state"))})`);
        if (list("governance_type").length) where.push(`lower(s.governance_type) = ANY(${arg(list("governance_type"))})`);
        if (list("charter").length) where.push(`lower(s.charter_string) = ANY(${arg(list("charter"))})`);
        if (list("age_levels").length) where.push(hasTag("School", "s.id", ["ages_served"], arg(list("age_levels"))));
        const open = openDateCondition(asList(filters.open_date), opts.now?.() ?? new Date(), arg);
        if (open) where.push(open);
      } else {
        where.push("p.deleted_at IS NULL");
        if (!present(query.show_all)) where.push("p.active IS TRUE");
        if (list("address_state").length) where.push(`lower(a.state) = ANY(${arg(list("address_state"))})`);
        if (list("roles").length) where.push(hasTag("Person", "p.id", ["roles"], arg(list("roles"))));
        if (list("languages").length) {
          const a1 = arg(list("languages"));
          where.push(`(lower(p.primary_language) = ANY(${a1}) OR ${hasTag("Person", "p.id", ["languages"], a1)})`);
        }
        if (list("race_ethnicities").length) {
          const a1 = arg(list("race_ethnicities"));
          where.push(`(lower(p.race_ethnicity_other) = ANY(${a1}) OR ${hasTag("Person", "p.id", ["race_ethnicity"], a1)})`);
        }
        if (list("genders").length) {
          const a1 = arg(list("genders"));
          where.push(`(lower(p.gender) = ANY(${a1}) OR lower(p.gender_other) = ANY(${a1}))`);
        }
      }

      const toInt = (v: unknown) => (present(v) ? Math.max(parseInt(String(v), 10) || 0, 0) : null);
      const perPage = Math.min(toInt(query.per_page) ?? toInt(query.limit) ?? 10000, 10000);
      const page = toInt(query.page);
      const offset = page ? (Math.max(page, 1) - 1) * perPage : (toInt(query.offset) ?? 0);
      const addr = (type: string, alias: string) =>
        `LEFT JOIN LATERAL (SELECT city, state FROM addresses WHERE addressable_type = '${type}' AND addressable_id = ${alias}.id
           AND deleted_at IS NULL ORDER BY id LIMIT 1) a ON true`;
      const from = isSchool
        ? `schools s ${addr("School", "s")}`
        : `people p ${addr("Person", "p")} LEFT JOIN hubs h ON h.id = p.hub_id LEFT JOIN pods pd ON pd.id = p.pod_id`;
      const alias = isSchool ? "s" : "p";
      const { rows } = await opts.pool.query(
        `SELECT ${alias}.* FROM ${from} WHERE ${where.join(" AND ")}
          ORDER BY ${rank}, lower(${name}), ${alias}.id LIMIT ${perPage} OFFSET ${offset}`,
        args,
      );
      res.json(await serialize(serializer, rows, ctx));
    }),
  );
  return router;
}

/** The directory's "open date" choices, combined the way the Rails controller combined them. */
function openDateCondition(selections: string[], now: Date, arg: (v: unknown) => string): string | null {
  if (!selections.length) return null;
  const yearsAgo = (n: number) => {
    const d = new Date(now);
    d.setUTCFullYear(d.getUTCFullYear() - n);
    return d.toISOString().slice(0, 10);
  };
  type Range = { lte?: string; gte?: string };
  const ranges: (Range | null)[] = selections.map((s) =>
    s === "Within 0-2 years" ? { gte: yearsAgo(2) }
    : s === "Within 2-4 years" ? { lte: yearsAgo(2), gte: yearsAgo(4) }
    : s === "More than 5 years" ? { lte: yearsAgo(5) }
    : null,
  );
  const notOpen = ranges.includes(null);
  const real = ranges.filter((r): r is Range => r !== null);
  const ltes = real.map((r) => r.lte).filter((v): v is string => Boolean(v)).sort();
  const gtes = real.map((r) => r.gte).filter((v): v is string => Boolean(v)).sort();
  const parts: string[] = [];
  if (ltes.length) parts.push(`s.opened_on <= ${arg(ltes[ltes.length - 1])}`);
  if (gtes.length) parts.push(`s.opened_on >= ${arg(gtes[0])}`);
  const range = parts.length ? `(${parts.join(" AND ")})` : null;
  if (notOpen && range) return `(s.opened_on IS NULL OR ${range})`;
  if (notOpen) return "s.opened_on IS NULL";
  return range;
}
