#!/usr/bin/env sh
# Writes a .env with freshly generated secrets. Refuses to overwrite an existing file.
set -eu
target="${1:-.env}"
if [ -e "$target" ]; then
  echo "$target already exists; not overwriting." >&2
  exit 1
fi
umask 077
{
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
  echo "SESSION_SECRET=$(openssl rand -base64 48 | tr -d '\n=' | tr '+/' '-_')"
  echo "PUBLIC_URL=${PUBLIC_URL:-https://lists.example.com}"
  echo "TRUST_PROXY=${TRUST_PROXY:-1}"
} >"$target"
echo "Wrote $target (mode 600). Edit PUBLIC_URL before starting the stack."
