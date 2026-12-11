#!/usr/bin/env bash
# Run all DB migrations in order
# Usage: DATABASE_URL=postgresql://... bash scripts/run-migrations.sh
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  source /opt/tsmooth/server/.env 2>/dev/null || true
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL not set"
  exit 1
fi

MIGRATIONS_DIR="/opt/tsmooth/server/migrations"

for f in "$MIGRATIONS_DIR"/0*.sql; do
  echo "==> Running $(basename $f)"
  psql "$DATABASE_URL" -f "$f" -v ON_ERROR_STOP=1
done

echo "✅ All migrations complete"
