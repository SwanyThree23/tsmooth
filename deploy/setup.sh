#!/usr/bin/env bash
# First-time VPS setup for SeeWhy LIVE on Ubuntu 22.04
# Run as root: bash deploy/setup.sh
set -euo pipefail

REPO="https://github.com/SwanyThree23/tsmooth.git"
APP_DIR="/opt/tsmooth"
LOG_DIR="/var/log/tsmooth"

echo "==> System packages"
apt-get update -q
apt-get install -y -q \
  curl git nginx certbot python3-certbot-nginx \
  ffmpeg redis-server postgresql-client \
  build-essential

echo "==> Node.js 20"
if ! command -v node &>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
npm install -g pm2 ts-node typescript

echo "==> MediaMTX"
if ! command -v mediamtx &>/dev/null; then
  MTX_VER="v1.9.3"
  MTX_ARCH="linux_amd64"
  curl -sL "https://github.com/bluenviron/mediamtx/releases/download/${MTX_VER}/mediamtx_${MTX_VER}_${MTX_ARCH}.tar.gz" \
    | tar -xz -C /usr/local/bin mediamtx
fi

echo "==> App directory"
mkdir -p "$APP_DIR" "$LOG_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone "$REPO" "$APP_DIR"
fi

echo "==> Redis"
systemctl enable redis-server
systemctl start redis-server

echo "==> MediaMTX config + service"
mkdir -p /etc/mediamtx
cp "$APP_DIR/deploy/mediamtx.yml" /etc/mediamtx/mediamtx.yml
cat >/etc/systemd/system/mediamtx.service <<'SERVICE'
[Unit]
Description=MediaMTX RTMP/WHIP/WHEP server
After=network.target

[Service]
Type=simple
EnvironmentFile=/opt/tsmooth/.env
ExecStart=/usr/local/bin/mediamtx /etc/mediamtx/mediamtx.yml
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
SERVICE
systemctl daemon-reload
systemctl enable mediamtx

echo "==> Nginx config"
cp "$APP_DIR/deploy/nginx-seewhylive.conf" /etc/nginx/sites-enabled/seewhylive.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t

echo "==> PM2 startup"
pm2 startup systemd -u root --hp /root | tail -1 | bash || true

echo ""
echo "✅ Base setup done."
echo ""
echo "Next steps:"
echo "  1. Copy .env.example to $APP_DIR/.env and fill in all values"
echo "  2. Run:  bash $APP_DIR/scripts/deploy.sh main"
echo "  3. Issue SSL cert:"
echo "       certbot --nginx -d seewhylive.online -d www.seewhylive.online"
echo "  4. Start MediaMTX: systemctl start mediamtx"
echo "  5. Reload nginx:   nginx -s reload"
