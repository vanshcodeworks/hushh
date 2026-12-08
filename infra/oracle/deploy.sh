#!/usr/bin/env bash
# HUSHH — activate the prebuilt production artifact on the Oracle Linux 9 VM.
#
# The artifact in /opt/hushh was built off-VM (build-artifact.sh) and uploaded
# by publish.sh. This script never installs dev dependencies and never runs
# tsc: it validates Node + bundle, applies migrations from the compiled
# @hushh/database package, restarts services, and checks /health.
set -euo pipefail

SERVICE_USER="hushh"
APP_DIR="/opt/hushh"
ENV_FILE="/etc/hushh/hushh.env"
EXPECTED_NODE="v22.23.5"

log() { printf '\n==> %s\n' "$1"; }

[[ -f "${ENV_FILE}" ]] || { echo "missing ${ENV_FILE} — run infra/oracle/setup.sh first"; exit 1; }

log "node"
command -v node >/dev/null || { echo "run infra/oracle/setup.sh first"; exit 1; }
[[ "$(node -v)" == "${EXPECTED_NODE}" ]] || { echo "ERROR: expected Node ${EXPECTED_NODE}, got $(node -v). Re-run infra/oracle/setup.sh."; exit 1; }
node -v

log "validate bundle in ${APP_DIR}"
[[ -f "${APP_DIR}/dist/server.js" ]] || { echo "ERROR: ${APP_DIR}/dist/server.js missing — upload the artifact first (infra/oracle/publish.sh from your workstation)"; exit 1; }
[[ -f "${APP_DIR}/node_modules/@hushh/database/dist/migrate.js" ]] || { echo "ERROR: compiled @hushh/database missing from bundle"; exit 1; }
[[ -d "${APP_DIR}/node_modules/@hushh/database/drizzle" ]] || { echo "ERROR: migrations missing from bundle"; exit 1; }
(
  cd "${APP_DIR}"
  node --input-type=module -e "await import('@hushh/database'); await import('@hushh/contracts'); console.log('    production dependency resolution OK');"
)

log "database migrations"
# Read only DATABASE_URL from the env file (never source secrets into shell).
DATABASE_URL="$(sudo grep '^DATABASE_URL=' "${ENV_FILE}" | tail -1 | cut -d= -f2-)"
[[ -n "${DATABASE_URL}" && "${DATABASE_URL}" != *"CHANGE_ME_DB_PASSWORD"* ]] || { echo "ERROR: DATABASE_URL in ${ENV_FILE} is unset or still contains CHANGE_ME_DB_PASSWORD"; exit 1; }
export DATABASE_URL
node "${APP_DIR}/node_modules/@hushh/database/dist/migrate.js"

log "ownership"
if id -u "${SERVICE_USER}" >/dev/null 2>&1; then
  sudo chown -R "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}"
fi

log "restart services"
sudo systemctl restart hushh-api
sudo systemctl restart hushh-caddy

log "health check (localhost)"
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS --max-time 3 "http://127.0.0.1:3000/health" >/dev/null 2>&1; then
    echo "    /health OK"
    break
  fi
  if [[ "${attempt}" == "10" ]]; then
    echo "WARN: /health did not answer on localhost — inspect: sudo journalctl -u hushh-api -n 50"
    exit 1
  fi
  sleep 2
done

systemctl --no-pager --lines=6 status hushh-api | sed -n '1,12p'
