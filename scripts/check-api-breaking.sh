#!/usr/bin/env bash
# Guardrail for unmarked breaking API changes: when a PR changes the OpenAPI contract in a
# way oasdiff classifies as breaking, a commit or the PR title must carry a conventional-commit
# breaking marker (`feat!:` or a `BREAKING CHANGE:` footer). release-please turns that marker
# into the changelog's breaking-changes section and the version bump.
#
# Usage: scripts/check-api-breaking.sh <base-ref>
# Env:   PR_TITLE
set -euo pipefail

base_ref="${1:?usage: check-api-breaking.sh <base-ref>}"
spec="packages/api-client/openapi/openapi.yaml"
base_sha="$(git merge-base "origin/${base_ref}" HEAD)"

if git diff --quiet "$base_sha" HEAD -- "$spec"; then
  echo "OpenAPI contract unchanged: nothing to check."
  exit 0
fi
specs="$(mktemp -d)"
if ! git show "${base_sha}:${spec}" > "${specs}/base.yaml" 2> /dev/null; then
  echo "Contract does not exist on the base branch: nothing to compare against."
  exit 0
fi
cp "$spec" "${specs}/head.yaml"
cp .github/oasdiff-ignore.txt "${specs}/err-ignore.txt"

set +e
output="$(docker run --rm -v "${specs}:/specs:ro" tufin/oasdiff:v1.42.0 \
  breaking /specs/base.yaml /specs/head.yaml --fail-on ERR \
  --err-ignore /specs/err-ignore.txt 2>&1)"
status=$?
set -e
if [ "$status" -eq 0 ]; then
  echo "Contract changed, but no breaking API changes detected."
  exit 0
fi

echo "$output"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Breaking API changes detected in \`${spec}\`"
    echo '```'
    echo "$output"
    echo '```'
  } >> "$GITHUB_STEP_SUMMARY"
fi
marker='^[[:alnum:]]+(\([^)]*\))?!:|BREAKING[- ]CHANGE:'
if git log --format='%s%n%b' "${base_sha}..HEAD" | grep -qE "$marker"; then
  echo "A commit in this PR is marked as breaking: OK."
  exit 0
fi
if printf '%s' "${PR_TITLE:-}" | grep -qE "$marker"; then
  echo "The PR title is marked as breaking: OK."
  exit 0
fi
echo "::error::${spec} has breaking API changes (see above), but no commit or PR title carries a conventional-commit breaking marker. Mark it with '!' after the type (e.g. 'feat!: ...') or add a 'BREAKING CHANGE: <what an operator must do when upgrading>' footer."
exit 1
