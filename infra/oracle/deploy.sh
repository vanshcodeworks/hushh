#!/usr/bin/env bash
# HUSHH — build, migrate and restart on the Oracle Linux 9 VM.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR="/opt/hushh"
ENV_FILE="/etc/hushh/hushh.env"

export HOME="${HOME}"
source "${ENV_FILE}"

echo "==> install workspace dependencies"
cd "${REPO_ROOT}"
pnpm install --frozen-lockfile

echo "==> build"
pnpm --filter @hushh/api run build
pnpm --filter @hushh/database run typecheck

echo "==> publish API to ${APP_DIR}"
sudo mkdir -p "${APP_DIR}"
sudo rsync -a --delete "${REPO_ROOT}/apps/api/dist/" "${APP_DIR}/dist/"
sudo rsync -a "${REPO_ROOT}/node_modules/" "${APP_DIR}/node_modules/" --exclude '.bin' --exclude '.cache' >/dev/null 2>&1 || true
sudo chown -R "${SERVICE_USER:-hushh}":hushh "${APP_DIR}"

echo "==> database migrations"
export DATABASE_URL="${DATABASE_URL}"
cd "${REPO_ROOT}"
node_modules/.bin/tsx packages/database/src/migrate.ts

echo "==> restart"
sudo systemctl restart hushh-api
sudo systemctl restart hushh-caddy

sleep 2
echo "==> status"
systemctl --no-pager --lines=6 status hushh-api | sed -n '1,12p'
curl -fsS "http://127.0.0.1:3000/health" || echo "WARN: /health did not answer on localhost"