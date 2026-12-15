/**
 * A small stand-in for the Ruby jsonapi-serializer gem, following its rules closely so
 * responses keep the same shape: camelCase keys, "relationships" with id/type pairs,
 * "included" built depth-first without repeats, sparse fieldsets, and "meta".
 */
import { jsonValue } from "./db";
import type { MwOptions } from "./types";

export type Row = Record<string, any>;

export interface Ctx {
  opts: MwOptions;
  /** Per-request parameters handed to serializers (Rails "params:"). */
  params: Record<string, unknown>;
  /** Per-request memo so the same lookup is not repeated. */
  memo: Map<string, Promise<unknown>>;
}

export function newCtx(opts: MwOptions, params: Record<string, unknown> = {}): Ctx {
  return { opts, params, memo: new Map() };
}

/** Who is looking, for serializers that show some fields only to the person themself or to administrators. */
export function viewerParams(req: { mwUser?: { person_id: number | null; is_admin: boolean | null } }): Record<string, unknown> {
  return { viewer: req.mwUser?.person_id ?? null, viewerIsAdmin: Boolean(req.mwUser?.is_admin) };
}

export function memo<T>(ctx: Ctx, key: string, load: () => Promise<T>): Promise<T> {
  let hit = ctx.memo.get(key) as Promise<T> | undefined;
  if (!hit) {
    hit = load();
    ctx.memo.set(key, hit);
  }
  return hit;
}

/** Returned by an attribute function to leave the attribute out (Rails "if:" on an attribute). */
export const OMIT = Symbol("omit");

type AttributeFn = (row: Row, ctx: Ctx) => unknown | Promise<unknown>;

export interface Relationship {
  kind: "one" | "many";
  serializer: () => Serializer;
  get: (row: Row, ctx: Ctx) => Promise<Row | Row[] | null | undefined>;
  if?: (row: Row, ctx: Ctx) => boolean;
  /** A to-many relationship whose getter may answer null, shown as "data": null (as the gem did for a nil block result). */
  nullable?: boolean;
}

export interface Serializer {
  /** Already in camelCase, e.g. "schoolRelationship". */
  type: string;
  id?: (row: Row) => string;
  /** Keys in snake_case as in Ruby; a string value names a column, true means same-named column. */
  attributes: Record<string, true | string | AttributeFn>;
  relationships?: Record<string, Relationship>;
  links?: (row: Row) => Record<string, string>;
}

export interface SerializeOptions {
  include?: string[];
  /** Sparse fieldsets keyed by type, listing snake_case attribute and relationship names. */
  fields?: Record<string, string[]>;
  meta?: Record<string, unknown>;
}

export const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
/** The reverse of camel: "currentPhase" -> "current_phase". Clients name sparse fields the way responses spell them. */
export const snake = (key: string) => key.trim().replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

const idOf = (s: Serializer, row: Row) => String(s.id ? s.id(row) : row.external_identifier);

async function related(rel: Relationship, name: string, s: Serializer, row: Row, ctx: Ctx): Promise<Row[] | Row | null> {
  const value = await memo(ctx, `rel:${s.type}:${idOf(s, row)}:${name}`, async () => (await rel.get(row, ctx)) ?? null);
  return value as Row[] | Row | null;
}

/**
 * Runs fn over items a few at a time, keeping their order. Each record's values usually cost a
 * database round trip apiece; done strictly one after another, a list of 25 schools took
 * seconds against a database on another machine.
 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const RECORDS_AT_ONCE = 8;

async function recordHash(s: Serializer, row: Row, opts: SerializeOptions, ctx: Ctx) {
  const fieldset = opts.fields?.[s.type];
  const attributes: Row = {};
  const attrEntries = Object.entries(s.attributes).filter(([key]) => !fieldset || fieldset.includes(key));
  const attrValues = await Promise.all(
    attrEntries.map(([key, spec]) => (typeof spec === "function" ? spec(row, ctx) : row[spec === true ? key : spec])),
  );
  attrEntries.forEach(([key], i) => {
    if (attrValues[i] !== OMIT) attributes[camel(key)] = jsonValue(attrValues[i]);
  });
  const hash: Row = { id: idOf(s, row), type: s.type, attributes };
  if (s.relationships && Object.keys(s.relationships).length) {
    const relationships: Row = {};
    const relEntries = Object.entries(s.relationships).filter(
      ([key, rel]) => (!fieldset || fieldset.includes(key)) && (!rel.if || rel.if(row, ctx)),
    );
    const relValues = await Promise.all(relEntries.map(([key, rel]) => related(rel, key, s, row, ctx)));
    relEntries.forEach(([key, rel], i) => {
      const target = rel.serializer();
      const value = relValues[i];
      const ref = (r: Row) => ({ id: idOf(target, r), type: target.type });
      relationships[camel(key)] = {
        data:
          rel.kind === "many"
            ? value == null && rel.nullable ? null : ((value as Row[] | null) ?? []).map(ref)
            : value ? ref(value as Row) : null,
      };
    });
    hash.relationships = relationships;
  }
  if (s.links) hash.links = s.links(row);
  return hash;
}

async function collectIncluded(
  s: Serializer, row: Row, includes: string[], opts: SerializeOptions, ctx: Ctx, known: Set<string>,
  out: Array<{ target: Serializer; child: Row }>, nested = false,
) {
  for (const item of includes) {
    const [name, ...rest] = item.split(".");
    const rel = s.relationships?.[name];
    if (!rel) {
      // The gem checks only the first level of an include path and ignores unknown deeper names.
      if (nested) continue;
      throw new Error(`${name} is not specified as a relationship on ${s.type}`);
    }
    if (rel.if && !rel.if(row, ctx)) continue;
    const target = rel.serializer();
    const value = await related(rel, name, s, row, ctx);
    const rows = value == null ? [] : Array.isArray(value) ? value : [value];
    for (const child of rows) {
      if (rest.length) await collectIncluded(target, child, [rest.join(".")], opts, ctx, known, out, true);
      const key = `${target.type}_${idOf(target, child)}`;
      if (known.has(key)) continue;
      known.add(key);
      out.push({ target, child }); // order is fixed here; the records themselves are built together below
    }
  }
}

export async function serialize(s: Serializer, data: Row | Row[] | null, ctx: Ctx, opts: SerializeOptions = {}) {
  const body: Row = {};
  const rows = data == null ? [] : Array.isArray(data) ? data : [data];
  const hashes = await mapLimit(rows, RECORDS_AT_ONCE, (row) => recordHash(s, row, opts, ctx));
  body.data = Array.isArray(data) ? hashes : (hashes[0] ?? null);
  if (opts.include?.length) {
    const found: Array<{ target: Serializer; child: Row }> = [];
    const known = new Set<string>();
    for (const row of rows) await collectIncluded(s, row, opts.include, opts, ctx, known, found);
    body.included = await mapLimit(found, RECORDS_AT_ONCE, ({ target, child }) => recordHash(target, child, opts, ctx));
  }
  if (opts.meta) body.meta = opts.meta;
  return body;
}

/** will_paginate's numbers, as the Rails controllers reported them. */
export function pageParams(query: Row, maxPerPage: number) {
  const toInt = (v: unknown) => parseInt(String(v ?? ""), 10) || 0;
  const page = Math.max(toInt(query.page), 1);
  let perPage = Math.min(Math.max(toInt(query.per_page), 1), maxPerPage);
  if (perPage === 1 && !(toInt(query.per_page) > 0)) perPage = 25;
  return { page, perPage, offset: (page - 1) * perPage };
}

export function paginationMeta(page: number, perPage: number, total: number) {
  return { current_page: page, per_page: perPage, total_entries: total, total_pages: Math.ceil(total / perPage) };
}
