#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?}"
site=https://learn.taskly.iy0306.com
api=https://api.learn.taskly.iy0306.com
probe=$(mktemp -d "$RUNNER_TEMP/learn-web.XXXXXXXX")
trap 'rm -f "$probe/login" "$probe/health"; rmdir "$probe"' EXIT

# Never follow redirects, load a curl config, or print response headers (cookies,
# OAuth locations). Pass header arrays directly to jq to reject duplicate CORS values.
request() {
  local output=$1
  shift
  curl --disable --silent --max-time 8 --output "$output" \
    --write-out '{"status":"%{response_code}","headers":%{header_json}}' "$@"
}

verify_site() {
  check="login export and indexing policy"
  request "$probe/login" "$site/login" |
    jq -e '.status == "200" and
      (.headers["x-robots-tag"] | join(",") | ascii_downcase | split(",") |
       any(test("^\\s*noindex\\s*$")))' >/dev/null 2>&1 &&
    cmp -s out/login.html "$probe/login" &&
    grep -Eiq '<meta name="robots" content="([^"]*,[[:space:]]*)?noindex([,[:space:]"]|$)' "$probe/login" || return 1
  check="anonymous login redirect"
  request /dev/null "$site/" |
    jq -e --arg site "$site" '.status == "303" and
        (.headers.location == ["/login"] or .headers.location == [$site + "/login"])' >/dev/null 2>&1
}

# A successful curl alone does not prove a credentialed browser can read the response.
credentialed() {
  jq -e --arg site "$site" --arg status "$1" '
    .status == $status and
    .headers["access-control-allow-origin"] == [$site] and
    .headers["access-control-allow-credentials"] == ["true"] and
    ($status != "204" or (
      .headers["access-control-allow-methods"] == ["POST"] and
      (.headers["access-control-allow-headers"] | join(",") | split(",") |
       map(ascii_downcase | gsub("^\\s+|\\s+$"; "")) | sort) == ["content-type", "x-learn-account"]
    ))' >/dev/null 2>&1
}

verify_api() {
  check="API health"
  request "$probe/health" "$api/healthz" | jq -e '.status == "200"' >/dev/null 2>&1 &&
    jq -e '.status == "ok"' "$probe/health" >/dev/null 2>&1 || return 1
  check="anonymous catalog rejection and credentialed CORS"
  request /dev/null -H "Origin: $site" "$api/api/catalog" | credentialed 401 || return 1
  check="credentialed grading preflight"
  request /dev/null -X OPTIONS -H "Origin: $site" \
      -H 'Access-Control-Request-Method: POST' \
      -H 'Access-Control-Request-Headers: Content-Type, X-Learn-Account' \
      "$api/api/check" | credentialed 204
}

for ((i=1; i<=24; i++)); do
  if verify_site && verify_api; then
    echo 'Login export, noindex, login redirect, health, authentication and credentialed CORS verified'
    exit 0
  fi
  sleep 5
done
echo "Production verification failed at $check." >&2
exit 1
