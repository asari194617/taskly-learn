#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?}"
site=https://learn.taskly.iy0306.com
api=https://api.learn.taskly.iy0306.com
# A successful curl alone does not prove the browser can read a cross-origin response.
allow_site() {
  tr -d '\r' < "$1" | grep -Fix "access-control-allow-origin: $site" >/dev/null
}
verify_api() {
  curl -fsS --max-time 8 "$api/healthz" | jq -e '.status == "ok"' >/dev/null &&
    curl -fsS --max-time 8 -D "$RUNNER_TEMP/catalog-headers" -H "Origin: $site" "$api/api/catalog" |
      jq -e '.subjects | type == "array" and length > 0' >/dev/null &&
    allow_site "$RUNNER_TEMP/catalog-headers" &&
    curl -fsS --max-time 8 -D "$RUNNER_TEMP/preflight" -o /dev/null -X OPTIONS \
      -H "Origin: $site" -H 'Access-Control-Request-Method: POST' \
      -H 'Access-Control-Request-Headers: content-type' "$api/api/check" &&
    allow_site "$RUNNER_TEMP/preflight" &&
    grep -Eiq '^access-control-allow-methods: POST[[:space:]]*$' "$RUNNER_TEMP/preflight" &&
    grep -Eiq '^access-control-allow-headers: content-type[[:space:]]*$' "$RUNNER_TEMP/preflight"
}
for ((i=1; i<=24; i++)); do
  if curl --silent --fail --max-time 8 "$site/" -o "$RUNNER_TEMP/learn-index" &&
    cmp -s out/index.html "$RUNNER_TEMP/learn-index" &&
    grep -Fqi noindex "$RUNNER_TEMP/learn-index" &&
    verify_api; then
    echo 'Static export, noindex, API health, catalog and grading preflight verified'
    exit 0
  fi
  sleep 5
done
echo 'Check the static export, API host and CORS response headers.' >&2
exit 1
