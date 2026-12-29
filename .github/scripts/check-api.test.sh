#!/usr/bin/env bash
# Simulate the public health endpoint without touching a host or waiting for a timer.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export GITHUB_REPOSITORY=example/test GITHUB_OUTPUT="$tmp/output"
export PATH="$tmp:$PATH"
cat > "$tmp/gh" <<'END'
#!/usr/bin/env bash
set -eu
[[ "$*" == 'api repos/example/test/commits/main --jq .sha' ]]
case "$MAIN" in
  unavailable) exit 1 ;;
  current|switching) echo "$GITHUB_SHA" ;;
  *) echo bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb ;;
esac
END
chmod +x "$tmp/gh"

# A superseded build exits cleanly before any release operation. The gh mock
# above accepts only the main lookup, never a release view or create.
for tool in go tar sha256sum; do
  printf '#!/bin/bash\nexit 0\n' > "$tmp/$tool"
  chmod +x "$tmp/$tool"
done
(
  cd "$tmp"
  mkdir migrations
  echo fixture > migrations/atlas.sum
  touch migrations/001.sql
  RUNNER_TEMP="$tmp" MAIN=superseded bash "$scripts/publish-api.sh" > "$tmp/log"
  [[ "$(< "$GITHUB_OUTPUT")" == superseded=true ]]
)

# Functions are called by the sourced deployment check.
# shellcheck disable=SC2329
probe_case() (
  local scenario=$1 expected=$2 expected_calls=$3
  local calls="$tmp/$scenario"
  export MAIN="$scenario"
  : > "$GITHUB_OUTPUT"
  touch "$calls"
  sleep() {
    [[ "$1" == 10 ]] || return 1
    # Simulate a slow host and advance the deadline without wall-clock sleeps.
    SECONDS=$((SECONDS + 100))
  }
  curl() {
    [[ "$*" == *'%{header_json}'* ]] || return 1
    echo request >> "$calls"
    local live=$GITHUB_SHA deployed=$GITHUB_SHA status=200 error=0
    case "$scenario" in
      draining) deployed='' ;;
      rolled-back) live=previous ;;
      stale) deployed=previous ;;
      superseded|current|unavailable)
        live=cccccccccccccccccccccccccccccccccccccccc
        deployed=$live ;;
      switching)
        if (( $(wc -l < "$calls") == 2 )); then
          live=cccccccccccccccccccccccccccccccccccccccc
          deployed=$live
        fi ;;
      failed) error=22 ;;
      redirect) status=302 ;;
      slow)
        if (( $(wc -l < "$calls") <= 6 )); then deployed=''; fi ;;
      interrupted)
        if (( $(wc -l < "$calls") == 2 )); then error=28; fi ;;
    esac
    printf '{"status":"%s","headers":{"x-learn-revision":["%s"]' "$status" "$live"
    if [[ -n "$deployed" ]]; then printf ',"x-learn-deployed-revision":["%s"]' "$deployed"; fi
    printf '}}\n'
    return "$error"
  }
  set +e
  # shellcheck disable=SC1091
  (source "$scripts/check-api.sh") > "$tmp/log" 2>&1
  result=$?
  set -e
  if (( result != expected || $(wc -l < "$calls") != expected_calls )); then
    echo "Unexpected result for $scenario ($result)" >&2
    cat "$tmp/log" >&2
    return 1
  fi
  if [[ "$scenario" == superseded ]]; then
    grep -qx 'superseded=true' "$GITHUB_OUTPUT"
  else
    [[ ! -s "$GITHUB_OUTPUT" ]]
  fi
)
probe_case superseded 0 1
probe_case current 1 8
probe_case switching 0 4
probe_case unavailable 1 8
probe_case draining 1 8
probe_case rolled-back 1 8
probe_case stale 1 8
probe_case failed 1 8
probe_case redirect 1 8
probe_case slow 0 8
probe_case interrupted 0 4
probe_case success 0 2
echo 'Deployment completion checks passed.'
