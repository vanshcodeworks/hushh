#!/usr/bin/env bash
# HUSHH — build and (re)start the API on the Oracle Linux 9 VM.
# Run from the repo root on the VM:  bash infra/oracle/deploy.sh
set -euo pipefail

SERVICE_USER="hushh"
APP_DIR="/opt/hushh"
ENV_FILE="/etc/hushh/hushh.env"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

cd "${REPO_ROOT}"

log() { printf '\n==> %s\n' "$1"; }

[[ -f "${ENV_FILE}" ]] || { echo "missing ${ENV_FILE} — run infra/oracle/setup.sh first"; exit 1; }

log "node and pnpm"
command -v node >/dev/null || { echo "run infra/oracle/setup.sh first"; exit 1; }
node -v
corepack enable >/dev/null 2>&1 || true
corepack prepare pnpm@11.6.0 --activate >/dev/null 2>&1 || true

log "install dependencies"
pnpm install --frozen-lockfile

log "build"
pnpm --filter @hushh/contracts run typecheck
pnpm --filter @hushh/api run build

log "publish API to ${APP_DIR}"
sudo mkdir -p "${APP_DIR}/dist"
sudo rsync -a --delete "${REPO_ROOT}/apps/api/dist/" "${APP_DIR}/dist/"
sudo rsync -a --delete "${REPO_ROOT}/node_modules/" "${APP_DIR}/node_modules/"
sudo chown -R "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}"

log "database migrations"
export DATABASE_URL="${DATABASE_URL:?DATABASE_URL must be set in ${ENV_FILE}}"
node_modules/.bin/tsx packages/database/src/migrate.ts

log "restart services"
sudo systemctl restart hushh-api
sudo systemctl restart hushh-caddy

sleep 2
log "status"
systemctl --no-pager --lines=6 status hushh-api | sed -n '1,12p'
curl -fsS "http://127.0.0.1:3000/health" || echo "WARN: /health did not answer on localhost"