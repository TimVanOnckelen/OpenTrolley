#!/usr/bin/env sh
# Smoke test for a running stack: fresh-start migration, health, setup, persistence.
# Usage: deploy/smoke-test.sh [base_url]   (default http://127.0.0.1:3000)
set -eu
base="${1:-http://127.0.0.1:3000}"

fetch() { curl --silent --show-error --fail-with-body --max-time 10 "$@"; }

echo "liveness"
fetch "$base/healthz" | grep -q '"ok"'
echo "readiness (database reachable, migrations applied)"
fetch "$base/readyz" | grep -q '"ready"'
echo "fresh server requires setup"
fetch "$base/api/v1/setup/status" | grep -q '"setupRequired":true'
echo "setup claims the server"
fetch -X POST "$base/api/v1/setup" -H 'content-type: application/json' \
  -d '{"email":"smoke@example.com","password":"correct horse battery staple","displayName":"Smoke","householdName":"Smoke Test","client":"mobile"}' \
  | grep -q '"accessToken"'
echo "second setup is rejected"
code="$(curl --silent --output /dev/null --write-out '%{http_code}' -X POST "$base/api/v1/setup" \
  -H 'content-type: application/json' \
  -d '{"email":"other@example.com","password":"correct horse battery staple","displayName":"X","householdName":"X"}')"
[ "$code" = "409" ]
fetch "$base/api/v1/setup/status" | grep -q '"setupRequired":false'
echo "smoke test passed"
