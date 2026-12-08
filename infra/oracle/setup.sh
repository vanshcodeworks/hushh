#!/usr/bin/env bash
# HUSHH — Oracle Linux 9 VM bootstrap.
# Idempotent: safe to re-run. Run as a sudo-capable user.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SERVICE_USER="hushh"
APP_DIR="/opt/hushh"
ENV_DIR="/etc/hushh"
ENV_FILE="${ENV_DIR}/hushh.env"
NODE_VERSION="22.13.1"

echo "==> architecture and SELinux state"
uname -m
getenforce 2>/dev/null || true

echo "==> SELinux: permissive for this test VM"
# Caddy binding to 80/443 is blocked by default policy on OL9. Setting the
# targeted policy permissive is a deliberate test-VM tradeoff; production should
# ship a local SELinux module for the caddy binary instead.
sudo setsebool -P httpd_can_network_connect 1 2>/dev/null || true
sudo sed -i 's/^SELINUX=.*/SELINUX=permissive/' /etc/selinux/config || true
sudo setenforce 0 2>/dev/null || echo "    (setenforce failed; relabel applies on next reboot)"

echo "==> packages"
sudo dnf install -y -q curl ca-certificates git jq tar xz \
  postgresql-server \
  firewalld fail2ban

echo "==> services"
sudo systemctl enable --now firewalld

echo "==> firewall: SSH + HTTP(S) only"
sudo firewall-cmd --permanent --add-service=ssh
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
# Only when coturn runs on this box:
# sudo firewall-cmd --permanent --add-port=3478/udp
# sudo firewall-cmd --permanent --add-port=3479/udp
sudo firewall-cmd --reload

echo "==> 2 GB swap (1 GB RAM makes this mandatory)"
if ! swapon --show | grep -q '/swapfile'; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-hushh-swappiness.conf
sudo sysctl --system >/dev/null
free -h

echo "==> node ${NODE_VERSION} (static tarball, no repo modules)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != "v${NODE_VERSION}" ]]; then
  case "$(uname -m)" in
    aarch64|arm64) NODE_ARCH=arm64 ;;
    x86_64|amd64)   NODE_ARCH=x64 ;;
    *) echo "unsupported arch: $(uname -m)"; exit 1 ;;
  esac
  TARBALL="node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${TARBALL}" -o "/tmp/${TARBALL}"
  sudo mkdir -p /usr/local/nodejs
  sudo tar -xJf "/tmp/${TARBALL}" -C /usr/local/nodejs --strip-components=1
  sudo ln -sf /usr/local/nodejs/bin/node /usr/local/bin/node
  sudo ln -sf /usr/local/nodejs/bin/npm /usr/local/bin/npm
  sudo ln -sf /usr/local/nodejs/bin/npx /usr/local/bin/npx
  rm -f "/tmp/${TARBALL}"
fi
node -v

echo "==> pnpm via corepack"
sudo corepack enable
sudo corepack prepare pnpm@11.6.0 --activate
pnpm -v

echo "==> postgres"
PGDATA=/var/lib/pgsql/data
if [[ ! -f "${PGDATA}/PG_VERSION" ]]; then
  sudo postgresql-setup --initdb --unit postgresql
fi
sudo systemctl enable --now postgresql
sudo sed -i "s/^#\?listen_addresses.*/listen_addresses = 'localhost'/" "${PGDATA}/postgresql.conf"

echo "==> tuning postgres for 1 GB RAM"
sudo tee -a "${PGDATA}/postgresql.conf" >/dev/null <<'PGTUNE'

# HUSHH: single-box test deployment, 1 GB RAM + 2 GB swap
shared_buffers = 128MB
effective_cache_size = 384MB
work_mem = 4MB
maintenance_work_mem = 32MB
max_connections = 20
wal_buffers = 4MB
checkpoint_completion_target = 0.9
PGTUNE
sudo systemctl restart postgresql

echo "==> database role and database"
sudo -u postgres psql -v ON_ERROR_STOP=0 <<'SQL' >/dev/null
DO $$ BEGIN
  CREATE ROLE hushh WITH LOGIN PASSWORD :'db_password';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
SQL
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='hushh'" | grep -q 1 \
  || sudo -u postgres createdb -O hushh hushh

echo "==> service user and directories"
id -u "${SERVICE_USER}" >/dev/null 2>&1 || sudo useradd --system --create-home --shell /sbin/nologin "${SERVICE_USER}"
sudo mkdir -p "${APP_DIR}" "${ENV_DIR}"
sudo chown "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}"
sudo chmod 750 "${ENV_DIR}"

echo "==> environment file"
[[ -f "${ENV_FILE}" ]] || sudo cp "${REPO_ROOT}/infra/oracle/env.production.example" "${ENV_FILE}"
sudo chown root:"${SERVICE_USER}" "${ENV_FILE}"
sudo chmod 640 "${ENV_FILE}"

echo "==> caddy"
CADDY_BIN=/usr/local/bin/caddy
if [[ ! -x "${CADDY_BIN}" ]]; then
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=$(uname -m)" -o /tmp/caddy
  sudo install -m 0755 /tmp/caddy "${CADDY_BIN}"
  rm -f /tmp/caddy
fi
caddy version

echo "==> systemd units"
sudo cp "${REPO_ROOT}/infra/oracle/hushh-api.service" /etc/systemd/system/hushh-api.service
sudo cp "${REPO_ROOT}/infra/oracle/hushh-caddy.service" /etc/systemd/system/hushh-caddy.service
sudo cp "${REPO_ROOT}/infra/oracle/Caddyfile" /etc/caddy/Caddyfile
sudo mkdir -p /etc/caddy
sudo systemctl daemon-reload
sudo systemctl enable --now hushh-caddy
sudo systemctl enable hushh-api

echo
echo "==> done. Next:"
echo "    1. sudo nano ${ENV_FILE}   # DOMAIN, DB_PASSWORD, JWT secrets, B2 keys"
echo "         and set the same DB_PASSWORD as the 'db_password' placeholder above"
echo "    2. sudo bash ${REPO_ROOT}/infra/oracle/deploy.sh"
echo "    3. sudo systemctl restart hushh-api hushh-caddy"