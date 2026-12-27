#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_SHA:?}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
# Allow the host's catalog probe to complete and catch an immediate rollback.
ready=0
for ((i=1; i<=40; i++)); do
  if revision=$(curl --silent --fail --max-time 5 --output /dev/null \
    --header 'Cache-Control: no-cache' --write-out '%header{x-learn-revision}' \
    "https://api.taskly.iy0306.com/learn/healthz?revision=$GITHUB_SHA") &&
    [[ "$revision" == "$GITHUB_SHA" ]]; then
    if (( ready )); then
      echo "Production API is healthy at $revision"
      exit 0
    fi
    ready=1
  else
    ready=0
  fi
  sleep 10
done
echo 'Could not confirm the new production API. Check the host timer and Atlas logs.' >&2
exit 1
