#!/usr/bin/env bash
set -euo pipefail

: "${RUNNER_TEMP:?}"
site=https://learn.taskly.iy0306.com
api=https://api.learn.taskly.iy0306.com
assets=${LEARN_WEB_ASSETS:-out}
headers=()
if [[ -n "${LEARN_WEB_OVERRIDE:-}" ]]; then
  headers+=(-H "Cloudflare-Workers-Version-Overrides: taskly-learn=\"$LEARN_WEB_OVERRIDE\"")
fi
probe=$(mktemp -d "$RUNNER_TEMP/learn-web.XXXXXXXX")
trap 'rm -rf "$probe"' EXIT

# Never follow redirects, load a curl config, or print response headers (cookies,
# OAuth locations). Pass header arrays directly to jq to reject duplicate CORS values.
request() {
  local output=$1
  shift
  curl --disable --silent --max-time 8 "${headers[@]}" --output "$output" \
    --write-out '{"status":"%{response_code}","headers":%{header_json}}' "$@"
}

verify_site() {
  check="login export and indexing policy"
  request "$probe/login" "$site/login" |
    jq -e --arg revision "${LEARN_WEB_EXPECTED_REVISION:-}" '.status == "200" and
      ($revision == "" or .headers["x-learn-web-revision"] == [$revision]) and
      (.headers["x-robots-tag"] | join(",") | ascii_downcase | split(",") |
       any(test("^\\s*noindex\\s*$")))' >/dev/null 2>&1 &&
    cmp -s "$assets/login.html" "$probe/login" &&
    grep -Eiq '<meta name="robots" content="([^"]*,[[:space:]]*)?noindex([,[:space:]"]|$)' "$probe/login" || return 1
  check="anonymous login redirect"
  redirects_to_login || return 1
  check="protected page session round trip"
  # An unissued but well-formed ID reaches the session database lookup without
  # using a real credential. The API must reject it and the Worker must redirect.
  redirects_to_login -H 'Cookie: __Secure-learn_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
}

redirects_to_login() {
  request /dev/null "$@" "$site/" |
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
  check="catalog round trip through Worker and origin with credentialed CORS"
  request /dev/null -H "Origin: $site" \
    -H 'Cookie: __Secure-learn_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' \
    "$api/api/catalog" | credentialed 401 || return 1
  check="credentialed grading preflight"
  request /dev/null -X OPTIONS -H "Origin: $site" \
      -H 'Access-Control-Request-Method: POST' \
      -H 'Access-Control-Request-Headers: Content-Type, X-Learn-Account' \
      "$api/api/check" | credentialed 204
}

verify_assets() {
  local export_dir=$1 path revision
  check="JavaScript and flight data for $export_dir"
  # Use the public login shell to exercise the same pinned assets as open study tabs.
  path=$(awk 'BEGIN {RS="\""} /^\/(__learn\/[a-f0-9]+\/)?_next\/static\/.*\.js(\?|$)/ {
    print; exit
  }' "$export_dir/login.html")
  [[ -n "$path" ]] || return 1
  request "$probe/script" "$site$path" | jq -e '.status == "200"' >/dev/null &&
    cmp -s "$export_dir/${path%%\?*}" "$probe/script" || return 1
  if [[ "$path" == /__learn/* ]]; then
    revision=${path#/__learn/}
    revision=${revision%%/*}
    request "$probe/flight" -H 'RSC: 1' -H "X-Deployment-Id: $revision" "$site/login.txt" |
      jq -e '.status == "200"' >/dev/null &&
      cmp -s "$export_dir/login.txt" "$probe/flight" || return 1
  fi
}

for ((i=1; i<=24; i++)); do
  if verify_site && verify_api &&
     { [[ -z "${LEARN_WEB_ASSETS:-}" ]] || verify_assets "$assets"; } &&
     { [[ -z "${LEARN_WEB_COMPAT_ASSETS:-}" ]] || verify_assets "$LEARN_WEB_COMPAT_ASSETS"; }; then
    echo 'Login export, noindex, login redirect, health, authentication and credentialed CORS verified'
    exit 0
  fi
  sleep 5
done
echo "Production verification failed at $check." >&2
exit 1
