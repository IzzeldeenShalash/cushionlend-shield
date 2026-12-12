#!/usr/bin/env bash
# Installs or updates CushionLend Shield on one Ubuntu 24.04 server (Oracle
# Cloud Always Free, Ampere A1 or x86). Run as root:
#
#   sudo bash setup.sh <domain>            e.g. cushionlend.duckdns.org
#
# The web proxy (Caddy) is the only public service: it serves the built client
# and forwards /api and /health to the API on 127.0.0.1:4000. MongoDB, the
# indexer and the API listen on loopback only. The AI model is not installed
# here: the operator's PC forwards its own Ollama to 127.0.0.1:11434 through
# a restricted SSH tunnel (user "modeltunnel", remote forwarding only).
#
# Before the first run, copy blueprint/plutus.json (from `just build`) to
# /etc/cushionlend/plutus.json. Secrets go in /etc/cushionlend/shield.env,
# which this script creates once and never prints.
set -euo pipefail

DOMAIN=${1:?usage: setup.sh <domain>}
[[ $DOMAIN =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "invalid domain"; exit 1; }
[[ $EUID -eq 0 ]] || { echo "run as root"; exit 1; }

NODE_VERSION=22.23.5
NPM_VERSION=10.9.9
REPO=https://github.com/IzzeldeenShalash/cushionlend-shield.git
BRANCH=${BRANCH:-main}
APP=/opt/cushionlend
ETC=/etc/cushionlend
HERE=$(cd "$(dirname "$0")" && pwd)

step() { printf '\n== %s\n' "$*"; }

step "packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q git curl ca-certificates gnupg xz-utils jq iptables-persistent \
  debian-keyring debian-archive-keyring apt-transport-https

step "Node.js $NODE_VERSION"
case $(dpkg --print-architecture) in
  arm64) NODE_ARCH=arm64 ;;
  amd64) NODE_ARCH=x64 ;;
  *) echo "unsupported architecture"; exit 1 ;;
esac
if [[ "$(/usr/local/bin/node -v 2>/dev/null)" != "v$NODE_VERSION" ]]; then
  tmp=$(mktemp -d)
  tarball=node-v$NODE_VERSION-linux-$NODE_ARCH.tar.xz
  curl -fsSL -o "$tmp/$tarball" "https://nodejs.org/dist/v$NODE_VERSION/$tarball"
  curl -fsSL -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"
  (cd "$tmp" && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -)
  tar -xJf "$tmp/$tarball" -C /usr/local --strip-components=1 --no-same-owner
  rm -rf "$tmp"
fi
[[ "$(npm -v)" == "$NPM_VERSION" ]] || npm install -g --no-fund --no-audit "npm@$NPM_VERSION"

step "MongoDB 8.0 (loopback, single-node replica set)"
if ! command -v mongod >/dev/null; then
  curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc |
    gpg --dearmor --yes -o /usr/share/keyrings/mongodb-server-8.0.gpg
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse" \
    >/etc/apt/sources.list.d/mongodb-org-8.0.list
  apt-get update -q
  apt-get install -y -q mongodb-org
fi
install -m 0644 "$HERE/mongod.conf" /etc/mongod.conf
systemctl enable --now mongod
systemctl restart mongod
for _ in $(seq 1 30); do mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1 && break; sleep 1; done
mongosh --quiet --eval '
  try { rs.status().ok } catch (e) {
    rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] }).ok
  }' >/dev/null

step "Caddy (HTTPS web proxy)"
if ! command -v caddy >/dev/null; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key |
    gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    >/etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -y -q caddy
fi

step "app user and code"
id shield >/dev/null 2>&1 || useradd --system --home-dir "$APP" --shell /usr/sbin/nologin shield
if [[ ! -d $APP/.git ]]; then
  install -d -o shield -g shield "$APP"
  sudo -u shield git clone --branch "$BRANCH" "$REPO" "$APP"
else
  sudo -u shield git -C "$APP" fetch --quiet origin "$BRANCH"
  sudo -u shield git -C "$APP" reset --quiet --hard "origin/$BRANCH"
fi
install -d -m 0750 -o root -g shield "$ETC"
[[ -f $ETC/plutus.json ]] || { echo "copy blueprint/plutus.json to $ETC/plutus.json first"; exit 1; }
install -m 0644 -o shield -g shield "$ETC/plutus.json" "$APP/blueprint/plutus.json"

step "settings ($ETC/shield.env)"
if [[ ! -f $ETC/shield.env ]]; then
  umask 027
  cat >"$ETC/shield.env" <<EOF
APP_NETWORK=preprod
PROVIDER=koios
# Free Koios account token (50,000 requests a day); blank uses the public tier.
KOIOS_API_TOKEN=
PORT=4000
TRUST_PROXY=loopback
CLIENT_ORIGIN=https://$DOMAIN
DEPLOYMENT_MANIFEST=deployments/preprod.json
MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0
MONGODB_DB=cushionlend_shield
# The model is the operator PC's Ollama, forwarded here by the SSH tunnel.
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:8b
OLLAMA_MODEL_DIGEST=
AI_ENABLED=true
AI_TIMEOUT_MS=90000
PUSH_VAPID_PUBLIC_KEY=
PUSH_VAPID_PRIVATE_KEY=
PUSH_SUBJECT=
TELEGRAM_BOT_TOKEN=
LOG_LEVEL=info
EOF
  chown root:shield "$ETC/shield.env"
  chmod 0640 "$ETC/shield.env"
fi
sed -i "s|^CLIENT_ORIGIN=.*|CLIENT_ORIGIN=https://$DOMAIN|" "$ETC/shield.env"

step "build"
cd "$APP"
sudo -u shield env HUSKY=0 npm ci --no-fund --no-audit
sudo -u shield env VITE_APP_NETWORK=preprod VITE_API_BASE=/api/v1 npm run build:app
sudo -u shield npm run build -w cushionlend-shield-off-chain

step "services"
install -m 0644 "$HERE/cushionlend-api.service" /etc/systemd/system/
install -m 0644 "$HERE/cushionlend-indexer.service" /etc/systemd/system/
sed "s|{\$DOMAIN}|$DOMAIN|" "$HERE/Caddyfile" >/etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable cushionlend-indexer cushionlend-api caddy
systemctl restart cushionlend-indexer cushionlend-api
systemctl reload-or-restart caddy

step "model tunnel user (remote forwarding to 127.0.0.1:11434 only)"
id modeltunnel >/dev/null 2>&1 || useradd --create-home --shell /usr/sbin/nologin modeltunnel
install -m 0644 "$HERE/sshd-model-tunnel.conf" /etc/ssh/sshd_config.d/60-model-tunnel.conf
install -d -m 0700 -o modeltunnel -g modeltunnel /home/modeltunnel/.ssh
touch /home/modeltunnel/.ssh/authorized_keys
chown modeltunnel:modeltunnel /home/modeltunnel/.ssh/authorized_keys
chmod 0600 /home/modeltunnel/.ssh/authorized_keys
sshd -t && systemctl reload ssh

step "firewall: allow 80 and 443"
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null ||
    iptables -I INPUT 5 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
done
netfilter-persistent save >/dev/null

step "done"
systemctl --no-pager --lines=0 status mongod cushionlend-indexer cushionlend-api caddy | grep -E '^\S|Active:'
echo "Open https://$DOMAIN"
