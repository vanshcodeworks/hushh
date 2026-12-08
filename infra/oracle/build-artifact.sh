#!/usr/bin/env bash
# HUSHH — build the production deployment artifact OFF the Oracle VM.
#
# Run on a Linux machine/CI runner with Node v22.23.5 (Codemagic
# `backend-artifact` workflow, or locally in Git Bash/WSL). The 1 GB Oracle
# VM never runs tsc or pnpm install of dev dependencies; it only extracts
# the bundle produced here (infra/oracle/publish.sh) and activates it
# (infra/oracle/deploy.sh).
#
# Output: dist-artifact/hushh-release.tar.gz containing
#   app/    pnpm-deploy production bundle (dist/, prod node_modules from the
#           frozen repo lockfile, workspace packages compiled to dist/)
#   infra/  oracle/ scripts + systemd units + Caddyfile + env template
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${REPO_ROOT}"
EXPECTED_NODE="v22.23.5"
OUT_DIR="${REPO_ROOT}/dist-artifact"
STAGE="${OUT_DIR}/staging"

log() { printf '\n==> %s\n' "$1"; }

log "node ${EXPECTED_NODE}"
actual="$(node -v)"
echo "    found ${actual}"
if [[ "${actual}" != "${EXPECTED_NODE}" ]]; then
  if [[ "${HUSHH_ALLOW_NODE_MISMATCH:-}" == "1" ]]; then
    echo "    WARNING: HUSHH_ALLOW_NODE_MISMATCH=1 — continuing on ${actual}"
  else
    echo "ERROR: expected Node ${EXPECTED_NODE}, got ${actual}." >&2
    echo "Use .nvmrc (nvm use) or Codemagic linux_x2 with node: 22.23.5." >&2
    exit 1
  fi
fi

log "pnpm 11.6.0 (corepack, matches packageManager)"
# Best-effort: on a locked-down Windows box `corepack enable` cannot write
# shims next to the Node install; an already-installed pnpm 11.6.0 is fine.
command -v pnpm >/dev/null 2>&1 || corepack enable
corepack prepare pnpm@11.6.0 --activate 2>/dev/null || true
pnpm -v

log "install (frozen lockfile)"
pnpm install --frozen-lockfile

log "build workspace packages + API (dependency order)"
pnpm --filter @hushh/contracts run build
pnpm --filter @hushh/database run build
pnpm --filter @hushh/crypto run build
pnpm --filter @hushh/config run build
pnpm --filter @hushh/api run build
test -f apps/api/dist/server.js || { echo "ERROR: apps/api/dist/server.js missing after build"; exit 1; }
test -f packages/database/dist/index.js || { echo "ERROR: packages/database/dist/index.js missing after build"; exit 1; }
test -f packages/database/dist/migrate.js || { echo "ERROR: packages/database/dist/migrate.js missing after build"; exit 1; }
test -d packages/database/drizzle || { echo "ERROR: packages/database/drizzle missing"; exit 1; }

log "assemble production bundle (pnpm deploy, prod deps only)"
rm -rf "${STAGE}"
mkdir -p "${STAGE}/app" "${STAGE}/infra/oracle"
# --legacy: non-injected deploy. Injected workspace packages would copy only
# dist/ into consumers and break Metro's src resolution during development;
# legacy deploy produces the same self-contained bundle (real directories,
# versions resolved from the frozen repo lockfile).
pnpm --filter @hushh/api deploy --prod --legacy "${STAGE}/app"
test -f "${STAGE}/app/dist/server.js" || { echo "ERROR: bundle dist/server.js missing"; exit 1; }
test -f "${STAGE}/app/node_modules/@hushh/database/dist/index.js" || { echo "ERROR: bundle @hushh/database missing"; exit 1; }
test -f "${STAGE}/app/node_modules/@hushh/database/drizzle/0000_init.sql" || { echo "ERROR: bundle migrations missing"; exit 1; }

log "smoke: resolve compiled workspace deps from the bundle"
(
  cd "${STAGE}/app"
  node --input-type=module -e "const d = await import('@hushh/database'); const c = await import('@hushh/contracts'); if (typeof d.createPgDb !== 'function') process.exit(1); if (Object.keys(c).length === 0) process.exit(1); console.log('    bundle resolution OK');"
)

log "stage infra files"
cp infra/oracle/setup.sh infra/oracle/deploy.sh infra/oracle/verify.sh \
   infra/oracle/hushh-api.service infra/oracle/hushh-caddy.service \
   infra/oracle/Caddyfile infra/oracle/env.production.example \
   "${STAGE}/infra/oracle/"

log "pack release artifact"
rm -f "${OUT_DIR}/hushh-release.tar.gz"
tar -czf "${OUT_DIR}/hushh-release.tar.gz" -C "${STAGE}" app infra
SIZE="$(du -h "${OUT_DIR}/hushh-release.tar.gz" | cut -f1)"
echo "    ${OUT_DIR}/hushh-release.tar.gz (${SIZE})"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${OUT_DIR}/hushh-release.tar.gz"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "${OUT_DIR}/hushh-release.tar.gz"
fi

echo
echo "==> Next: bash infra/oracle/publish.sh opc@143.47.111.38"
