#!/usr/bin/env bash
# Source this guard so exit stops the entire deployment step, including during
# a rollout. The caller's EXIT trap restores traffic before the step finishes.
current_main() {
  local head
  : "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}"
  if ! head=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha) ||
      [[ ! "$head" =~ ^[0-9a-f]{40}$ ]]; then
    echo 'Could not determine the current main revision.' >&2
    # During a health poll we can retry. Never publish or shift traffic on an unknown SHA.
    if [[ ${1:-} == --poll ]]; then return 0; fi
    exit 1
  fi
  if [[ "$head" != "$GITHUB_SHA" ]]; then
    echo '::notice::A newer commit has reached main. Skipping this deployment.'
    echo 'superseded=true' >> "$GITHUB_OUTPUT"
    exit 0
  fi
}
