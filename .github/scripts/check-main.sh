#!/usr/bin/env bash
# A superseded run must still stop before it publishes or shifts traffic.
set -euo pipefail
: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}"
if ! head=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha) ||
    [[ ! "$head" =~ ^[0-9a-f]{40}$ ]]; then
  echo 'Could not determine the current main revision.' >&2
  # During a health poll we can retry. Never publish or shift traffic on an unknown SHA.
  if [[ ${1:-} == --poll ]]; then exit 0; fi
  exit 1
fi
if [[ "$head" != "$GITHUB_SHA" ]]; then
  echo 'A newer commit has reached main.' >&2
  echo 'superseded=true' >> "$GITHUB_OUTPUT"
  exit 1
fi
