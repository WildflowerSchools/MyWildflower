#!/usr/bin/env bash
set -euo pipefail

REPLACE=0
for arg in "$@"; do
  case "$arg" in
    --replace) REPLACE=1 ;;
    -h|--help)
      echo "Usage: $0 [--replace]"
      echo "Copies schema 'mywildflower' from development (\$DATABASE_URL) into production."
      echo "  --replace  If schema 'mywildflower' already exists in production, rename it to"
      echo "             mywildflower_old_<timestamp> first (never drops anything)."
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

if [ -z "${DATABASE_URL:-}" ]; then
  echo "Error: DATABASE_URL (development database) is not set." >&2
  exit 1
fi

read -rsp "Paste PRODUCTION PostgreSQL connection string (input hidden): " PROD_URL
echo ""

if [ -z "$PROD_URL" ]; then
  echo "Error: production connection string is empty. Aborting." >&2
  exit 1
fi

if [ "$PROD_URL" = "$DATABASE_URL" ]; then
  echo "Error: production connection string matches development DATABASE_URL. Aborting." >&2
  exit 1
fi

PROD_HOST=$(PROD_URL="$PROD_URL" node -e '
  try {
    const u = new URL(process.env.PROD_URL);
    if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname) process.exit(1);
    console.log(u.hostname);
  } catch {
    process.exit(1);
  }
' 2>/dev/null || true)

if [ -z "$PROD_HOST" ]; then
  echo "Error: could not parse hostname from production connection string. Aborting." >&2
  exit 1
fi

echo "Target production host: ${PROD_HOST}"
read -rp "Type YES to load schema 'mywildflower' into ${PROD_HOST}: " CONFIRM
if [ "$CONFIRM" != "YES" ]; then
  echo "Aborted."
  exit 1
fi

EXISTS=$(psql "$PROD_URL" -Atc "SELECT EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name = 'mywildflower');")
if [ "$EXISTS" = "t" ]; then
  if [ "$REPLACE" -ne 1 ]; then
    echo "Error: schema 'mywildflower' already exists in production. Re-run with --replace to rename it to mywildflower_old_<timestamp> first." >&2
    exit 1
  fi
  BACKUP_SCHEMA="mywildflower_old_$(date -u +%Y%m%d_%H%M%S)"
  echo "Renaming existing production schema 'mywildflower' to '${BACKUP_SCHEMA}'..."
  psql "$PROD_URL" -v ON_ERROR_STOP=1 -q -c "ALTER SCHEMA mywildflower RENAME TO ${BACKUP_SCHEMA};"
fi

echo "Dumping schema 'mywildflower' from development and loading into production..."
pg_dump "$DATABASE_URL" --schema=mywildflower --no-owner --no-privileges \
  | psql "$PROD_URL" -v ON_ERROR_STOP=1 --single-transaction -q

echo ""
echo "Row counts (production vs development):"
printf "%-34s %12s %12s\n" "table" "production" "development"
printf "%-34s %12s %12s\n" "----------------------------------" "------------" "------------"

TABLES=(users people schools school_relationships documents active_storage_blobs workflow_definition_workflows workflow_definition_processes workflow_definition_steps workflow_instance_workflows workflow_instance_processes workflow_instance_steps)
for tbl in "${TABLES[@]}"; do
  prod_cnt=$(psql "$PROD_URL" -Atc "SELECT count(*) FROM mywildflower.${tbl};" 2>/dev/null || echo "?")
  dev_cnt=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM mywildflower.${tbl};" 2>/dev/null || echo "?")
  printf "%-34s %12s %12s\n" "$tbl" "$prod_cnt" "$dev_cnt"
done

echo ""
echo "DONE"
