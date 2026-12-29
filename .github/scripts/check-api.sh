#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_SHA:?}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
# shellcheck source=.github/scripts/check-main.sh
source "$(dirname "${BASH_SOURCE[0]}")/check-main.sh"
# Give the host time for the next timer tick and its ten-minute oneshot.
# The live revision alone can appear while the previous slot is draining.
deadline=$((SECONDS + 720))
next_check=$SECONDS
ready=0
while (( SECONDS < deadline )); do
  if revision=$(curl --disable --silent --fail --max-time 5 --output /dev/null \
    --header 'Cache-Control: no-cache' --write-out '{"status":"%{response_code}","headers":%{header_json}}' \
    "https://api.taskly.iy0306.com/learn/healthz?revision=$GITHUB_SHA" |
    jq -esr 'select(length == 1) | .[0] | select(.status == "200") | .headers |
      .["x-learn-revision"][0] as $sha |
      select(.["x-learn-revision"] == [$sha] and .["x-learn-deployed-revision"] == [$sha]) |
      $sha | select(test("^[0-9a-f]{40}$"))' 2>/dev/null); then
    if [[ "$revision" == "$GITHUB_SHA" ]]; then
      if (( ready )); then
        echo "Production API deployment completed at $GITHUB_SHA"
        exit 0
      fi
      ready=1
    else
      ready=0
      # The host only fetches the tip of main. Check for supersession only
      # while another completed deployment is healthy.
      if (( SECONDS >= next_check )); then
        current_main --poll
        next_check=$((SECONDS + 60))
      fi
    fi
  else
    ready=0
  fi
  sleep 10
done
echo 'Could not confirm deployment. Check the host service, current, needs-recovery and deployment/complete.' >&2
exit 1
