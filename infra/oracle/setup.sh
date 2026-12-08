#!/usr/bin/env bash
# HUSHH — Oracle Linux 9 fresh-VM bootstrap.
# Idempotent: safe to run more than once. Run as a sudo-capable user (opc).
#
# This script only installs host prerequisites (Node, pnpm, Postgres, Caddy,
# firewall, systemd units). It never builds the API: the production artifact
# is built off-VM by infra/oracle/build-artifact.sh and uploaded by
# infra/oracle/publish.sh, then activated with infra/oracle/deploy.sh.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SERVICE_USER="hushh"
APP_DIR="/opt/hushh"
ENV_DIR="/etc/hushh"
ENV_FILE="${ENV_DIR}/hushh.env"
NODE_VERSION="22.23.5"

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

log "SELinux (enforcing)"
# Keep SELinux enforcing. Caddy is a static binary installed to /usr/local/bin
# (bin_t by file-context default); setup.sh labels it explicitly below. The
# privileged-port bind (80/443) is granted least-privilege via
# AmbientCapabilities=CAP_NET_BIND_SERVICE in hushh-caddy.service — not via
# broad booleans such as nis_enabled (NIS-related, not required here).
if command -v getenforce >/dev/null 2>&1; then
  sudo sed -i 's/^SELINUX=.*/SELINUX=enforcing/' /etc/selinux/config 2>/dev/null || true
  if [[ "$(getenforce)" == "Permissive" ]]; then
    sudo setenforce 1 2>/dev/null || echo "    setenforce 1 failed; enforcing applies on next reboot"
  fi
  echo "    SELinux mode: $(getenforce)"
fi

log "packages"
sudo dnf install -y -q epel-release || true
sudo dnf install -y -q curl ca-certificates git jq tar xz rsync \
  policycoreutils-python-utils \
  postgresql-server \
  firewalld
# fail2ban needs EPEL; skip it if the repo is unavailable.
sudo dnf install -y -q fail2ban || echo "    fail2ban skipped (EPEL unavailable)"

log "node ${NODE_VERSION} (static tarball, checksum-verified)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v)" != "v${NODE_VERSION}" ]]; then
  case "$(uname -m)" in
    aarch64|arm64) NODE_ARCH=arm64; NODE_SHA256="2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09" ;;
    x86_64|amd64)   NODE_ARCH=x64;   NODE_SHA256="cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8" ;;
    *) echo "unsupported architecture: $(uname -m)"; exit 1 ;;
  esac
  TARBALL="node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
  echo "    downloading ${TARBALL}"
  curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${TARBALL}" -o "/tmp/${TARBALL}"
  # Verify against the official SHASUMS256.txt value for this exact tarball.
  echo "${NODE_SHA256}  /tmp/${TARBALL}" | sha256sum -c -
  sudo mkdir -p /usr/local/nodejs
  sudo tar -xJf "/tmp/${TARBALL}" -C /usr/local/nodejs --strip-components=1
  sudo ln -sf /usr/local/nodejs/bin/node /usr/local/bin/node
  sudo ln -sf /usr/local/nodejs/bin/npm /usr/local/bin/npm
  sudo ln -sf /usr/local/nodejs/bin/npx /usr/local/bin/npx
  rm -f "/tmp/${TARBALL}"
fi
[[ "$(node -v)" == "v${NODE_VERSION}" ]] || { echo "Node version mismatch: $(node -v) (expected v${NODE_VERSION})"; exit 1; }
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
  # The download API expects Go arch names: x86_64 must map to amd64
  # (arch=x86_64 returns HTTP 400). aarch64 maps to arm64.
  case "$(uname -m)" in
    x86_64|amd64)   CADDY_ARCH=amd64 ;;
    aarch64|arm64)  CADDY_ARCH=arm64 ;;
    *) echo "unsupported architecture: $(uname -m)"; exit 1 ;;
  esac
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=${CADDY_ARCH}" -o /tmp/caddy
  [[ -s /tmp/caddy ]] || { echo "ERROR: Caddy download is empty"; exit 1; }
  sudo install -m 0755 /tmp/caddy /usr/local/bin/caddy
  rm -f /tmp/caddy
fi
[[ -x /usr/local/bin/caddy ]] || { echo "ERROR: /usr/local/bin/caddy is not executable"; exit 1; }
caddy version

log "SELinux label for caddy binary"
# Least privilege: label the static binary bin_t. Outbound ACME/proxy network
# access follows the service domain granted by systemd; the 80/443 bind is
# granted by CAP_NET_BIND_SERVICE in the unit. No nis_enabled boolean.
if command -v semanage >/dev/null 2>&1; then
  sudo semanage fcontext -a -t bin_t /usr/local/bin/caddy 2>/dev/null \
    || sudo semanage fcontext -m -t bin_t /usr/local/bin/caddy 2>/dev/null \
    || echo "    semanage fcontext skipped (binary already has a bin_t context or policy differs)"
  sudo restorecon -v /usr/local/bin/caddy 2>/dev/null || true
fi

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
sudo systemctl enable hushh-api hushh-caddy fail2ban 2>/dev/null || echo "    (fail2ban may be absent; enable it manually if installed)"

echo
echo "==> VM is ready. Next steps:"
echo "    1. sudo nano ${ENV_FILE}"
echo "         - DATABASE_URL with a NEW password"
echo "         - JWT_SECRET and JWT_REFRESH_SECRET: openssl rand -hex 32"
echo "         - DOMAIN is already api.vanshcodeworks.com"
echo "    2. sudo -u postgres psql -c \"ALTER ROLE hushh PASSWORD 'the-new-password';\""
echo "    3. bash infra/oracle/deploy.sh        (runs the prebuilt artifact in /opt/hushh; no build here)"
echo "    4. sudo systemctl restart hushh-caddy # obtains the TLS certificate"
echo "    5. bash infra/oracle/verify.sh"
