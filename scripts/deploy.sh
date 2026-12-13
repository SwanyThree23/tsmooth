#!/usr/bin/env bash
# Full deploy: pull → build client → build server → migrate → reload PM2
# Usage: bash /opt/tsmooth/scripts/deploy.sh [branch]
set -euo pipefail

BRANCH="${1:-main}"
APP_DIR="/opt/tsmooth"
LOG_DIR="/var/log/tsmooth"

mkdir -p "$LOG_DIR"

# Load .env so DATABASE_URL and VITE_ vars are available to all steps
if [ -f "$APP_DIR/.env" ]; then
  set -a
  # shellcheck source=/dev/null
  source "$APP_DIR/.env"
  set +a
fi

echo "==> Pulling $BRANCH"
cd "$APP_DIR"
git fetch origin
git checkout "$BRANCH"
git pull origin "$BRANCH"

echo "==> Building client"
cd "$APP_DIR/client"
NODE_ENV=development npm ci --prefer-offline
npm run build

echo "==> Copying client build to server/public"
rm -rf "$APP_DIR/server/public"
cp -r "$APP_DIR/client/dist" "$APP_DIR/server/public"

echo "==> Building server"
cd "$APP_DIR/server"
npm ci --prefer-offline --include=dev
npm run build

echo "==> Running DB migrations"
cd "$APP_DIR"
# DIRECT_URL skips PgBouncer — required for psql CLI and DDL statements
MIGRATION_URL="${DIRECT_URL:-${DATABASE_URL%%\?*}}"
for f in server/migrations/0*.sql; do
  echo "    applying $f"
  psql "$MIGRATION_URL" -f "$f" --single-transaction -q 2>&1 || true
done

echo "==> Reloading PM2 (zero-downtime)"
cd "$APP_DIR"
pm2 startOrRestart pm2.config.js --env production
pm2 save

echo ""
pm2 status
echo ""
echo "✅ Deploy done — $(date)"
