#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?}"
site=https://learn.taskly.iy0306.com
for ((i=1; i<=12; i++)); do
  if curl --silent --fail --max-time 8 "$site/" -o "$RUNNER_TEMP/learn-index" &&
    cmp -s out/index.html "$RUNNER_TEMP/learn-index" &&
    grep -Fqi noindex "$RUNNER_TEMP/learn-index" &&
    curl --silent --fail --max-time 8 "$site/api/catalog" |
      jq -e '.subjects | type == "array" and length > 0' >/dev/null; then
    echo 'Static export, noindex and proxied API verified'
    exit 0
  fi
  sleep 5
done
echo 'Public site does not match the production build or the API is unavailable.' >&2
exit 1
