#!/usr/bin/env bash
# HUSHH — upload the prebuilt production artifact to the Oracle VM.
#
# The VM receives only the off-VM-built bundle (app/) plus the infra scripts
# (infra/). Nothing is built on the VM and no git clone is needed there.
# Build the artifact first:
#   bash infra/oracle/build-artifact.sh        (or Codemagic backend-artifact)
#
# Usage:
#   bash infra/oracle/publish.sh opc@143.47.111.38
set -euo pipefail

VM_HOST="${1:?usage: publish.sh <user@host>  e.g. opc@143.47.111.38}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ARTIFACT="${REPO_ROOT}/dist-artifact/hushh-release.tar.gz"
REMOTE_USER="$(echo "${VM_HOST}" | cut -d@ -f1)"

[[ -f "${ARTIFACT}" ]] || {
  echo "ERROR: ${ARTIFACT} not found." >&2
  echo "Build it first:  bash infra/oracle/build-artifact.sh" >&2
  echo "(or download hushh-release.tar.gz from the Codemagic backend-artifact workflow into dist-artifact/)" >&2
  exit 1
}

echo "==> artifact: ${ARTIFACT}"
du -h "${ARTIFACT}" | cut -f1

echo "==> uploading to ${VM_HOST}:/tmp/hushh-release.tar.gz"
scp -q "${ARTIFACT}" "${VM_HOST}:/tmp/hushh-release.tar.gz"

echo "==> unpacking on the VM (app -> /opt/hushh, infra -> ~/${REMOTE_USER:-opc}/hushh-src)"
ssh "${VM_HOST}" "
  set -e
  mkdir -p ~/hushh-app ~/hushh-src/infra/oracle
  rm -rf ~/hushh-app/app ~/hushh-app/infra
  tar -xzf /tmp/hushh-release.tar.gz -C ~/hushh-app
  sudo mkdir -p /opt/hushh
  sudo rm -rf /opt/hushh/dist /opt/hushh/node_modules
  sudo cp -a ~/hushh-app/app/. /opt/hushh/
  cp -a ~/hushh-app/infra/oracle/. ~/hushh-src/infra/oracle/
  if id hushh >/dev/null 2>&1; then sudo chown -R hushh:hushh /opt/hushh; fi
  test -f /opt/hushh/dist/server.js && echo '    bundle OK: /opt/hushh/dist/server.js'
"

echo
echo "==> uploaded. Next on the VM:"
echo "    ssh ${VM_HOST}"
echo "    cd ~/hushh-src && sudo bash infra/oracle/setup.sh   # first deploy only"
echo "    sudo nano /etc/hushh/hushh.env                      # secrets (first deploy only)"
echo "    bash infra/oracle/deploy.sh                         # migrate + restart (no build)"
echo "    bash infra/oracle/verify.sh"
echo "    curl -fsS https://api.vanshcodeworks.com/health"
