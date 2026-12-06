#!/usr/bin/env bash
# Third-party actions run with this repository's tokens and secrets. A mutable tag
# (`@v4`) can be repointed if the action's repository is compromised; a full commit
# SHA cannot. Local reusable workflows (`./...`) are exempt.
set -euo pipefail

unpinned="$(grep -rnE '^\s*-?\s*uses:' .github/workflows \
  | grep -vE "uses:\s*['\"]?\./" \
  | grep -vE "uses:\s*['\"]?[^@[:space:]'\"]+@[0-9a-f]{40}['\"]?(\s|$)" \
  | grep -vE "uses:\s*['\"]?docker://[^@[:space:]'\"]+@sha256:[0-9a-f]{64}['\"]?(\s|$)" || true)"
if [ -n "$unpinned" ]; then
  echo "::error::Pin these actions to a full commit SHA (with a '# vX.Y.Z' comment), docker:// images to @sha256:"
  echo "$unpinned"
  exit 1
fi
echo "All actions are pinned to commit SHAs."
