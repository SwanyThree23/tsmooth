#!/usr/bin/env bash
# Fast re-deploy: pull latest code, rebuild, reload PM2
# Run from anywhere on the VPS: bash /opt/tsmooth/scripts/deploy.sh
set -euo pipefail

BRANCH="${1:-claude/build-tsmooth-productions-Io9rh}"
APP_DIR="/opt/tsmooth"

echo "==> Pulling $BRANCH"
cd "$APP_DIR"
git fetch origin
git checkout "$BRANCH"
git pull origin "$BRANCH"

echo "==> Building client"
cd "$APP_DIR/client"
npm ci --prefer-offline
npm run build

echo "==> Building server"
cd "$APP_DIR/server"
npm ci --prefer-offline --production=false
npm run build

echo "==> Reloading PM2 (zero-downtime)"
cd "$APP_DIR"
pm2 startOrRestart pm2.config.js --env production
pm2 save

echo ""
pm2 status
echo ""
echo "✅ Deploy done — $(date)"
