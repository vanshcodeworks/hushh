#!/usr/bin/env bash
# HUSHH — post-deploy verification. Reports one line per check.
set -uo pipefail

PASS=0
FAIL=0
ok()   { printf '  [ OK ] %s\n' "$1"; PASS=$((PASS+1)); }
bad()  { printf '  [FAIL] %s\n' "$1"; FAIL=$((FAIL+1)); }

DOMAIN="${DOMAIN:-api.vanshcodeworks.com}"

echo "==> services"
for unit in hushh-api hushh-caddy postgresql firewalld; do
  if systemctl is-active --quiet "${unit}" 2>/dev/null; then ok "${unit} active"; else bad "${unit} not active"; fi
done

echo "==> listening ports"
if ss -lnt 2>/dev/null | grep -q ':80 '; then ok "80 listening"; else bad "80 not listening"; fi
if ss -lnt 2>/dev/null | grep -q ':443 '; then ok "443 listening"; else bad "443 not listening"; fi
if curl -fsS --max-time 3 "http://127.0.0.1:3000/health" >/dev/null 2>&1; then ok "API local /health"; else bad "API local /health"; fi

echo "==> memory"
free -h | sed -n '1,3p'
if ! free -m | awk '/^Mem:/ {exit !($7 > 200)}'; then
  echo "  [WARN] available memory under 200 MB — consider stopping non-essential services"
fi
if swapon --show | grep -q swapfile; then ok "swap active"; else bad "swap not active"; fi

echo "==> database"
if sudo -u postgres psql -tAc "SELECT 1" >/dev/null 2>&1; then ok "postgres accepting connections"; else bad "postgres not accepting connections"; fi

echo "==> dns"
RESOLVED="$(getent hosts "${DOMAIN}" 2>/dev/null | awk '{print $1}' | head -1)"
if [[ -n "${RESOLVED}" ]]; then ok "${DOMAIN} -> ${RESOLVED}"; else bad "${DOMAIN} does not resolve yet"; fi

echo "==> tls"
if curl -fsSI --max-time 10 "https://${DOMAIN}/health" >/dev/null 2>&1; then
  ok "https://${DOMAIN}/health"
  curl -fsS --max-time 10 "https://${DOMAIN}/health" | sed 's/^/       /'
else
  bad "https://${DOMAIN}/health did not answer"
  echo "       (if DNS just changed, wait for propagation, then: sudo systemctl restart hushh-caddy)"
fi

echo "==> redis (optional)"
if [[ -f /etc/hushh/hushh.env ]]; then
  # shellcheck disable=SC1091
  TOKEN="$(sudo grep '^UPSTASH_REDIS_REST_TOKEN=' /etc/hushh/hushh.env | cut -d= -f2- | tr -d '"')"
  URL="$(sudo grep '^UPSTASH_REDIS_REST_URL=' /etc/hushh/hushh.env | cut -d= -f2- | tr -d '"')"
  if [[ -n "${TOKEN}" && -n "${URL}" ]]; then
    if curl -fsS --max-time 8 -H "Authorization: Bearer ${TOKEN}" "${URL}/ping" >/dev/null 2>&1; then
      ok "upstash redis reachable"
    else
      bad "upstash redis unreachable (rate limiting falls back to in-process)"
    fi
  else
    echo "  [SKIP] upstash not configured"
  fi
else
  echo "  [SKIP] ${ENV_FILE} missing"
fi

echo
printf '==> %d passed, %d failed\n' "${PASS}" "${FAIL}"
[[ "${FAIL}" -eq 0 ]]