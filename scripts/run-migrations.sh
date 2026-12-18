#!/usr/bin/env bash
# Run all DB migrations in order
# Usage: DATABASE_URL=postgresql://... bash scripts/run-migrations.sh
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  set -a
  source /opt/tsmooth/.env 2>/dev/null || source /opt/tsmooth/server/.env 2>/dev/null || true
  set +a
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL not set"
  exit 1
fi
# DIRECT_URL skips PgBouncer — required for psql CLI and DDL statements
DATABASE_URL="${DIRECT_URL:-${DATABASE_URL%%\?*}}"

MIGRATIONS_DIR="/opt/tsmooth/server/migrations"

for f in "$MIGRATIONS_DIR"/0*.sql; do
  echo "==> Running $(basename $f)"
  psql "$DATABASE_URL" -f "$f" -v ON_ERROR_STOP=1 --single-transaction -q
done

echo "✅ All migrations complete"
