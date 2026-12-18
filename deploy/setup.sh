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

echo "==> coturn (TURN relay for strict networks)"
apt-get install -y -q coturn
TURN_SECRET_VALUE=$(grep -E '^TURN_SECRET=' "$APP_DIR/.env" 2>/dev/null | cut -d= -f2-)
if [ -z "$TURN_SECRET_VALUE" ]; then
  TURN_SECRET_VALUE=$(openssl rand -hex 32)
  if [ -f "$APP_DIR/.env" ]; then
    sed -i '/^TURN_SECRET=/d' "$APP_DIR/.env"
    echo "TURN_SECRET=$TURN_SECRET_VALUE" >> "$APP_DIR/.env"
  fi
fi
PUBLIC_IP="${PUBLIC_IP:-2.24.194.112}"
cat >/etc/turnserver.conf <<TURNCONF
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=${TURN_SECRET_VALUE}
realm=seewhylive.online
cert=/etc/letsencrypt/live/seewhylive.online/fullchain.pem
pkey=/etc/letsencrypt/live/seewhylive.online/privkey.pem
min-port=49160
max-port=49200
no-multicast-peers
no-cli
# Relay only to this server's own public address (MediaMTX); everything else, IPv4 and IPv6, is refused.
denied-peer-ip=0.0.0.0-255.255.255.255
denied-peer-ip=::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
allowed-peer-ip=${PUBLIC_IP}
TURNCONF
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=${TURN_SECRET_VALUE:-change_me}
realm=seewhylive.online
cert=/etc/letsencrypt/live/seewhylive.online/fullchain.pem
pkey=/etc/letsencrypt/live/seewhylive.online/privkey.pem
min-port=49160
max-port=49200
no-multicast-peers
no-cli
# Never relay into private networks or the host itself (only to the public MediaMTX address)
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
TURNCONF
sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true
systemctl enable coturn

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
echo "  6. Firewall: open UDP+TCP 8189 (WebRTC), UDP+TCP 3478, TCP 5349, UDP 49160-49200 (TURN)"
echo "  7. Start TURN:     systemctl restart coturn   (after the SSL cert exists)"
