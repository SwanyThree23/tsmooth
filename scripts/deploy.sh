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
# The schema lives in src/prisma, so generate explicitly; without it the server crashes on start.
npx prisma generate
npm run build

echo "==> Running DB migrations"
cd "$APP_DIR"
# DIRECT_URL skips PgBouncer — required for psql CLI and DDL statements
MIGRATION_URL="${DIRECT_URL:-${DATABASE_URL%%\?*}}"
FAILED=""
for f in server/migrations/0*.sql; do
  echo "    applying $f"
  if ! psql "$MIGRATION_URL" -v ON_ERROR_STOP=1 -f "$f" --single-transaction -q; then
    FAILED="$FAILED $f"
  fi
done
# Every migration is safe to re-run, so a failure is real: stop before the new code goes live.
if [ -n "$FAILED" ]; then
  echo "ERROR: migrations failed:$FAILED"
  echo "Not reloading the app. Fix the migration(s) and re-run this script."
  exit 1
fi

echo "==> MediaMTX config"
chmod +x "$APP_DIR/deploy/mtx-hook.sh"
if ! cmp -s "$APP_DIR/deploy/mediamtx.yml" /etc/mediamtx/mediamtx.yml; then
  cp "$APP_DIR/deploy/mediamtx.yml" /etc/mediamtx/mediamtx.yml
  systemctl restart mediamtx
  echo "    updated and restarted"
fi

echo "==> Reloading PM2 (zero-downtime)"
cd "$APP_DIR"
pm2 startOrRestart pm2.config.js --env production
pm2 save

echo ""
pm2 status
echo ""
echo "✅ Deploy done — $(date)"
