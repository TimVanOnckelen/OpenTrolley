#!/usr/bin/env bash
# Migration and backup round-trip test (SPEC section 10, issue OT-027).
#
#  1. Fresh install: apply every migration to an empty database and check the result
#     matches backend/prisma/schema.prisma (no drift).
#  2. Upgrade: apply the migrations of the PREVIOUS release (latest v* tag, else the base
#     branch) to a database, then apply the current migrations, and check the upgraded schema
#     is identical to the fresh one.
#  3. Backup round-trip: run the built server on the upgraded database, create data through
#     the API, export it with the operator CLI, restore it into a fresh database and compare
#     the exported data.
#
# Requirements: PostgreSQL superuser URL, `npm ci` and `npm run build` done, curl, jq, git.
#
# Env:
#   MIGRATION_TEST_PG_URL   server URL without database name
#                           (default postgresql://opentrolley:opentrolley@localhost:5432)
#   PREVIOUS_REF            git ref holding the previous release's backend/prisma (default: latest v* tag,
#                           else origin/main)
#   MIGRATION_TEST_PORT     port for the temporary server (default 3459)
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

pg_url="${MIGRATION_TEST_PG_URL:-postgresql://opentrolley:opentrolley@localhost:5432}"
port="${MIGRATION_TEST_PORT:-3459}"
suffix="$$"
db_upgraded="ot_mig_upgraded_${suffix}"
db_fresh="ot_mig_fresh_${suffix}"
db_restored="ot_mig_restored_${suffix}"
work="$(mktemp -d)"
server_pid=""

url_for() { printf '%s/%s' "$pg_url" "$1"; }

cleanup() {
  status=$?
  if [ -n "$server_pid" ]; then kill "$server_pid" 2> /dev/null || true; fi
  for db in "$db_upgraded" "$db_fresh" "$db_restored"; do
    psql "$(url_for postgres)" --quiet -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" > /dev/null 2>&1 || true
  done
  if [ "$status" -ne 0 ] && [ -f "$work/server.log" ]; then
    echo "--- server log ---" >&2
    tail -n 50 "$work/server.log" >&2
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

prisma() { CHECKPOINT_DISABLE=1 npx --no-install prisma "$@"; }
schema_current="backend/prisma/schema.prisma"

for db in "$db_upgraded" "$db_fresh" "$db_restored"; do
  psql "$(url_for postgres)" --quiet -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$db\""
done

# --- 1. fresh install -------------------------------------------------------------------
echo "== fresh install: migrate deploy on an empty database"
DATABASE_URL="$(url_for "$db_fresh")" prisma migrate deploy --schema "$schema_current"
echo "== fresh install: no drift between migrations and schema.prisma"
prisma migrate diff --exit-code \
  --from-url "$(url_for "$db_fresh")" \
  --to-schema-datamodel "$schema_current" > /dev/null

# --- 2. upgrade from the previous release ----------------------------------------------
previous="${PREVIOUS_REF:-}"
if [ -z "$previous" ]; then
  previous="$(git tag --list 'v[0-9]*' --sort=-v:refname | head -n 1)"
fi
if [ -z "$previous" ] && git rev-parse --verify --quiet origin/main > /dev/null; then
  previous="origin/main"
fi

if [ -n "$previous" ] && git cat-file -e "${previous}:backend/prisma/schema.prisma" 2> /dev/null; then
  echo "== upgrade: applying migrations of ${previous}, then the current ones"
  mkdir -p "$work/previous"
  git archive "$previous" backend/prisma | tar -x -C "$work/previous"
  DATABASE_URL="$(url_for "$db_upgraded")" prisma migrate deploy \
    --schema "$work/previous/backend/prisma/schema.prisma"
  DATABASE_URL="$(url_for "$db_upgraded")" prisma migrate deploy --schema "$schema_current"
else
  echo "== upgrade: no previous release (${previous:-none}) with a Prisma schema; using a fresh install as the upgrade target"
  DATABASE_URL="$(url_for "$db_upgraded")" prisma migrate deploy --schema "$schema_current"
fi
echo "== upgrade: upgraded schema is identical to a fresh install"
prisma migrate diff --exit-code \
  --from-url "$(url_for "$db_upgraded")" \
  --to-url "$(url_for "$db_fresh")" > /dev/null

# --- 3. backup round-trip -----------------------------------------------------------------
echo "== backup round-trip: start the built server on the upgraded database"
if [ ! -f backend/dist/server.js ]; then
  echo "backend/dist is missing; run 'npm run build' first" >&2
  exit 1
fi
base="http://127.0.0.1:${port}"
NODE_ENV=production HOST=127.0.0.1 PORT="$port" PUBLIC_URL="$base" \
  DATABASE_URL="$(url_for "$db_upgraded")" DATA_DIR="$work/data" JOBS_ENABLED=false LOG_LEVEL=warn \
  node backend/dist/server.js > "$work/server.log" 2>&1 &
server_pid=$!
for _ in $(seq 1 60); do
  if curl --silent --fail "$base/readyz" > /dev/null 2>&1; then break; fi
  sleep 1
done
curl --silent --fail "$base/readyz" > /dev/null

owner_password="correct horse battery staple"
token="$(curl --silent --show-error --fail-with-body -X POST "$base/api/v1/setup" \
  -H 'content-type: application/json' \
  -d "{\"email\":\"owner@example.com\",\"password\":\"${owner_password}\",\"displayName\":\"Owner\",\"householdName\":\"Round Trip\",\"client\":\"mobile\"}" \
  | jq -r .tokens.accessToken)"
auth=(-H "authorization: Bearer ${token}" -H 'content-type: application/json')
list_id="$(curl --silent --show-error --fail-with-body -X POST "$base/api/v1/lists" "${auth[@]}" \
  -d '{"name":"Groceries"}' | jq -r '.id // .list.id')"
for name in Milk Bread Apples; do
  curl --silent --show-error --fail-with-body -X POST "$base/api/v1/lists/${list_id}/items" "${auth[@]}" \
    -d "{\"name\":\"${name}\"}" > /dev/null
done
kill "$server_pid"
wait "$server_pid" 2> /dev/null || true
server_pid=""

echo "== backup round-trip: export, restore into a fresh database, export again"
DATABASE_URL="$(url_for "$db_upgraded")" DATA_DIR="$work/data" \
  node backend/dist/cli.js backup --out "$work/backup1.json"
DATABASE_URL="$(url_for "$db_restored")" prisma migrate deploy --schema "$schema_current" > /dev/null
DATABASE_URL="$(url_for "$db_restored")" DATA_DIR="$work/data" \
  RESTORE_OWNER_PASSWORD="$owner_password" \
  node backend/dist/cli.js restore --file "$work/backup1.json"
DATABASE_URL="$(url_for "$db_restored")" DATA_DIR="$work/data" \
  node backend/dist/cli.js backup --out "$work/backup2.json"

# Restore re-allocates sync sequence numbers; everything else must be identical.
normalize='del(.data.sync) | del(.data.activity) | walk(if type == "object" then del(.serverSeq) else . end) | .data'
if ! diff <(jq -S "$normalize" "$work/backup1.json") <(jq -S "$normalize" "$work/backup2.json") > "$work/diff.txt"; then
  echo "Backup data differs after restore:" >&2
  head -n 40 "$work/diff.txt" >&2
  exit 1
fi
items="$(jq '.data.items | length' "$work/backup2.json")"
[ "$items" -eq 3 ] || { echo "expected 3 items after restore, found ${items}" >&2; exit 1; }
echo "migration and backup round-trip tests passed"
