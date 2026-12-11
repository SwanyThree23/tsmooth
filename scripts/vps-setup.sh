#!/usr/bin/env bash
# One-time VPS setup for seewhylive.online
# Run as root on a fresh Ubuntu 22.04 / Debian 12 VPS
# Usage: bash scripts/vps-setup.sh
set -euo pipefail

REPO_URL="https://github.com/SwanyThree23/tsmooth.git"
BRANCH="claude/build-tsmooth-productions-Io9rh"
APP_DIR="/opt/tsmooth"
LOG_DIR="/var/log/tsmooth"

echo "==> [1/9] System packages"
apt-get update -qq
apt-get install -y -qq curl git nginx certbot python3-certbot-nginx ffmpeg postgresql-client

echo "==> [2/9] Node 20 + PM2"
if ! command -v node &>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
npm install -g pm2 ts-node typescript

echo "==> [3/9] Clone repo"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
else
  cd "$APP_DIR"
  git fetch origin
  git checkout "$BRANCH"
  git pull origin "$BRANCH"
fi

echo "==> [4/9] Log directory"
mkdir -p "$LOG_DIR"

echo "==> [5/9] .env file"
ENV_FILE="$APP_DIR/server/.env"
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<'ENVTEMPLATE'
NODE_ENV=production
PORT=3001

DATABASE_URL=postgresql://USER:PASS@localhost:5432/tsmooth
JWT_SECRET=CHANGE_ME_32_CHARS_MIN

STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...

DEST_ENCRYPT_KEY=CHANGE_ME_RUN_openssl_rand_-hex_32
MEDIAMTX_WEBHOOK_SECRET=CHANGE_ME
MEDIAMTX_API_URL=http://localhost:8889

ANTHROPIC_API_KEY=sk-ant-...

AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_S3_BUCKET=
AWS_REGION=us-east-1
ENVTEMPLATE
  echo "  !! Created $ENV_FILE — fill in real values before starting the server"
fi

echo "==> [6/9] Install dependencies + build"
cd "$APP_DIR/client"
npm ci
npm run build

cd "$APP_DIR/server"
npm ci
npm run build

echo "==> [7/9] Nginx config"
cp "$APP_DIR/nginx/seewhylive.conf" /etc/nginx/sites-available/seewhylive
ln -sf /etc/nginx/sites-available/seewhylive /etc/nginx/sites-enabled/seewhylive
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> [8/9] SSL certificate (Let's Encrypt)"
if [ ! -d /etc/letsencrypt/live/seewhylive.online ]; then
  certbot --nginx -d seewhylive.online -d www.seewhylive.online \
    --non-interactive --agree-tos -m admin@seewhylive.online
fi

echo "==> [9/9] PM2 start + save"
cd "$APP_DIR"
pm2 startOrRestart pm2.config.js --env production
pm2 save
pm2 startup systemd -u root --hp /root | tail -1 | bash || true

echo ""
echo "✅ Setup complete!"
echo "   App: https://seewhylive.online"
echo "   Logs: pm2 logs"
echo "   Status: pm2 status"
echo ""
echo "⚠️  Next steps:"
echo "   1. Edit $ENV_FILE with real credentials"
echo "   2. Create PostgreSQL DB + run migrations (see README)"
echo "   3. Install and configure MediaMTX for RTMP ingest"
echo "   4. pm2 restart all"
