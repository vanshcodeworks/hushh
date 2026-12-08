#!/usr/bin/env bash
# HUSHH — Oracle Linux 9 fresh-VM bootstrap.
# Idempotent: safe to run more than once. Run as a sudo-capable user (opc).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SERVICE_USER="hushh"
APP_DIR="/opt/hushh"
ENV_DIR="/etc/hushh"
ENV_FILE="${ENV_DIR}/hushh.env"
NODE_VERSION="22.13.1"

log() { printf '\n==> %s\n' "$1"; }

log "architecture"
uname -m

log "swap (1 GB RAM makes this mandatory)"
if ! swapon --show | grep -q '/swapfile'; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
fi
grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-hushh-swappiness.conf
sudo sysctl --system >/dev/null
free -h

log "SELinux"
# Caddy binding to 80/443 is blocked by default policy on OL9. Permissive is a
# deliberate test-VM tradeoff; production should ship a local policy module.
sudo sed -i 's/^SELINUX=.*/SELINUX=permissive/' /etc/selinux/config 2>/dev/null || true
sudo setenforce 0 2>/dev/null || echo "    setenforce failed; the relabel applies on next reboot"

log "packages"
sudo dnf install -y -q epel-release || true
sudo dnf install -y -q curl ca-certificates git jq tar xz rsync \
  postgresql-server \
  firewalld
# fail2ban needs EPEL; skip it if the repo is unavailable.
sudo dnf install -y -q fail2ban || echo "    fail2ban skipped (EPEL unavailable)"

log "node ${NODE_VERSION} (static tarball, no repo modules)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != "v${NODE_VERSION}" ]]; then
  case "$(uname -m)" in
    aarch64|arm64) NODE_ARCH=arm64 ;;
    x86_64|amd64)   NODE_ARCH=x64 ;;
    *) echo "unsupported architecture: $(uname -m)"; exit 1 ;;
  esac
  TARBALL="node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
  echo "    downloading ${TARBALL}"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${TARBALL}" -o "/tmp/${TARBALL}"
  sudo mkdir -p /usr/local/nodejs
  sudo tar -xJf "/tmp/${TARBALL}" -C /usr/local/nodejs --strip-components=1
  sudo ln -sf /usr/local/nodejs/bin/node /usr/local/bin/node
  sudo ln -sf /usr/local/nodejs/bin/npm /usr/local/bin/npm
  sudo ln -sf /usr/local/nodejs/bin/npx /usr/local/bin/npx
  rm -f "/tmp/${TARBALL}"
fi
node -v

log "pnpm via corepack"
sudo corepack enable
sudo corepack prepare pnpm@11.6.0 --activate
pnpm -v

log "firewall"
sudo systemctl enable --now firewalld
sudo firewall-cmd --permanent --add-service=ssh >/dev/null
sudo firewall-cmd --permanent --add-service=http >/dev/null
sudo firewall-cmd --permanent --add-service=https >/dev/null
sudo firewall-cmd --reload >/dev/null
echo "    open ports: $(sudo firewall-cmd --list-services | tr -d ' ')"

log "postgres"
PGDATA=/var/lib/pgsql/data
if [[ ! -f "${PGDATA}/PG_VERSION" ]]; then
  sudo postgresql-setup --initdb --unit postgresql
fi
sudo systemctl enable --now postgresql
sudo sed -i "s/^#\?listen_addresses.*/listen_addresses = 'localhost'/" "${PGDATA}/postgresql.conf"

if ! sudo grep -q 'HUSHH tuning' "${PGDATA}/postgresql.conf"; then
  log "tuning postgres for 1 GB RAM"
  sudo tee -a "${PGDATA}/postgresql.conf" >/dev/null <<'PGTUNE'

# HUSHH tuning: single-box, 1 GB RAM + 2 GB swap
shared_buffers = 128MB
effective_cache_size = 384MB
work_mem = 4MB
maintenance_work_mem = 32MB
max_connections = 20
wal_buffers = 4MB
checkpoint_completion_target = 0.9
PGTUNE
  sudo systemctl restart postgresql
fi

log "database role and database"
# NOTE: replace 'CHANGE_ME_DB_PASSWORD' before running the ALTER below.
sudo -u postgres psql -v ON_ERROR_STOP=0 <<'SQL' >/dev/null
DO $$ BEGIN
  CREATE ROLE hushh WITH LOGIN PASSWORD 'CHANGE_ME_DB_PASSWORD';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
SQL
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='hushh'" | grep -q 1 \
  || sudo -u postgres createdb -O hushh hushh

log "service user and directories"
id -u "${SERVICE_USER}" >/dev/null 2>&1 || \
  sudo useradd --system --create-home --shell /sbin/nologin "${SERVICE_USER}"
sudo mkdir -p "${APP_DIR}" "${ENV_DIR}" /etc/caddy /var/lib/caddy
sudo chown "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}"
sudo chown root:"${SERVICE_USER}" "${ENV_DIR}"
sudo chmod 750 "${ENV_DIR}"

log "caddy user (the static binary does not create one)"
id -u caddy >/dev/null 2>&1 || sudo useradd --system --create-home --shell /sbin/nologin caddy
sudo chown caddy:caddy /etc/caddy /var/lib/caddy

log "caddy binary"
if [[ ! -x /usr/local/bin/caddy ]]; then
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=$(uname -m)" -o /tmp/caddy
  sudo install -m 0755 /tmp/caddy /usr/local/bin/caddy
  rm -f /tmp/caddy
fi
caddy version

log "environment file"
[[ -f "${ENV_FILE}" ]] || sudo cp "${REPO_ROOT}/infra/oracle/env.production.example" "${ENV_FILE}"
sudo chown root:"${SERVICE_USER}" "${ENV_FILE}"
sudo chmod 640 "${ENV_FILE}"

log "systemd units"
sudo cp "${REPO_ROOT}/infra/oracle/hushh-api.service" /etc/systemd/system/hushh-api.service
sudo cp "${REPO_ROOT}/infra/oracle/hushh-caddy.service" /etc/systemd/system/hushh-caddy.service
sudo mkdir -p /etc/caddy
sudo cp "${REPO_ROOT}/infra/oracle/Caddyfile" /etc/caddy/Caddyfile
sudo chown caddy:caddy /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl enable hushh-api hushh-caddy fail2ban 2>/dev/null || true

echo
echo "==> VM is ready. Next steps:"
echo "    1. sudo nano ${ENV_FILE}"
echo "         - DATABASE_URL with a NEW password"
echo "         - JWT_SECRET and JWT_REFRESH_SECRET: openssl rand -hex 32"
echo "         - DOMAIN is already api.vanshcodeworks.com"
echo "    2. sudo -u postgres psql -c \"ALTER ROLE hushh PASSWORD 'the-new-password';\""
echo "    3. bash infra/oracle/deploy.sh        (from the repo dir on the VM)"
echo "    4. sudo systemctl restart hushh-caddy # obtains the TLS certificate"
echo "    5. bash infra/oracle/verify.sh"