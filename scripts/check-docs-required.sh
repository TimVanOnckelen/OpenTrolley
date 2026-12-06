#!/usr/bin/env bash
# Fails when a PR containing a `feat` commit/title changed code without touching the
# matching documentation (rules: .github/docs-required.tsv, mirrored in AGENTS.md).
#
# Usage: scripts/check-docs-required.sh <base-ref>
# Env:   PR_TITLE, PR_BODY, PR_LABELS (comma separated), used for the feat detection and overrides.
set -euo pipefail

base_ref="${1:?usage: check-docs-required.sh <base-ref>}"
rules="$(dirname "$0")/../.github/docs-required.tsv"
base_sha="$(git merge-base "origin/${base_ref}" HEAD)"

feat='^feat(\([^)]*\))?!?:'
if ! printf '%s\n' "${PR_TITLE:-}" | grep -qE "$feat" \
  && ! git log --format='%s' "${base_sha}..HEAD" | grep -qE "$feat"; then
  echo "No feat commit or PR title: documentation not required."
  exit 0
fi

opt_out='^Docs-not-needed: *[^ ]'
if printf '%s' ",${PR_LABELS:-}," | grep -qi ',docs-not-needed,' \
  || git log --format='%b' "${base_sha}..HEAD" | grep -qiE "$opt_out" \
  || printf '%s\n' "${PR_BODY:-}" | grep -qiE "$opt_out"; then
  echo "Documentation explicitly marked as not needed (label or trailer)."
  exit 0
fi

changed="$(git diff --name-only "${base_sha}" HEAD)"
failed=0
while IFS=$'\t' read -r code_re docs_re hint; do
  case "$code_re" in '' | '#'*) continue ;; esac
  if printf '%s\n' "$changed" | grep -qE "$code_re"; then
    if ! printf '%s\n' "$changed" | grep -qE "$docs_re"; then
      echo "::error::Code matching '${code_re}' changed in a feat PR without a change to ${hint}."
      failed=1
    fi
  fi
done < "$rules"

if [ "$failed" -ne 0 ]; then
  echo "Update the docs listed in the AGENTS.md Documentation table, or add the 'docs-not-needed' label / a 'Docs-not-needed: <reason>' line." >&2
  exit 1
fi
echo "Documentation requirements satisfied."
