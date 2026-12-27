#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_SHA:?}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
# Give the host time for the next timer tick and its ten-minute oneshot.
# The live revision alone can appear while the previous slot is draining.
deadline=$((SECONDS + 720))
ready=0
while (( SECONDS < deadline )); do
  if curl --disable --silent --fail --max-time 5 --output /dev/null \
    --header 'Cache-Control: no-cache' --write-out '{"status":"%{response_code}","headers":%{header_json}}' \
    "https://api.taskly.iy0306.com/learn/healthz?revision=$GITHUB_SHA" |
    jq -es --arg sha "$GITHUB_SHA" 'length == 1 and .[0].status == "200" and
      .[0].headers["x-learn-revision"] == [$sha] and
      .[0].headers["x-learn-deployed-revision"] == [$sha]' >/dev/null 2>&1; then
    if (( ready )); then
      echo "Production API deployment completed at $GITHUB_SHA"
      exit 0
    fi
    ready=1
  else
    ready=0
  fi
  sleep 10
done
echo 'Could not confirm deployment. Check the host service, current, needs-recovery and deployment/complete.' >&2
exit 1
