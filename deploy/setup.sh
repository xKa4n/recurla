#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# Recurla — one-VPS production setup (Ubuntu 24.04, run as root).
#
#   DOMAIN=recurla.com bash deploy/setup.sh
#
# Installs: Node.js 20, PostgreSQL, Caddy (automatic HTTPS), the app + worker as
# systemd services. Safe to re-run (updates: git pull, rebuild, restart).
# Before running: put your config in /opt/recurla/app/apps/web/.env.local
# (copy deploy/env.production.example) and point your domain's A record here.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/recurla/app}"
REPO_URL="${REPO_URL:-https://github.com/xKa4n/recurla.git}"
DOMAIN="${DOMAIN:-}"
ENV_FILE="$APP_DIR/apps/web/.env.local"
APP_USER="recurla"

log() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run as root (sudo -i first)."
command -v apt-get >/dev/null || die "This script targets Ubuntu/Debian (apt)."
export DEBIAN_FRONTEND=noninteractive

# ── 1. Base packages ────────────────────────────────────────────────────────
log "Installing base packages"
apt-get update -qq
apt-get install -y -qq curl git ca-certificates gnupg lsb-release openssl >/dev/null

# ── 2. Node.js 20 ───────────────────────────────────────────────────────────
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  log "Installing Node.js 20"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
log "Node $(node -v), npm $(npm -v)"

# ── 3. PostgreSQL ───────────────────────────────────────────────────────────
if ! command -v psql >/dev/null; then
  log "Installing PostgreSQL"
  apt-get install -y -qq postgresql postgresql-contrib >/dev/null
fi
systemctl enable --now postgresql >/dev/null 2>&1 || true

# ── 4. App user + code ──────────────────────────────────────────────────────
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/recurla --shell /bin/bash "$APP_USER"
mkdir -p /opt/recurla
if [ ! -d "$APP_DIR/.git" ]; then
  log "Cloning $REPO_URL"
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi

# ── 5. Config file ──────────────────────────────────────────────────────────
if [ ! -f "$ENV_FILE" ]; then
  cp "$APP_DIR/deploy/env.production.example" "$ENV_FILE"
  die "Created $ENV_FILE. Fill in NEXT_PUBLIC_FEE_WALLET, RELAYER_SECRET_KEY, CRON_SECRET, HELIUS_WEBHOOK_SECRET and DOMAIN, then run this script again."
fi
DOMAIN="${DOMAIN:-$(grep -E '^NEXT_PUBLIC_APP_URL=' "$ENV_FILE" | head -1 | sed -E 's#^NEXT_PUBLIC_APP_URL=https?://##; s#/.*##')}"
[ -n "$DOMAIN" ] || die "Set NEXT_PUBLIC_APP_URL in $ENV_FILE (or pass DOMAIN=...)."
grep -qE '^NEXT_PUBLIC_FEE_WALLET=.+' "$ENV_FILE" || die "NEXT_PUBLIC_FEE_WALLET is empty in $ENV_FILE"
grep -qE '^RELAYER_SECRET_KEY=.+' "$ENV_FILE" || die "RELAYER_SECRET_KEY is empty in $ENV_FILE"

# ── 6. Database + DATABASE_URL ──────────────────────────────────────────────
if grep -q 'CHANGE_ME' "$ENV_FILE" || ! grep -qE '^DATABASE_URL=.+' "$ENV_FILE"; then
  DB_PASS="$(openssl rand -hex 20)"
  log "Creating Postgres role + database 'recurla'"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'recurla') THEN
    CREATE ROLE recurla LOGIN PASSWORD '${DB_PASS}';
  ELSE
    ALTER ROLE recurla WITH PASSWORD '${DB_PASS}';
  END IF;
END \$\$;
SELECT 'CREATE DATABASE recurla OWNER recurla' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'recurla')\gexec
SQL
  URL="postgres://recurla:${DB_PASS}@127.0.0.1:5432/recurla"
  if grep -qE '^DATABASE_URL=' "$ENV_FILE"; then
    sed -i -E "s#^DATABASE_URL=.*#DATABASE_URL=${URL}#" "$ENV_FILE"
  else
    printf '\nDATABASE_URL=%s\n' "$URL" >> "$ENV_FILE"
  fi
fi

# Make sure the public URL matches the domain
sed -i -E "s#^NEXT_PUBLIC_APP_URL=.*#NEXT_PUBLIC_APP_URL=https://${DOMAIN}#" "$ENV_FILE"

# ── 7. Build ────────────────────────────────────────────────────────────────
chown -R "$APP_USER:$APP_USER" /opt/recurla
log "Installing dependencies + building (2–4 minutes)"
sudo -u "$APP_USER" -H bash -lc "cd '$APP_DIR' && npm ci --no-audit --no-fund && npm run build" >/tmp/recurla-build.log 2>&1 || { tail -30 /tmp/recurla-build.log; die "Build failed (log: /tmp/recurla-build.log)"; }
chmod 600 "$ENV_FILE" && chown "$APP_USER:$APP_USER" "$ENV_FILE"

# Schema is applied automatically by the app on first request (idempotent CREATE TABLE IF NOT EXISTS).

# ── 8. systemd services ─────────────────────────────────────────────────────
log "Installing systemd services (recurla-web, recurla-worker)"
sed -e "s#/opt/recurla/app#${APP_DIR}#g" -e "s#^User=.*#User=${APP_USER}#" "$APP_DIR/deploy/recurla-web.service" > /etc/systemd/system/recurla-web.service
sed -e "s#/opt/recurla/app#${APP_DIR}#g" -e "s#^User=.*#User=${APP_USER}#" "$APP_DIR/deploy/recurla-worker.service" > /etc/systemd/system/recurla-worker.service
systemctl daemon-reload
systemctl enable recurla-web recurla-worker >/dev/null 2>&1
systemctl restart recurla-web recurla-worker

# ── 9. Caddy (automatic HTTPS) ──────────────────────────────────────────────
if ! command -v caddy >/dev/null; then
  log "Installing Caddy"
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
sed "s#__DOMAIN__#${DOMAIN}#g" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl reload caddy 2>/dev/null || systemctl restart caddy
systemctl enable caddy >/dev/null 2>&1 || true

# ── 10. Health check ────────────────────────────────────────────────────────
log "Waiting for the app to answer on 127.0.0.1:3000"
for i in $(seq 1 30); do
  if curl -fsS -m 3 -o /dev/null http://127.0.0.1:3000/; then break; fi
  sleep 2
done
if curl -fsS -m 3 -o /dev/null http://127.0.0.1:3000/; then
  echo "✓ app is up on 127.0.0.1:3000 — https://${DOMAIN} will be live as soon as DNS points here (Caddy gets the certificate automatically)."
else
  echo "✗ app did not answer — check: journalctl -u recurla-web -n 50 --no-pager"
fi
systemctl --no-pager --lines=0 status recurla-web recurla-worker 2>/dev/null | head -12 || true

cat <<EOF

Done. Useful commands:
  journalctl -u recurla-web -f          # app logs
  journalctl -u recurla-worker -f       # billing worker logs
  systemctl restart recurla-web recurla-worker
  cd ${APP_DIR} && git pull && npm ci && npm run build && systemctl restart recurla-web recurla-worker   # update

Next: open https://${DOMAIN}, sign up with your wallet, create a plan, and run a small real canary payment.
EOF
