#!/usr/bin/env bash
# HUSHH — send the code to the VM without cloning the git repo.
#
# The VM only needs outbound HTTPS for packages; it never talks to GitHub.
# Everything is shipped as a tarball over SSH, then built on the VM.
#
# Usage:
#   bash infra/oracle/publish.sh opc@140.238.34.53
#
# Prerequisites on the VM (once): bash infra/oracle/setup.sh
set -euo pipefail

VM_HOST="${1:?usage: publish.sh <user@host>  e.g. opc@140.198.x.x}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
REMOTE_DIR="/home/$(echo "${VM_HOST}" | cut -d@ -f1)/hushh-src"

echo "==> packing source (no node_modules, no .git, no keystores)"
STAGE="$(mktemp -d)"
trap 'rm -rf "${STAGE}"' EXIT

tar -C "${REPO_ROOT}" \
  --exclude=node_modules \
  --exclude=.git \
  --exclude=.expo-export \
  --exclude='*.jks' \
  --exclude='*.keystore' \
  --exclude='*.apk' \
  --exclude='.media-dev' \
  -czf "${STAGE}/hushh-src.tar.gz" .

SIZE=$(du -h "${STAGE}/hushh-src.tar.gz" | cut -f1)
echo "    ${SIZE}"

echo "==> uploading to ${VM_HOST}:${REMOTE_DIR}"
ssh "${VM_HOST}" "mkdir -p ${REMOTE_DIR}"
scp -q "${STAGE}/hushh-src.tar.gz" "${VM_HOST}:/tmp/hushh-src.tar.gz"

echo "==> unpacking on the VM"
ssh "${VM_HOST}" "tar -xzf /tmp/hushh-src.tar.gz -C ${REMOTE_DIR} --strip-components=0"

echo "==> deploying (install deps, build, migrate, restart)"
ssh "${VM_HOST}" "cd ${REMOTE_DIR} && bash infra/oracle/deploy.sh"

echo
echo "==> done. Verify:"
echo "    curl -fsS https://api.vanshcodeworks.com/health"