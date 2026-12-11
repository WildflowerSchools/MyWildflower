import pg from "pg";

const DATE = 1082;
const TIMESTAMP = 1114;
const INT8 = 20;

/**
 * Rails stored timestamps without a zone, in UTC, so they are read back as UTC whatever
 * the server's own time zone is. Dates stay as "YYYY-MM-DD" strings. Row ids are bigint in
 * some tables and integer in others; both are read as numbers so they compare equal.
 */
const types = {
  getTypeParser(oid: number, format?: string) {
    if (oid === DATE) return (v: string) => v;
    if (oid === INT8) return (v: string) => (v == null ? v : Number(v));
    if (oid === TIMESTAMP) return (v: string) => (v == null ? v : new Date(v.replace(" ", "T") + "Z"));
    return (pg.types.getTypeParser as (oid: number, format?: string) => unknown)(oid, format);
  },
};

/**
 * The legacy MyWildflower tables live in their own Postgres schema so they never mix
 * with the host app's tables. Every connection puts that schema first on the search path.
 */
export function createPool(connectionString: string, schema = "mywildflower"): pg.Pool {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`bad schema name: ${schema}`);
  // A pooled (pgbouncer) address rejects startup options such as search_path. Neon marks its
  // pooled host with "-pooler"; the same host without it is the direct address.
  const direct = connectionString.replace(/^(postgres(?:ql)?:\/\/[^/]*?)-pooler\./, "$1.");
  return new pg.Pool({
    connectionString: direct,
    max: 20,
    idleTimeoutMillis: 60_000,
    options: `-c search_path=${schema},public -c timezone=UTC`,
    types: types as pg.CustomTypesConfig,
  });
}

/** A time for a timestamp column: UTC wall-clock text, independent of server time zone. */
export function ts(date: Date): string {
  return date.toISOString().replace("T", " ").replace("Z", "");
}

/** Rails sends datetimes as ISO 8601 with milliseconds, in UTC. */
export function isoTime(value: unknown): string | null {
  if (value == null) return null;
  return (value instanceof Date ? value : new Date(String(value))).toISOString();
}

/** Rails sends dates as YYYY-MM-DD. */
export function isoDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** How a column value appears in a Rails JSON response. */
export function jsonValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return value;
}
